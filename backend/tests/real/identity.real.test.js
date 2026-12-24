// REAL MySQL (*_test, Phase 03 schema proposal) + REAL Valkey: registration, OTP, sessions, refresh, devices, status.
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { blockedAny, buildRealApi, cleanTables, randomPhone, toE164, sleep } from './helpers.js';
import { V1, device, bearer, requestCode, verify, signUp, signIn, clearOtpLimits, seed, createAdmin, adminLogin, adminToken, idemKey } from './flows.js';

describe('Identity & authentication (real MySQL + real Valkey)', { skip: blockedAny }, () => {
  let t;
  before(async () => { t = await buildRealApi({ REFRESH_REUSE_GRACE_SECONDS: '1', OTP_MAX_ATTEMPTS: '3' }); });
  beforeEach(async () => { await cleanTables(t.prisma); await seed(t); });
  after(() => t.close());

  const me = (token) => request(t.app).get(`${V1}/me`).set(bearer(token));

  // ------------------------------------------------- registration -----------------------------------------------
  test('customer sign-up: OTP -> registration token -> profile + session; nothing is created before verification', async () => {
    const phone = randomPhone();
    const { res, code, challengeId } = await requestCode(t, { phone });
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.match(code, /^\d{6}$/);
    assert.equal(await t.prisma.user.count(), 0, 'no account before verification');
    const v = await verify(t, { challengeId, code });
    assert.equal(v.body.data.status, 'REGISTRATION_REQUIRED');
    assert.equal(await t.prisma.user.count(), 0, 'still no account after verification (FR-AUTH-002)');
    assert.equal(await t.prisma.userSession.count(), 0, 'no session before registration');
    const r = await request(t.app).post(`${V1}/auth/register/customer`).send({ registrationToken: v.body.data.registrationToken, fullName: 'سارة أحمد', email: ' Sara@Example.TEST ', device: device() });
    assert.equal(r.status, 201);
    assert.equal(r.body.data.user.phone, toE164(phone));
    assert.equal(r.body.data.user.customerProfile.email, 'sara@example.test', 'email normalised');
    assert.equal(r.body.data.user.captainProfile, null);
    const m = await me(r.body.data.accessToken);
    assert.equal(m.status, 200);
    assert.equal(m.body.data.app, 'customer');
    assert.equal(await t.prisma.outboxEvent.count({ where: { eventType: 'identity.user_registered' } }), 1, 'event in the same transaction');
    assert.equal(await t.prisma.auditLog.count({ where: { action: 'identity.profile_created' } }), 1);
  });

  test('registration token is single-use and bound to its app', async () => {
    const phone = randomPhone();
    const { code, challengeId } = await requestCode(t, { phone });
    const v = await verify(t, { challengeId, code });
    const token = v.body.data.registrationToken;
    const captain = await request(t.app).post(`${V1}/auth/register/captain`).send({ registrationToken: token, fullName: 'X Y', device: device() });
    assert.equal(captain.status, 401);
    assert.equal(captain.body.error.code, 'REGISTRATION_TOKEN_INVALID');
    const ok = await request(t.app).post(`${V1}/auth/register/customer`).send({ registrationToken: token, fullName: 'X Y', device: device() });
    assert.equal(ok.status, 201);
    const again = await request(t.app).post(`${V1}/auth/register/customer`).send({ registrationToken: token, fullName: 'X Y', device: device() });
    assert.equal(again.status, 401);
    assert.equal(again.body.error.code, 'REGISTRATION_TOKEN_INVALID');
    assert.equal(await t.prisma.customerProfile.count(), 1);
  });

  test('concurrent registrations with the same token create exactly one profile', async () => {
    const phone = randomPhone();
    const { code, challengeId } = await requestCode(t, { phone });
    const v = await verify(t, { challengeId, code });
    const results = await Promise.all(Array.from({ length: 6 }, () => request(t.app).post(`${V1}/auth/register/customer`).send({ registrationToken: v.body.data.registrationToken, fullName: 'Race Test', device: device() })));
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.ok(results.filter((r) => r.status !== 201).every((r) => r.status === 401));
    assert.equal(await t.prisma.user.count(), 1);
    assert.equal(await t.prisma.customerProfile.count(), 1);
  });

  test('one identity, two profiles: same phone signs up as captain -> same user id, captain status NEW', async () => {
    const cust = await signUp(t, { app: 'customer' });
    await clearOtpLimits(t);
    const cap = await signUp(t, { app: 'captain', phone: cust.phone, fullName: 'Captain Name' });
    assert.equal(cap.user.id, cust.user.id);
    assert.equal(cap.user.captainProfile.verificationStatus, 'NEW');
    assert.equal(cap.user.customerProfile.fullName, 'Test User');
    assert.equal(await t.prisma.user.count(), 1);
    const reg = await t.prisma.outboxEvent.findMany({ where: { eventType: 'identity.user_registered' }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(reg.map((e) => [e.payload.profile, e.payload.newIdentity]), [['customer', true], ['captain', false]]);
  });

  test('duplicate identity prevention: an existing customer is signed in (not re-registered); phone formats map to one identity', async () => {
    const cust = await signUp(t, { app: 'customer' });
    for (const variant of [toE164(cust.phone), cust.phone.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)))]) {
      await clearOtpLimits(t);
      const { res, code, challengeId } = await requestCode(t, { phone: variant, e164: toE164(cust.phone) });
      assert.equal(res.status, 200, variant);
      const v = await verify(t, { challengeId, code });
      assert.equal(v.body.data.status, 'AUTHENTICATED');
      assert.equal(v.body.data.user.id, cust.user.id);
    }
    assert.equal(await t.prisma.user.count(), 1);
  });

  test('invalid phone numbers are refused before any code is sent (FR-AUTH-001)', async () => {
    const sentBefore = t.sms.outbox.length;
    for (const phone of ['123', '0223456789', '+966501234567', 'abcdefghij']) {
      const r = await request(t.app).post(`${V1}/auth/otp/request`).send({ phone, app: 'customer' });
      assert.equal(r.status, 422, phone);
      assert.equal(r.body.error.code, 'INVALID_PHONE', phone);
    }
    assert.equal(t.sms.outbox.length, sentBefore);
    assert.equal(await t.prisma.otpChallenge.count(), 0);
  });

  // ------------------------------------------------------ OTP ---------------------------------------------------
  test('OTP stored only as a keyed hash; codes never reach audit metadata', async () => {
    const phone = randomPhone();
    const { code, challengeId } = await requestCode(t, { phone });
    const row = await t.prisma.otpChallenge.findUnique({ where: { id: challengeId } });
    assert.match(row.codeHash, /^[0-9a-f]{64}$/);
    assert.ok(!row.codeHash.includes(code));
    const audits = JSON.stringify(await t.prisma.auditLog.findMany());
    assert.ok(!audits.includes(code));
    assert.ok(!audits.includes(toE164(phone)), 'phone is masked in audit metadata');
  });

  test('wrong codes: attempts are counted (committed even on failure) and the challenge locks at the limit', async () => {
    const { code, challengeId } = await requestCode(t, { phone: randomPhone() });
    const wrong = code === '000000' ? '111111' : '000000';
    const a1 = await verify(t, { challengeId, code: wrong });
    assert.equal(a1.body.error.code, 'OTP_INVALID');
    assert.deepEqual(a1.body.error.details, [{ attemptsLeft: 2 }]);
    await verify(t, { challengeId, code: wrong });
    const a3 = await verify(t, { challengeId, code: wrong });
    assert.equal(a3.body.error.code, 'OTP_LOCKED');
    const correct = await verify(t, { challengeId, code });
    assert.equal(correct.body.error.code, 'OTP_LOCKED', 'correct code no longer accepted');
    assert.equal((await t.prisma.otpChallenge.findUnique({ where: { id: challengeId } })).attemptCount, 3);
  });

  test('expired codes are rejected; replayed codes are rejected', async () => {
    const { code, challengeId } = await requestCode(t, { phone: randomPhone() });
    await t.prisma.otpChallenge.update({ where: { id: challengeId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await verify(t, { challengeId, code })).body.error.code, 'OTP_EXPIRED');
    const cust = await signUp(t);
    await clearOtpLimits(t);
    const second = await requestCode(t, { phone: cust.phone });
    assert.equal((await verify(t, { challengeId: second.challengeId, code: second.code })).body.data.status, 'AUTHENTICATED');
    const replay = await verify(t, { challengeId: second.challengeId, code: second.code });
    assert.equal(replay.status, 400);
    assert.equal(replay.body.error.code, 'OTP_ALREADY_USED');
  });

  test('concurrent verification of one code: exactly one success', async () => {
    const cust = await signUp(t);
    await clearOtpLimits(t);
    const { code, challengeId } = await requestCode(t, { phone: cust.phone });
    const results = await Promise.all(Array.from({ length: 8 }, () => verify(t, { challengeId, code })));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.ok(results.filter((r) => r.status !== 200).every((r) => r.body.error.code === 'OTP_ALREADY_USED'));
  });

  test('resend cooldown (429 + Retry-After), newest code supersedes the old one, send window limit', async () => {
    const phone = randomPhone();
    const first = await requestCode(t, { phone });
    const soon = await request(t.app).post(`${V1}/auth/otp/request`).send({ phone, app: 'customer' });
    assert.equal(soon.status, 429);
    assert.equal(soon.body.error.code, 'OTP_RESEND_TOO_SOON');
    assert.ok(Number(soon.headers['retry-after']) >= 1);
    // simulate the cooldown passing (delete only this test's own key)
    const c = await t.valkey.ready('cache');
    const cooldownKeys = await c.keys(`${t.env.VALKEY_KEY_PREFIX}:otp:cooldown:*`);
    await c.del(...cooldownKeys);
    const second = await requestCode(t, { phone });
    assert.equal(second.res.status, 200);
    assert.equal((await verify(t, { challengeId: first.challengeId, code: first.code })).body.error.code, 'OTP_INVALID', 'superseded');
    assert.equal((await t.prisma.otpChallenge.findUnique({ where: { id: first.challengeId } })).status, 'SUPERSEDED');
    // window: 5 sends per window by default -> 3 more allowed (2 used), the next is refused
    for (let i = 0; i < 3; i += 1) {
      await c.del(...(await c.keys(`${t.env.VALKEY_KEY_PREFIX}:otp:cooldown:*`)));
      assert.equal((await request(t.app).post(`${V1}/auth/otp/request`).send({ phone, app: 'customer' })).status, 200);
    }
    await c.del(...(await c.keys(`${t.env.VALKEY_KEY_PREFIX}:otp:cooldown:*`)));
    const limited = await request(t.app).post(`${V1}/auth/otp/request`).send({ phone, app: 'customer' });
    assert.equal(limited.status, 429);
    assert.equal(limited.body.error.code, 'OTP_SEND_LIMIT');
  });

  test('SMS provider disabled (production default): 503 OTP_DELIVERY_UNAVAILABLE, nothing stored', async () => {
    const off = await buildRealApi({ SMS_PROVIDER: 'disabled' });
    try {
      const r = await request(off.app).post(`${V1}/auth/otp/request`).send({ phone: randomPhone(), app: 'customer' });
      assert.equal(r.status, 503);
      assert.equal(r.body.error.code, 'OTP_DELIVERY_UNAVAILABLE');
      assert.equal(await off.prisma.otpChallenge.count(), 0);
    } finally {
      await off.close();
    }
  });

  // ---------------------------------------------- refresh / sessions --------------------------------------------
  test('refresh rotation: new pair each time; old token within grace -> 409; reuse after grace -> session revoked', async () => {
    const s = await signUp(t);
    const r1 = await request(t.app).post(`${V1}/auth/refresh`).send({ refreshToken: s.refreshToken });
    assert.equal(r1.status, 200);
    assert.notEqual(r1.body.data.refreshToken, s.refreshToken);
    const conflict = await request(t.app).post(`${V1}/auth/refresh`).send({ refreshToken: s.refreshToken });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error.code, 'REFRESH_CONFLICT');
    await sleep(1200);
    const reuse = await request(t.app).post(`${V1}/auth/refresh`).send({ refreshToken: s.refreshToken });
    assert.equal(reuse.status, 401, JSON.stringify(reuse.body.error));
    assert.equal(reuse.body.error.code, 'REFRESH_TOKEN_REUSED');
    const newest = await request(t.app).post(`${V1}/auth/refresh`).send({ refreshToken: r1.body.data.refreshToken });
    assert.equal(newest.status, 401, 'whole family revoked');
    assert.equal((await me(r1.body.data.accessToken)).body.error.code, 'SESSION_REVOKED', 'access tokens die immediately');
    assert.equal(await t.prisma.auditLog.count({ where: { action: 'auth.refresh_reuse_detected' } }), 1);
    const stored = await t.prisma.refreshToken.findMany();
    assert.ok(stored.every((rt) => /^[0-9a-f]{64}$/.test(rt.tokenHash) && rt.tokenHash !== s.refreshToken), 'only hashes stored');
  });

  test('REGRESSION: refresh chain integrity and session boundaries (one family per session, replaced_by_id links)', async () => {
    const a = await signUp(t);
    const b = await signUp(t);
    const r1 = await request(t.app).post(`${V1}/auth/refresh`).send({ refreshToken: a.refreshToken });
    const r2 = await request(t.app).post(`${V1}/auth/refresh`).send({ refreshToken: r1.body.data.refreshToken });
    const chain = await t.prisma.refreshToken.findMany({ where: { sessionId: a.session.id }, orderBy: { createdAt: 'asc' } });
    assert.equal(chain.length, 3);
    assert.deepEqual(chain.map((c) => c.status), ['ROTATED', 'ROTATED', 'ACTIVE']);
    assert.equal(chain[0].replacedById, chain[1].id);
    assert.equal(chain[1].replacedById, chain[2].id);
    assert.equal(r2.body.data.session.id, a.session.id, 'rotation never moves a token to another session');
    const bTokens = await t.prisma.refreshToken.findMany({ where: { sessionId: b.session.id } });
    assert.deepEqual(bTokens.map((x) => x.status), ['ACTIVE'], 'other sessions untouched');
    const sessions = await t.prisma.userSession.findMany({ where: { userId: a.user.id }, include: { device: true } });
    assert.ok(sessions.every((s) => s.device.userId === s.userId && s.device.appType === s.appType), 'session device belongs to same user and app');
  });

  test('concurrent refresh with one token: exactly one rotation, the rest 409, session stays valid', async () => {
    const s = await signUp(t);
    const results = await Promise.all(Array.from({ length: 6 }, () => request(t.app).post(`${V1}/auth/refresh`).send({ refreshToken: s.refreshToken })));
    const ok = results.filter((r) => r.status === 200);
    assert.equal(ok.length, 1);
    assert.ok(results.filter((r) => r.status !== 200).every((r) => r.status === 409));
    assert.equal((await me(ok[0].body.data.accessToken)).status, 200);
  });

  test('logout revokes the session (access + refresh); logout-all revokes every session', async () => {
    const s = await signUp(t);
    assert.equal((await request(t.app).post(`${V1}/auth/logout`).set(bearer(s.accessToken))).status, 200);
    assert.equal((await me(s.accessToken)).status, 401);
    assert.equal((await request(t.app).post(`${V1}/auth/refresh`).send({ refreshToken: s.refreshToken })).body.error.code, 'SESSION_REVOKED');
    const second = await signIn(t, { phone: s.phone });
    const third = await signIn(t, { phone: s.phone });
    const all = await request(t.app).post(`${V1}/auth/logout-all`).set(bearer(third.body.data.accessToken));
    assert.ok(all.body.data.revokedSessions >= 2);
    assert.equal((await me(second.body.data.accessToken)).status, 401);
  });

  test('sessions are device-bound: signing in again on the same device replaces the old session', async () => {
    const dev = device('IOS');
    const s = await signUp(t, { dev });
    const again = await signIn(t, { phone: s.phone, dev });
    assert.equal(again.status, 200);
    assert.equal((await me(s.accessToken)).body.error.code, 'SESSION_REVOKED');
    assert.equal((await me(again.body.data.accessToken)).status, 200);
    assert.equal(await t.prisma.userDevice.count(), 1);
  });

  test('ownership: my sessions/devices only; another user\'s ids are 404 and untouched', async () => {
    const a = await signUp(t);
    const b = await signUp(t);
    const bSessions = await request(t.app).get(`${V1}/me/sessions`).set(bearer(b.accessToken));
    assert.equal(bSessions.body.data.length, 1);
    assert.equal(bSessions.body.data[0].current, true);
    const bDevices = await request(t.app).get(`${V1}/me/devices`).set(bearer(b.accessToken));
    const steal = await request(t.app).delete(`${V1}/me/sessions/${b.session.id}`).set(bearer(a.accessToken));
    assert.equal(steal.status, 404);
    const stealDevice = await request(t.app).delete(`${V1}/me/devices/${bDevices.body.data[0].id}`).set(bearer(a.accessToken));
    assert.equal(stealDevice.status, 404);
    assert.equal((await me(b.accessToken)).status, 200, 'victim unaffected');
    const own = await request(t.app).delete(`${V1}/me/devices/${bDevices.body.data[0].id}`).set(bearer(b.accessToken));
    assert.equal(own.status, 200);
    assert.equal((await me(b.accessToken)).status, 401, 'removing my device ends its sessions');
  });

  test('wrong app and token tampering are rejected', async () => {
    const s = await signUp(t);
    assert.equal((await request(t.app).patch(`${V1}/me/captain-profile`).set(bearer(s.accessToken)).send({ fullName: 'Nope' })).body.error.code, 'WRONG_APP');
    assert.equal((await request(t.app).get(`${V1}/admin/users?type=customer`).set(bearer(s.accessToken))).body.error.code, 'WRONG_APP');
    const parts = s.accessToken.split('.');
    const tampered = `${parts[0]}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(parts[1], 'base64url')), app: 'admin' })).toString('base64url')}.${parts[2]}`;
    assert.equal((await me(tampered)).status, 401);
    assert.equal((await me('not.a.jwt')).status, 401);
    assert.equal((await request(t.app).get(`${V1}/me`).set('Authorization', `Basic ${s.accessToken}`)).status, 401);
    const v = await (async () => { const p = randomPhone(); const c = await requestCode(t, { phone: p }); return verify(t, { challengeId: c.challengeId, code: c.code }); })();
    assert.equal((await me(v.body.data.registrationToken)).status, 401, 'registration token is not an access token');
  });

  test('profile updates: own profile only, validated', async () => {
    const s = await signUp(t);
    const ok = await request(t.app).patch(`${V1}/me/customer-profile`).set(bearer(s.accessToken)).send({ fullName: 'New Name', email: null });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.customerProfile.fullName, 'New Name');
    assert.equal((await request(t.app).patch(`${V1}/me/customer-profile`).set(bearer(s.accessToken)).send({ fullName: '<script>' })).status, 422);
    assert.equal((await request(t.app).patch(`${V1}/me/customer-profile`).set(bearer(s.accessToken)).send({ userId: 'someone-else', fullName: 'X Y' })).status, 422, 'unknown fields rejected');
  });

  // --------------------------------------------------- admin auth -----------------------------------------------
  test('admin login: success, uniform invalid-credential errors, lockout, Argon2id hash stored', async () => {
    const a = await createAdmin(t, { roles: ['REPORTS_VIEWER'] });
    const ok = await adminLogin(t, a);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.data.user.roles, ['REPORTS_VIEWER']);
    const wrong = await adminLogin(t, { email: a.email, password: 'wrong-password' });
    const unknown = await adminLogin(t, { email: 'nobody@example.test', password: 'whatever' });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.message, unknown.body.message);
    assert.equal(wrong.body.error.code, 'INVALID_CREDENTIALS');
    for (let i = 0; i < 4; i += 1) await adminLogin(t, { email: a.email, password: 'wrong-password' });
    const locked = await adminLogin(t, a);
    assert.equal(locked.status, 429, 'locked even with the correct password');
    assert.equal(locked.body.error.code, 'TOO_MANY_ATTEMPTS');
    const profile = await t.prisma.adminProfile.findUnique({ where: { email: a.email } });
    assert.match(profile.passwordHash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    assert.ok(profile.lockedUntil > new Date());
    const audits = JSON.stringify(await t.prisma.auditLog.findMany());
    assert.ok(!audits.includes(a.password) && !audits.includes('wrong-password'));
  });

  test('admin password change revokes all sessions and requires the current password', async () => {
    const a = await adminToken(t, { roles: ['REPORTS_VIEWER'] });
    const bad = await request(t.app).post(`${V1}/me/password`).set(bearer(a.token)).send({ currentPassword: 'nope', newPassword: 'Another-Strong-Passw0rd' });
    assert.equal(bad.status, 401);
    const ok = await request(t.app).post(`${V1}/me/password`).set(bearer(a.token)).send({ currentPassword: a.password, newPassword: 'Another-Strong-Passw0rd' });
    assert.equal(ok.status, 200);
    assert.equal((await me(a.token)).status, 401);
    assert.equal((await adminLogin(t, { email: a.email, password: 'Another-Strong-Passw0rd' })).status, 200);
  });

  // ------------------------------------------------ account status ----------------------------------------------
  test('suspension is enforced immediately everywhere; reactivation restores access', async () => {
    const cust = await signUp(t);
    const ops = await adminToken(t, { roles: ['OPERATIONS_MANAGER'] });
    const s = await request(t.app).patch(`${V1}/admin/users/${cust.user.id}/status`).set(bearer(ops.token)).set('Idempotency-Key', idemKey()).send({ status: 'SUSPENDED', reason: 'fraud review' });
    assert.equal(s.status, 200);
    assert.equal(s.body.data.revokedSessions, 1);
    assert.equal((await me(cust.accessToken)).status, 401, 'session revoked');
    assert.equal((await request(t.app).post(`${V1}/auth/refresh`).send({ refreshToken: cust.refreshToken })).status, 401);
    const login = await signIn(t, { phone: cust.phone });
    assert.equal(login.status, 403);
    assert.equal(login.body.error.code, 'ACCOUNT_SUSPENDED');
    assert.equal(await t.prisma.outboxEvent.count({ where: { eventType: 'identity.user_status_changed' } }), 1);
    const audit = await t.prisma.auditLog.findFirst({ where: { action: 'identity.status_changed' } });
    assert.equal(audit.actorId, ops.userId);
    assert.equal(audit.metadata.reason, 'fraud review');
    await request(t.app).patch(`${V1}/admin/users/${cust.user.id}/status`).set(bearer(ops.token)).set('Idempotency-Key', idemKey()).send({ status: 'ACTIVE', reason: 'cleared' });
    assert.equal((await signIn(t, { phone: cust.phone })).status, 200);
  });
});
