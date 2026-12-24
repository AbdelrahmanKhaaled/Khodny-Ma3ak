// REAL MySQL + REAL Valkey: RBAC, privilege escalation, cross-account access, master data, audit redaction,
// idempotency + rollback, Valkey outage/recovery for auth, schema drift of the test database.
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { blockedAny, buildRealApi, cleanTables, randomPhone, toE164 } from './helpers.js';
import { V1, bearer, idemKey, signUp, seed, createAdmin, adminToken, createRole, requestCode } from './flows.js';
import { seedReferenceData } from '../../prisma/seed-data.js';
import { ALL_PERMISSION_CODES } from '../../src/modules/access-control/index.js';
import { createValkeyRateLimitStore } from '../../src/infrastructure/valkey/rate-limit.store.js';

describe('RBAC, master data, audit (real MySQL + real Valkey)', { skip: blockedAny }, () => {
  let t;
  before(async () => { t = await buildRealApi(); });
  beforeEach(async () => { await cleanTables(t.prisma); await seed(t); });
  after(() => t.close());

  const put = (token, userId, role, key = idemKey()) => request(t.app).put(`${V1}/admin/users/${userId}/roles/${role}`).set(bearer(token)).set('Idempotency-Key', key);
  const del = (token, userId, role) => request(t.app).delete(`${V1}/admin/users/${userId}/roles/${role}`).set(bearer(token)).set('Idempotency-Key', idemKey());
  const md = (token, method, path, body, key = idemKey()) => request(t.app)[method](`${V1}/admin/master-data/${path}`).set(bearer(token)).set('Idempotency-Key', key).send(body);

  // ------------------------------------------------------- seeds ------------------------------------------------
  test('seed is deterministic and idempotent; exactly three services; no packages permission', async () => {
    const again = await seedReferenceData(t.prisma);
    assert.equal(again.rolePermissionsAdded, 0, 'second run adds nothing');
    assert.deepEqual(again.drift, []);
    assert.equal(await t.prisma.role.count(), 6);
    assert.equal(await t.prisma.permission.count(), ALL_PERMISSION_CODES.length);
    assert.deepEqual((await t.prisma.service.findMany({ orderBy: { sortOrder: 'asc' } })).map((s) => s.code), ['LOCAL_SHIPPING', 'INTERNATIONAL_SHIPPING', 'PASSENGER_RIDE']);
    assert.equal(await t.prisma.permission.count({ where: { code: { startsWith: 'packages.' } } }), 0);
    assert.equal(await t.prisma.user.count(), 0, 'seed never creates accounts');
    const sa = await t.prisma.role.findUnique({ where: { code: 'SUPER_ADMIN' }, include: { permissions: true } });
    assert.equal(sa.permissions.length, ALL_PERMISSION_CODES.length);
  });

  // ------------------------------------------------------- RBAC -------------------------------------------------
  test('deny by default: an admin without roles has no permissions; permission checks per endpoint', async () => {
    const none = await adminToken(t, { roles: [] });
    for (const path of ['/admin/roles', '/admin/audit-logs', '/admin/users?type=customer', '/admin/master-data/countries']) {
      const r = await request(t.app).get(`${V1}${path}`).set(bearer(none.token));
      assert.equal(r.status, 403, path);
    }
    const viewer = await adminToken(t, { roles: ['REPORTS_VIEWER'] });
    assert.equal((await request(t.app).get(`${V1}/admin/users?type=customer`).set(bearer(viewer.token))).status, 200);
    assert.equal((await request(t.app).get(`${V1}/admin/users?type=admin`).set(bearer(viewer.token))).status, 403);
    assert.equal((await md(viewer.token, 'post', 'countries', { isoCode: 'EG', nameAr: 'مصر', nameEn: 'Egypt' })).status, 403);
    const me = await request(t.app).get(`${V1}/me`).set(bearer(viewer.token));
    assert.deepEqual(me.body.data.roles, ['REPORTS_VIEWER']);
    assert.ok(me.body.data.permissions.includes('analytics.view') && !me.body.data.permissions.includes('admins.manage'));
  });

  test('role assignment: super admin assigns; idempotent replay; changed=false on repeat; audited + event', async () => {
    const sa = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const target = await createAdmin(t);
    const key = idemKey();
    const r1 = await put(sa.token, target.userId, 'VERIFICATION_SPECIALIST', key);
    assert.equal(r1.status, 200);
    assert.equal(r1.body.data.changed, true);
    const replay = await put(sa.token, target.userId, 'VERIFICATION_SPECIALIST', key);
    assert.equal(replay.headers['idempotency-replayed'], 'true');
    const repeat = await put(sa.token, target.userId, 'VERIFICATION_SPECIALIST');
    assert.equal(repeat.body.data.changed, false);
    assert.equal(await t.prisma.userRole.count({ where: { userId: target.userId } }), 1);
    assert.equal(await t.prisma.outboxEvent.count({ where: { eventType: 'access.role_assigned' } }), 1);
    const audit = await t.prisma.auditLog.findFirst({ where: { action: 'access.role_assigned' } });
    assert.equal(audit.actorId, sa.userId);
    assert.equal(audit.actorType, 'ADMIN');
  });

  test('privilege escalation prevention: subset rule, self-assignment, non-admin targets, missing permission', async () => {
    await createRole(t, 'ADMIN_MANAGER', ['admins.view', 'admins.manage']);
    const mgr = await adminToken(t, { roles: ['ADMIN_MANAGER'] });
    const other = await createAdmin(t);
    const esc = await put(mgr.token, other.userId, 'SUPER_ADMIN');
    assert.equal(esc.status, 403);
    assert.equal(esc.body.error.code, 'PRIVILEGE_ESCALATION');
    assert.equal((await put(mgr.token, mgr.userId, 'ADMIN_MANAGER')).body.error.code, 'SELF_ROLE_CHANGE');
    const sa = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    assert.equal((await put(sa.token, sa.userId, 'REPORTS_VIEWER')).body.error.code, 'SELF_ROLE_CHANGE');
    const cust = await signUp(t);
    assert.equal((await put(sa.token, cust.user.id, 'REPORTS_VIEWER')).body.error.code, 'NOT_AN_ADMIN');
    const ops = await adminToken(t, { roles: ['OPERATIONS_MANAGER'] });
    assert.equal((await put(ops.token, other.userId, 'REPORTS_VIEWER')).status, 403, 'no admins.manage');
    assert.equal(await t.prisma.userRole.count({ where: { userId: other.userId } }), 0);
    assert.equal(await t.prisma.idempotencyKey.count({ where: { status: 'IN_PROGRESS' } }), 0, 'failed attempts released their keys');
  });

  test('the last SUPER_ADMIN cannot be removed', async () => {
    const a = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    await createRole(t, 'ALL_BUT_SUPER', ALL_PERMISSION_CODES);
    const c = await adminToken(t, { roles: ['ALL_BUT_SUPER'] });
    const r = await del(c.token, a.userId, 'SUPER_ADMIN');
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'LAST_SUPER_ADMIN');
    const b = await createAdmin(t, { roles: ['SUPER_ADMIN'] });
    assert.equal((await del(c.token, b.userId, 'SUPER_ADMIN')).status, 200, 'allowed while another holder remains');
  });

  // ------------------------------------------- Phase 03b security review regressions -----------------------------
  test('REGRESSION: suspended Super Admin holders do not count; the last ACTIVE one cannot be revoked, suspended or deactivated', async () => {
    await createRole(t, 'ALL_BUT_SUPER', ALL_PERMISSION_CODES);
    const c = await adminToken(t, { roles: ['ALL_BUT_SUPER'] });
    const a = await createAdmin(t, { roles: ['SUPER_ADMIN'] });
    const b = await createAdmin(t, { roles: ['SUPER_ADMIN'] });
    const status = (id, s) => request(t.app).patch(`${V1}/admin/users/${id}/status`).set(bearer(c.token)).set('Idempotency-Key', idemKey()).send({ status: s, reason: 'security regression test' });
    assert.equal((await status(b.userId, 'SUSPENDED')).status, 200, 'another active holder remains');
    const revokeA = await del(c.token, a.userId, 'SUPER_ADMIN');
    assert.equal(revokeA.status, 409, 'B is suspended, so A is the last ACTIVE holder');
    assert.equal(revokeA.body.error.code, 'LAST_SUPER_ADMIN');
    for (const s of ['SUSPENDED', 'DEACTIVATED']) {
      const r = await status(a.userId, s);
      assert.equal(r.status, 409, s);
      assert.equal(r.body.error.code, 'LAST_SUPER_ADMIN');
    }
    assert.equal((await t.prisma.user.findUnique({ where: { id: a.userId } })).status, 'ACTIVE');
    assert.equal((await status(b.userId, 'ACTIVE')).status, 200, 'reactivation is always allowed');
    assert.equal((await status(a.userId, 'SUSPENDED')).status, 200, 'now B is active again');
  });

  test('REGRESSION: concurrent removal of two Super Admins leaves exactly one active holder', async () => {
    await createRole(t, 'ALL_BUT_SUPER', ALL_PERMISSION_CODES);
    const c = await adminToken(t, { roles: ['ALL_BUT_SUPER'] });
    const a = await createAdmin(t, { roles: ['SUPER_ADMIN'] });
    const b = await createAdmin(t, { roles: ['SUPER_ADMIN'] });
    const results = await Promise.all([
      request(t.app).patch(`${V1}/admin/users/${a.userId}/status`).set(bearer(c.token)).set('Idempotency-Key', idemKey()).send({ status: 'SUSPENDED', reason: 'race test' }),
      del(c.token, b.userId, 'SUPER_ADMIN'),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409], JSON.stringify(results.map((r) => r.body.error ?? r.body.data)));
    const rows = await t.prisma.$queryRawUnsafe("SELECT COUNT(*) AS n FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.code = 'SUPER_ADMIN' AND u.status = 'ACTIVE'");
    assert.equal(Number(rows[0].n), 1);
  });

  test('REGRESSION: concurrent assignment of the same role -> one change, the rest changed=false (no 409/500)', async () => {
    const sa = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const target = await createAdmin(t);
    const results = await Promise.all(Array.from({ length: 6 }, () => put(sa.token, target.userId, 'REPORTS_VIEWER')));
    assert.ok(results.every((r) => r.status === 200), JSON.stringify(results.map((r) => r.status)));
    assert.equal(results.filter((r) => r.body.data.changed).length, 1);
    assert.equal(await t.prisma.userRole.count({ where: { userId: target.userId } }), 1);
  });

  test('REGRESSION: seed removes (and audits) unexpected permissions on SYSTEM roles; custom roles untouched', async () => {
    const viewer = await t.prisma.role.findUnique({ where: { code: 'REPORTS_VIEWER' } });
    const manage = await t.prisma.permission.findUnique({ where: { code: 'admins.manage' } });
    await t.prisma.rolePermission.create({ data: { roleId: viewer.id, permissionId: manage.id } });
    await createRole(t, 'CUSTOM_ROLE', ['admins.manage']);
    const report = await seedReferenceData(t.prisma);
    assert.deepEqual(report.drift, [{ role: 'REPORTS_VIEWER', removedPermissions: ['admins.manage'] }]);
    assert.equal(report.rolePermissionsRemoved, 1);
    assert.deepEqual(report.customRoles, ['CUSTOM_ROLE']);
    assert.equal(await t.prisma.rolePermission.count({ where: { roleId: viewer.id, permissionId: manage.id } }), 0);
    const custom = await t.prisma.role.findUnique({ where: { code: 'CUSTOM_ROLE' }, include: { permissions: true } });
    assert.equal(custom.permissions.length, 1, 'custom role kept');
    assert.equal(await t.prisma.auditLog.count({ where: { action: 'access.seed_drift_corrected' } }), 1);
    assert.equal((await seedReferenceData(t.prisma)).rolePermissionsRemoved, 0, 'idempotent afterwards');
  });

  test('REGRESSION: database enforces that a city governorate belongs to the city country (composite FK)', async () => {
    const eg = await t.prisma.country.create({ data: { isoCode: 'EG', nameAr: 'مصر', nameEn: 'Egypt' } });
    const sa = await t.prisma.country.create({ data: { isoCode: 'SA', nameAr: 'السعودية', nameEn: 'Saudi Arabia' } });
    const gov = await t.prisma.governorate.create({ data: { countryId: eg.id, code: 'CAIRO', nameAr: 'القاهرة' } });
    await assert.rejects(t.prisma.$executeRawUnsafe(`INSERT INTO cities (id, country_id, governorate_id, code, name_ar) VALUES (UUID(), '${sa.id}', '${gov.id}', 'X', 'x')`), /foreign key|1452/i);
    await t.prisma.$executeRawUnsafe(`INSERT INTO cities (id, country_id, governorate_id, code, name_ar) VALUES (UUID(), '${eg.id}', '${gov.id}', 'OK', 'ok')`);
    assert.equal(await t.prisma.city.count(), 1);
  });

  test('status changes: never self, lesser admins cannot lock out stronger ones, per-profile manage permissions', async () => {
    const ops = await adminToken(t, { roles: ['OPERATIONS_MANAGER'] });
    const sa = await createAdmin(t, { roles: ['SUPER_ADMIN'] });
    const status = (token, id, body) => request(t.app).patch(`${V1}/admin/users/${id}/status`).set(bearer(token)).set('Idempotency-Key', idemKey()).send(body);
    assert.equal((await status(ops.token, ops.userId, { status: 'SUSPENDED', reason: 'self test' })).body.error.code, 'SELF_STATUS_CHANGE');
    assert.equal((await status(ops.token, sa.userId, { status: 'SUSPENDED', reason: 'coup' })).status, 403);
    await createRole(t, 'ADMINS_ONLY', ['admins.view', 'admins.manage']);
    const adminsOnly = await adminToken(t, { roles: ['ADMINS_ONLY'] });
    assert.equal((await status(adminsOnly.token, sa.userId, { status: 'SUSPENDED', reason: 'coup' })).body.error.code, 'PRIVILEGE_ESCALATION');
    const cust = await signUp(t);
    assert.equal((await status(adminsOnly.token, cust.user.id, { status: 'SUSPENDED', reason: 'no customers.manage' })).status, 403);
    assert.equal((await status(ops.token, cust.user.id, { status: 'SUSPENDED' })).status, 422, 'reason required');
    assert.equal((await t.prisma.user.findUnique({ where: { id: cust.user.id } })).status, 'ACTIVE');
  });

  test('cross-account data access: viewers see only permitted profiles; others are 404', async () => {
    const support = await adminToken(t, { roles: ['VERIFICATION_SPECIALIST'] }); // captains.view, no customers.view
    const cust = await signUp(t, { app: 'customer' });
    const cap = await signUp(t, { app: 'captain' });
    assert.equal((await request(t.app).get(`${V1}/admin/users/${cust.user.id}`).set(bearer(support.token))).status, 404);
    const capView = await request(t.app).get(`${V1}/admin/users/${cap.user.id}`).set(bearer(support.token));
    assert.equal(capView.status, 200);
    assert.ok(capView.body.data.captainProfile);
    assert.equal((await request(t.app).get(`${V1}/admin/users?type=customer`).set(bearer(support.token))).status, 403);
    const list = await request(t.app).get(`${V1}/admin/users?type=captain&q=${encodeURIComponent(toE164(cap.phone).slice(-6))}`).set(bearer(support.token));
    assert.equal(list.body.meta.total, 1);
    // a customer token can never read admin endpoints or another customer's profile
    assert.equal((await request(t.app).get(`${V1}/admin/users/${cap.user.id}`).set(bearer(cust.accessToken))).status, 403);
  });

  // ---------------------------------------------------- master data ---------------------------------------------
  test('master data: geography hierarchy, validation, duplicates, fixed services, immutable codes, deactivation', async () => {
    const ops = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const eg = await md(ops.token, 'post', 'countries', { isoCode: 'EG', nameAr: 'مصر', nameEn: 'Egypt', dialCode: '+20' });
    assert.equal(eg.status, 201);
    const sa = await md(ops.token, 'post', 'countries', { isoCode: 'SA', nameAr: 'السعودية', nameEn: 'Saudi Arabia' });
    const cai = await md(ops.token, 'post', 'governorates', { countryId: eg.body.data.id, code: 'CAIRO', nameAr: 'القاهرة' });
    assert.equal(cai.status, 201);
    const city = await md(ops.token, 'post', 'cities', { countryId: eg.body.data.id, governorateId: cai.body.data.id, code: 'NASR_CITY', nameAr: 'مدينة نصر' });
    assert.equal(city.status, 201);
    const wrongCountry = await md(ops.token, 'post', 'cities', { countryId: sa.body.data.id, governorateId: cai.body.data.id, code: 'X1', nameAr: 'x' });
    assert.equal(wrongCountry.status, 422);
    const dup = await md(ops.token, 'post', 'governorates', { countryId: eg.body.data.id, code: 'CAIRO', nameAr: 'القاهرة 2' });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'MASTERDATA_DUPLICATE');
    assert.equal((await md(ops.token, 'post', 'vehicle-types', { code: 'bad code', nameAr: 'x' })).status, 422);
    assert.equal((await md(ops.token, 'post', 'services', { code: 'NEW_SERVICE', nameAr: 'x', nameEn: 'x' })).status, 405);
    const svc = await t.prisma.service.findUnique({ where: { code: 'PASSENGER_RIDE' } });
    assert.equal((await md(ops.token, 'patch', `services/${svc.id}`, { nameAr: 'توصيلة ركاب' })).status, 200);
    assert.equal((await md(ops.token, 'patch', `services/${svc.id}`, { isActive: false })).status, 422, 'services cannot be deactivated');
    assert.equal((await md(ops.token, 'patch', `governorates/${cai.body.data.id}`, { code: 'GIZA' })).status, 422, 'code immutable');
    const tm = await t.prisma.transportMethod.findUnique({ where: { code: 'PUBLIC_TRANSPORT' } });
    assert.equal((await md(ops.token, 'patch', `transport-methods/${tm.id}`, { requiresVehicle: true })).status, 422, 'requiresVehicle immutable');
    // deactivation hides the item and its children from the public API, admins still see it
    assert.equal((await request(t.app).get(`${V1}/master-data/cities?countryId=${eg.body.data.id}`)).body.meta.total, 1);
    assert.equal((await md(ops.token, 'patch', `governorates/${cai.body.data.id}`, { isActive: false })).status, 200);
    assert.equal((await request(t.app).get(`${V1}/master-data/governorates?countryId=${eg.body.data.id}`)).body.meta.total, 0);
    assert.equal((await request(t.app).get(`${V1}/master-data/cities?countryId=${eg.body.data.id}`)).body.meta.total, 0, 'children of an inactive parent hidden');
    const adminList = await request(t.app).get(`${V1}/admin/master-data/governorates?isActive=false`).set(bearer(ops.token));
    assert.equal(adminList.body.meta.total, 1);
    assert.equal((await request(t.app).get(`${V1}/master-data/unknown`)).status, 422);
    assert.equal((await request(t.app).get(`${V1}/master-data/services`)).body.data.length, 3, 'public read, no auth');
    assert.equal(await t.prisma.outboxEvent.count({ where: { eventType: 'masterdata.item_changed' } }), 6);
  });

  test('idempotent master-data creation and transactional rollback on failure', async () => {
    const ops = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const key = idemKey();
    const a = await md(ops.token, 'post', 'shipment-categories', { code: 'PARCEL', nameAr: 'طرد' }, key);
    const b = await md(ops.token, 'post', 'shipment-categories', { code: 'PARCEL', nameAr: 'طرد' }, key);
    assert.equal(a.status, 201);
    assert.equal(b.headers['idempotency-replayed'], 'true');
    assert.equal(b.body.data.id, a.body.data.id);
    assert.equal(await t.prisma.shipmentCategory.count(), 1);
    const conflict = await md(ops.token, 'post', 'shipment-categories', { code: 'OTHER', nameAr: 'x' }, key);
    assert.equal(conflict.status, 422);
    assert.equal(conflict.body.error.code, 'IDEMPOTENCY_KEY_REUSED');
    // a failing mutation leaves no audit row, no outbox event and no idempotency record behind
    const auditsBefore = await t.prisma.auditLog.count();
    const eventsBefore = await t.prisma.outboxEvent.count();
    const dupKey = idemKey();
    const dup = await md(ops.token, 'post', 'shipment-categories', { code: 'PARCEL', nameAr: 'طرد 2' }, dupKey);
    assert.equal(dup.status, 409);
    assert.equal(await t.prisma.auditLog.count(), auditsBefore);
    assert.equal(await t.prisma.outboxEvent.count(), eventsBefore);
    assert.equal(await t.prisma.idempotencyKey.count({ where: { requestKey: dupKey.toLowerCase() } }), 0);
  });

  test('idempotency key normalisation regressions: mixed case replays; NFC vs NFD bodies differ (non-ASCII keys: unit tests)', async () => {
    const ops = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const key = `MiXeD-${idemKey()}`;
    const a = await md(ops.token, 'post', 'vehicle-types', { code: 'SEDAN', nameAr: 'سيدان' }, key);
    const b = await md(ops.token, 'post', 'vehicle-types', { code: 'SEDAN', nameAr: 'سيدان' }, key.toLowerCase());
    assert.equal(a.status, 201);
    assert.equal(b.headers['idempotency-replayed'], 'true', 'keys are case-insensitive by normalisation');
    assert.equal(await t.prisma.vehicleType.count(), 1);
    const short = await md(ops.token, 'post', 'vehicle-types', { code: 'SUV', nameAr: 'x' }, 'too-short');
    assert.equal(short.status, 400);
    const k2 = idemKey();
    const nfc = await md(ops.token, 'post', 'shipment-categories', { code: 'CAFE', nameAr: 'café'.normalize('NFC') }, k2);
    const nfd = await md(ops.token, 'post', 'shipment-categories', { code: 'CAFE', nameAr: 'café'.normalize('NFD') }, k2);
    assert.equal(nfc.status, 201);
    assert.equal(nfd.status, 422, 'byte-different body => different fingerprint => conflict, never a silent replay');
  });

  // -------------------------------------------------------- audit -----------------------------------------------
  test('audit log: append-only API, filters, and no credentials anywhere in stored metadata', async () => {
    const phone = randomPhone();
    const cust = await signUp(t, { phone });
    const code = t.sms.lastCodeFor(toE164(phone));
    await request(t.app).post(`${V1}/auth/refresh`).send({ refreshToken: cust.refreshToken });
    const auditor = await adminToken(t, { roles: ['OPERATIONS_MANAGER'] });
    const list = await request(t.app).get(`${V1}/admin/audit-logs?action=auth.login_succeeded`).set(bearer(auditor.token));
    assert.equal(list.status, 200);
    assert.ok(list.body.meta.total >= 2);
    assert.ok(list.body.data.every((e) => e.ipHash === undefined), 'ip hashes are not returned');
    assert.equal((await request(t.app).delete(`${V1}/admin/audit-logs`).set(bearer(auditor.token))).status, 404, 'no delete route');
    const all = JSON.stringify(await t.prisma.auditLog.findMany());
    for (const secret of [code, cust.refreshToken, cust.accessToken, auditor.password, auditor.refreshToken, t.env.AUTH_JWT_SECRET]) assert.ok(!all.includes(secret), 'secret leaked into audit');
    assert.ok(!all.includes(toE164(phone)));
  });

  // ------------------------------------------------- Valkey outage ----------------------------------------------
  test('Valkey outage: auth endpoints fail closed (503), health stays up, service recovers without restart', async () => {
    let down = true;
    const store = createValkeyRateLimitStore(async () => {
      if (down) throw new Error('connect ECONNREFUSED (simulated outage)');
      return t.valkey.ready('cache');
    });
    const o = await buildRealApi({}, { storeOverride: store });
    try {
      const otp = await request(o.app).post(`${V1}/auth/otp/request`).send({ phone: randomPhone(), app: 'customer' });
      assert.equal(otp.status, 503);
      assert.equal(otp.body.error.code, 'RATE_LIMIT_UNAVAILABLE');
      assert.equal((await request(o.app).post(`${V1}/auth/admin/login`).send({ email: 'a@example.test', password: 'x' })).status, 503);
      assert.equal((await request(o.app).get(`${V1}/health`)).status, 200);
      assert.equal(await o.prisma.otpChallenge.count(), 0, 'nothing written while failing closed');
      down = false;
      const { res } = await requestCode(o, { phone: randomPhone() });
      assert.equal(res.status, 200, 'recovered');
    } finally {
      await o.close();
    }
  });
});
