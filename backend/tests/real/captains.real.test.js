// REAL MySQL (*_test, Phase 03b proposal) + REAL Valkey + private temp storage: onboarding, vehicles, documents,
// verification lifecycle, eligibility. Synthetic files only (random bytes behind valid signatures).
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import request from 'supertest';
import { blockedAny, buildRealApi, cleanTables, randomPhone } from './helpers.js';
import { V1, bearer, idemKey, signUp, seed, adminToken, createAdmin, clearOtpLimits } from './flows.js';
import { storageReport } from '../../scripts/storage-orphans.mjs';
import { createValkeyRateLimitStore } from '../../src/infrastructure/valkey/rate-limit.store.js';

const jpeg = (n = 400) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(n)]);
const png = (n = 400) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(n)]);
const pdf = (n = 400) => Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(n)]);
const IDENTITY = [
  { documentTypeCode: 'NATIONAL_ID', groupCode: 'IDENTITY', isRequired: true },
  { documentTypeCode: 'PASSPORT', groupCode: 'IDENTITY', isRequired: true, requiresExpiry: true },
];
const future = () => new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10);

describe('Captains, vehicles, documents, verification (real MySQL + real Valkey + private storage)', { skip: blockedAny }, () => {
  let t;
  before(async () => { t = await buildRealApi({ DOCUMENT_MAX_BYTES: '20000' }); });
  beforeEach(async () => {
    await rm(t.storageDir, { recursive: true, force: true }); // this suite's own temp storage
    await cleanTables(t.prisma);
    await seed(t);
    await t.prisma.vehicleType.create({ data: { code: 'SEDAN', nameAr: 'سيدان' } });
  });
  after(() => t.close());

  const k = (token) => ({ ...bearer(token), 'Idempotency-Key': idemKey() });
  const put = (token, path, body) => request(t.app).put(`${V1}${path}`).set(k(token)).send(body);
  const post = (token, path, body) => request(t.app).post(`${V1}${path}`).set(k(token)).send(body);
  const get = (token, path) => request(t.app).get(`${V1}${path}`).set(bearer(token));
  const upload = (token, query, buf, type = 'image/jpeg', key = idemKey(), extra = {}) =>
    request(t.app).post(`${V1}/captain/documents`).query(query).set({ ...bearer(token), 'Idempotency-Key': key, 'Content-Type': type, ...extra }).send(buf);
  const idDoc = (token, slot, buf = jpeg()) => upload(token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot }, buf);

  async function captain(opts = {}) {
    const c = await signUp(t, { app: 'captain', fullName: 'Captain Test', ...opts });
    return { ...c, token: c.accessToken };
  }
  async function readyCaptain(services = ['LOCAL_SHIPPING'], tms = ['PUBLIC_TRANSPORT']) {
    const c = await captain();
    assert.equal((await put(c.token, '/captain/services', { codes: services })).status, 200);
    assert.equal((await put(c.token, '/captain/transport-methods', { codes: tms })).status, 200);
    return c;
  }
  async function activatePolicy(sa, subject, requirements) {
    const created = await post(sa.token, '/admin/verification/policies', { subject, requirements });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const act = await post(sa.token, `/admin/verification/policies/${created.body.data.id}/activate`, {});
    assert.equal(act.status, 200, JSON.stringify(act.body));
    return created.body.data;
  }
  async function openRequest(c) {
    assert.equal((await idDoc(c.token, 'FRONT')).status, 201);
    assert.equal((await idDoc(c.token, 'BACK')).status, 201);
    const s = await post(c.token, '/captain/verification/submit', { subject: 'CAPTAIN' });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    return s.body.data.requestId;
  }
  async function detail(token, id) {
    return (await get(token, `/admin/verification/requests/${id}`)).body.data;
  }
  async function approveAll(reviewer, requestId) {
    let d = await detail(reviewer.token, requestId);
    let v = d.request.version;
    const sr = await post(reviewer.token, `/admin/verification/requests/${requestId}/start-review`, { expectedVersion: v });
    assert.equal(sr.status, 200, JSON.stringify(sr.body));
    v = sr.body.data.version;
    for (const doc of d.documents) {
      const cur = doc.versions.find((x) => x.status === 'CURRENT');
      const r = await put(reviewer.token, `/admin/verification/requests/${requestId}/items/${cur.id}`, { decision: 'ACCEPTED', expectedVersion: v });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      v = r.body.data.version;
    }
    const ap = await post(reviewer.token, `/admin/verification/requests/${requestId}/approve`, { expectedVersion: v });
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    d = await detail(reviewer.token, requestId);
    return d;
  }

  // ------------------------------------------------- onboarding ----------------------------------------------
  test('onboarding: resumable progress, validated selections, captain-app only, shared identity with customer', async () => {
    const c = await captain();
    let o = (await get(c.token, '/captain/onboarding')).body.data;
    assert.equal(o.verificationStatus, 'NEW');
    assert.ok(o.blockers.includes('SERVICES_NOT_SELECTED') && o.blockers.includes('DOCUMENT_POLICY_MISSING'));
    assert.equal((await put(c.token, '/captain/services', { codes: ['NOT_A_SERVICE'] })).status, 422);
    assert.equal((await put(c.token, '/captain/services', { codes: ['PASSENGER_RIDE'] })).status, 200);
    o = (await get(c.token, '/captain/onboarding')).body.data;
    assert.deepEqual(o.steps.services.selected, ['PASSENGER_RIDE'], 'partial progress saved');
    assert.equal(o.steps.vehicle.required, true, 'rides need a registered vehicle (FR-AUTH-009)');
    assert.ok(o.blockers.includes('VEHICLE_REQUIRED'));
    await put(c.token, '/captain/services', { codes: ['LOCAL_SHIPPING'] });
    o = (await get(c.token, '/captain/onboarding')).body.data;
    assert.equal(o.steps.vehicle.required, false, 'shipping by public transport needs no vehicle');
    const cust = await signUp(t, { app: 'customer' });
    assert.equal((await get(cust.accessToken, '/captain/onboarding')).body.error.code, 'WRONG_APP');
    await clearOtpLimits(t);
    const both = await signUp(t, { app: 'captain', phone: cust.phone });
    assert.equal(both.user.id, cust.user.id, 'customer and captain profiles share one identity');
  });

  // --------------------------------------------------- vehicles ----------------------------------------------
  test('vehicles: validation, normalised plate uniqueness, ownership (404), optimistic versions, archive', async () => {
    const a = await captain();
    const b = await captain();
    const ok = await post(a.token, '/captain/vehicles', { vehicleTypeCode: 'SEDAN', plateNumber: 'أ ب ج ١٢٣', model: 'Corolla', seats: 4, cargoCapacityKg: 80.5 });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.data.verificationStatus, 'NEW');
    const dup = await post(a.token, '/captain/vehicles', { vehicleTypeCode: 'SEDAN', plateNumber: 'أبج-123', model: 'Other', seats: 4 });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'VEHICLE_PLATE_DUPLICATE');
    for (const bad of [{ seats: 0 }, { vehicleTypeCode: 'TANK' }, { plateNumber: '!' }, { model: '<b>' }, { cargoCapacityKg: -1 }, { extra: 1 }]) {
      const r = await post(a.token, '/captain/vehicles', { vehicleTypeCode: 'SEDAN', plateNumber: 'X 1', model: 'M M', seats: 2, ...bad });
      assert.equal(r.status, 422, JSON.stringify(bad));
    }
    const id = ok.body.data.id;
    assert.equal((await get(b.token, `/captain/vehicles/${id}`)).status, 404, 'other captain cannot see it');
    assert.equal((await request(t.app).patch(`${V1}/captain/vehicles/${id}`).set(k(b.token)).send({ expectedVersion: 1, model: 'Hijack' })).status, 404);
    assert.equal((await post(b.token, `/captain/vehicles/${id}/archive`, { expectedVersion: 1 })).status, 404);
    assert.equal((await request(t.app).patch(`${V1}/captain/vehicles/${id}`).set(k(a.token)).send({ expectedVersion: 9, model: 'X Y' })).body.error.code, 'STALE_VERSION');
    const upd = await request(t.app).patch(`${V1}/captain/vehicles/${id}`).set(k(a.token)).send({ expectedVersion: 1, model: 'Corolla 2024' });
    assert.equal(upd.body.data.version, 2);
    assert.equal((await post(a.token, `/captain/vehicles/${id}/archive`, { expectedVersion: 2 })).body.data.status, 'ARCHIVED');
    assert.equal((await get(a.token, '/captain/vehicles')).body.data.length, 1, 'archived, not deleted');
    const audits = JSON.stringify(await t.prisma.auditLog.findMany({ where: { resourceType: 'vehicle' } }));
    assert.ok(!audits.includes('أبج') && !audits.includes('أ ب ج') && !audits.includes('plateNumber') && !audits.includes('Corolla'), 'plate numbers / vehicle data are not copied into audit metadata');
  });

  // --------------------------------------------------- documents ---------------------------------------------
  test('documents: type/size/signature validation, encrypted at rest, private download, replacement history', async () => {
    const c = await captain();
    assert.equal((await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT' }, randomBytes(30000))).status, 413, 'oversized');
    const txt = await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT' }, Buffer.from('hello '.repeat(40)), 'text/plain');
    assert.equal(txt.status, 415);
    const mismatch = await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT' }, jpeg(), 'image/png');
    assert.equal(mismatch.body.error.code, 'FILE_SIGNATURE_MISMATCH');
    const spoof = await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT' }, Buffer.concat([Buffer.from('MZ'), randomBytes(400)]), 'image/jpeg');
    assert.equal(spoof.status, 415, 'executable bytes declared as JPEG are refused');
    assert.equal((await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'SIDE' }, jpeg())).status, 422, 'unknown slot');
    assert.equal((await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'PASSPORT', slot: 'DATA_PAGE', expiresOn: '2000-01-01' }, pdf(), 'application/pdf')).body.error.code, 'DOCUMENT_EXPIRED');
    assert.equal((await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT', vehicleId: '../../etc' }, jpeg())).status, 422, 'path-like ids rejected by validation');

    const bytes = png();
    const v1 = await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT' }, bytes, 'image/png', idemKey(), { 'X-File-Name': '..%2F..%2Fsecret id card.png' });
    assert.equal(v1.status, 201, JSON.stringify(v1.body));
    const row = await t.prisma.documentVersion.findUnique({ where: { id: v1.body.data.version.id } });
    assert.match(row.storageKey, /^[a-f0-9]{64}$/);
    assert.equal(row.originalFilename, 'secret id card.png', 'display name sanitised, no path');
    assert.equal(row.mimeType, 'image/png');
    const onDisk = await readFile(join(t.storageDir, row.storageKey.slice(0, 2), row.storageKey.slice(2, 4), row.storageKey));
    assert.equal(onDisk.subarray(0, 4).toString(), 'KMD1', 'AES-GCM envelope');
    assert.ok(!onDisk.includes(bytes.subarray(8, 64)), 'plaintext never on disk');

    const dl = await get(c.token, `/captain/documents/${v1.body.data.documentId}/versions/${row.id}/content`).buffer(true).parse((res, cb) => { const chunks = []; res.on('data', (d) => chunks.push(d)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    assert.equal(dl.status, 200);
    assert.ok(dl.body.equals(bytes), 'decrypted bytes identical');
    assert.equal(dl.headers['cache-control'], 'no-store, private');
    assert.match(dl.headers['content-disposition'], /^attachment; filename="document-[0-9a-f-]+\.png"$/);
    assert.equal(dl.headers['x-content-type-options'], 'nosniff');
    assert.match(dl.headers['content-security-policy'], /sandbox/);

    const other = await captain();
    assert.equal((await get(other.token, `/captain/documents/${v1.body.data.documentId}/versions/${row.id}/content`)).status, 404, 'cross-account download refused');
    assert.equal((await get(other.token, `/captain/documents/${v1.body.data.documentId}`)).status, 404);

    const v2 = await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT' }, jpeg());
    assert.equal(v2.body.data.version.versionNo, 2);
    const hist = (await get(c.token, `/captain/documents/${v1.body.data.documentId}`)).body.data.versions;
    assert.deepEqual(hist.map((h) => [h.versionNo, h.status]), [[2, 'CURRENT'], [1, 'SUPERSEDED']]);
    assert.equal((await get(c.token, `/captain/documents/${v1.body.data.documentId}/versions/${row.id}/content`)).status, 200, 'old versions stay downloadable (never deleted)');
    assert.ok(await t.prisma.auditLog.count({ where: { action: 'document.accessed' } }) >= 2, 'access log (NFR-SEC-05)');
  });

  test('document access control for reviewers, idempotent upload replay, integrity failure detection', async () => {
    const c = await captain();
    const key = idemKey();
    const buf = jpeg();
    const a = await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT' }, buf, 'image/jpeg', key);
    const b = await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT' }, buf, 'image/jpeg', key);
    assert.equal(b.headers['idempotency-replayed'], 'true');
    assert.equal(b.body.data.version.id, a.body.data.version.id);
    assert.equal(await t.prisma.documentVersion.count(), 1);
    assert.equal((await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT' }, jpeg(), 'image/jpeg', key)).status, 422, 'same key, different file');
    const vid = a.body.data.version.id;
    const ops = await adminToken(t, { roles: ['OPERATIONS_MANAGER'] });
    const ver = await adminToken(t, { roles: ['VERIFICATION_SPECIALIST'] });
    assert.equal((await get(ops.token, `/admin/verification/document-versions/${vid}/content`)).status, 403, 'operations cannot open identity documents');
    assert.equal((await get(c.token, `/admin/verification/document-versions/${vid}/content`)).status, 403);
    assert.equal((await get(ver.token, `/admin/verification/document-versions/${vid}/content`)).status, 200);
    const log = await t.prisma.auditLog.findFirst({ where: { action: 'document.accessed', actorId: ver.userId } });
    assert.equal(log.metadata.purpose, 'review');
    const row = await t.prisma.documentVersion.findUnique({ where: { id: vid } });
    const p = join(t.storageDir, row.storageKey.slice(0, 2), row.storageKey.slice(2, 4), row.storageKey);
    const enc = await readFile(p);
    enc[enc.length - 1] ^= 0xff;
    await writeFile(p, enc);
    const bad = await get(ver.token, `/admin/verification/document-versions/${vid}/content`);
    assert.equal(bad.status, 500);
    assert.equal(bad.body.error.code, 'DOCUMENT_INTEGRITY_FAILED');
  });

  test('upload failure after the file write is compensated; orphan report finds only unreferenced files', async () => {
    const c = await captain();
    // Induce a failure AFTER the encrypted object was written and the version row inserted (audit write fails
    // inside the same transaction) by wrapping the shared audit service of this test app only.
    const realRecord = t.s.audit.record;
    t.s.audit.record = async (db, entry, ctx) => {
      if (entry.action === 'document.version_uploaded') throw new Error('test-induced failure after file write');
      return realRecord.call(t.s.audit, db, entry, ctx);
    };
    try {
      const before = (await t.storage.list()).length;
      const r = await upload(c.token, { subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT' }, jpeg());
      assert.equal(r.status, 500);
      assert.equal((await t.storage.list()).length, before, 'written object deleted by compensation');
      assert.equal(await t.prisma.documentVersion.count(), 0, 'version row rolled back');
      assert.equal(await t.prisma.outboxEvent.count({ where: { eventType: 'document.version_uploaded' } }), 0);
      assert.equal(await t.prisma.idempotencyKey.count(), 0, 'idempotency key released');
    } finally {
      t.s.audit.record = realRecord;
    }
    const ok = await idDoc(c.token, 'BACK');
    assert.equal(ok.status, 201);
    const orphanKey = randomBytes(32).toString('hex'); // simulate a crash between file write and DB commit
    await mkdir(join(t.storageDir, orphanKey.slice(0, 2), orphanKey.slice(2, 4)), { recursive: true });
    await writeFile(join(t.storageDir, orphanKey.slice(0, 2), orphanKey.slice(2, 4), orphanKey), randomBytes(64));
    const dry = await storageReport({ prisma: t.prisma, storage: t.storage, minAgeHours: 0 });
    assert.deepEqual(dry.orphans, [orphanKey]);
    assert.deepEqual(dry.deleted, [], 'dry run deletes nothing');
    const del = await storageReport({ prisma: t.prisma, storage: t.storage, minAgeHours: 0, remove: true });
    assert.deepEqual(del.deleted, [orphanKey]);
    assert.equal(del.referenced, 1);
    assert.equal((await t.storage.list()).length, 1, 'referenced document untouched');
  });

  // ------------------------------------------------ verification ---------------------------------------------
  test('verification is blocked (fail closed) without an active requirement policy', async () => {
    const c = await readyCaptain();
    await idDoc(c.token, 'FRONT');
    const s = await post(c.token, '/captain/verification/submit', { subject: 'CAPTAIN' });
    assert.equal(s.status, 409);
    assert.equal(s.body.error.code, 'DOCUMENT_POLICY_MISSING');
    const e = (await get(c.token, '/captain/eligibility?service=LOCAL_SHIPPING&transportMethod=PUBLIC_TRANSPORT')).body.data;
    assert.equal(e.eligible, false);
    assert.ok(e.reasons.some((r) => r.code === 'DOCUMENT_POLICY_MISSING'));
  });

  test('full lifecycle: submit -> review -> correction -> resubmit -> approve, with locks, history, audit, events', async () => {
    const sa = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const ver = await adminToken(t, { roles: ['VERIFICATION_SPECIALIST'] });
    await activatePolicy(sa, 'CAPTAIN', IDENTITY);
    const c = await readyCaptain();
    await idDoc(c.token, 'FRONT');
    const inc = await post(c.token, '/captain/verification/submit', { subject: 'CAPTAIN' });
    assert.equal(inc.body.error.code, 'DOCUMENTS_INCOMPLETE');
    assert.ok(inc.body.error.details.some((d) => d.code === 'DOCUMENT_MISSING' && d.slot === 'BACK'));
    await idDoc(c.token, 'BACK');
    const sub = await post(c.token, '/captain/verification/submit', { subject: 'CAPTAIN' });
    assert.equal(sub.status, 201);
    const requestId = sub.body.data.requestId;
    assert.equal((await idDoc(c.token, 'FRONT')).body.error.code, 'DOCUMENT_UNDER_REVIEW', 'documents frozen during review');
    assert.equal((await put(c.token, '/captain/services', { codes: ['INTERNATIONAL_SHIPPING'] })).body.error.code, 'VERIFICATION_IN_PROGRESS');
    assert.equal((await post(c.token, '/captain/verification/submit', { subject: 'CAPTAIN' })).body.error.code, 'VERIFICATION_ALREADY_OPEN');

    const queue = await get(ver.token, '/admin/verification/requests?status=SUBMITTED');
    assert.equal(queue.body.meta.total, 1);
    let d = await detail(ver.token, requestId);
    const sr = await post(ver.token, `/admin/verification/requests/${requestId}/start-review`, { expectedVersion: d.request.version });
    let v = sr.body.data.version;
    const front = d.documents.find((x) => x.slot === 'FRONT').versions[0];
    assert.equal((await put(ver.token, `/admin/verification/requests/${requestId}/items/${front.id}`, { decision: 'NEEDS_CORRECTION', expectedVersion: v })).status, 422, 'note required');
    const corr = await put(ver.token, `/admin/verification/requests/${requestId}/items/${front.id}`, { decision: 'NEEDS_CORRECTION', note: 'Photo is blurred', expectedVersion: v });
    v = corr.body.data.version;
    assert.equal((await post(ver.token, `/admin/verification/requests/${requestId}/approve`, { expectedVersion: v })).body.error.code, 'CORRECTIONS_PENDING');
    const rc = await post(ver.token, `/admin/verification/requests/${requestId}/request-completion`, { expectedVersion: v, message: 'Please upload a clear photo of the front side' });
    assert.equal(rc.body.data.subjectStatus, 'NEEDS_COMPLETION');
    const mine = (await get(c.token, '/captain/verification')).body.data;
    assert.equal(mine.captain.verificationStatus, 'NEEDS_COMPLETION');
    assert.equal(mine.requests[0].notes[0].body, 'Please upload a clear photo of the front side');
    assert.equal(mine.requests[0].corrections[0].note, 'Photo is blurred');

    assert.equal((await idDoc(c.token, 'FRONT')).status, 201, 'correction allowed after completion request');
    const resub = await post(c.token, '/captain/verification/submit', { subject: 'CAPTAIN' });
    assert.equal(resub.status, 201);
    const d2 = await approveAll(ver, resub.body.data.requestId);
    assert.equal(d2.request.status, 'APPROVED');
    assert.equal((await t.prisma.captainProfile.findFirst({ where: { userId: c.user.id } })).verificationStatus, 'VERIFIED');
    const hist = await t.prisma.verificationStatusHistory.findMany({ orderBy: { createdAt: 'asc' } });
    assert.deepEqual(hist.map((h) => `${h.fromStatus}>${h.toStatus}`), ['NEW>UNDER_REVIEW', 'UNDER_REVIEW>NEEDS_COMPLETION', 'NEEDS_COMPLETION>UNDER_REVIEW', 'UNDER_REVIEW>VERIFIED']);
    const items = await t.prisma.verificationReviewItem.findMany({ where: { requestId: resub.body.data.requestId } });
    assert.equal(items.length, 2);
    assert.ok(items.every((i) => i.reviewerId === ver.userId), 'reviewer identity recorded');
    assert.equal(await t.prisma.outboxEvent.count({ where: { eventType: 'verification.approved' } }), 1);
    assert.equal(await t.prisma.outboxEvent.count({ where: { eventType: 'verification.subject_status_changed' } }), 4);
    assert.equal((await idDoc(c.token, 'FRONT')).body.error.code, 'DOCUMENT_LOCKED', 'accepted documents of a verified captain cannot be swapped');
    const events = JSON.stringify(await t.prisma.outboxEvent.findMany());
    assert.ok(!events.includes('Photo is blurred') && !events.includes('Captain Test'), 'no notes or names in events');
  });

  test('stale approvals and concurrent decisions: version tokens, one winner, policy change, self-review', async () => {
    const sa = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const ver = await adminToken(t, { roles: ['VERIFICATION_SPECIALIST'] });
    const ver2 = await adminToken(t, { roles: ['VERIFICATION_SPECIALIST'] });
    await activatePolicy(sa, 'CAPTAIN', IDENTITY);
    const c = await readyCaptain();
    const requestId = await openRequest(c);
    const d = await detail(ver.token, requestId);
    const both = await Promise.all([ver, ver2].map((r) => post(r.token, `/admin/verification/requests/${requestId}/start-review`, { expectedVersion: d.request.version })));
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
    let v = both.find((r) => r.status === 200).body.data.version;
    for (const doc of d.documents) {
      const r = await put(ver.token, `/admin/verification/requests/${requestId}/items/${doc.versions[0].id}`, { decision: 'ACCEPTED', expectedVersion: v });
      v = r.body.data.version;
    }
    const stale = await post(ver.token, `/admin/verification/requests/${requestId}/approve`, { expectedVersion: v - 1 });
    assert.equal(stale.body.error.code, 'STALE_REVIEW');
    await activatePolicy(sa, 'CAPTAIN', [{ documentTypeCode: 'PASSPORT', groupCode: 'IDENTITY', isRequired: true }]);
    const changed = await post(ver.token, `/admin/verification/requests/${requestId}/approve`, { expectedVersion: v });
    assert.equal(changed.body.error.code, 'POLICY_CHANGED', 'approval against an outdated policy refused');
    assert.equal((await t.prisma.captainProfile.findFirst({ where: { userId: c.user.id } })).verificationStatus, 'UNDER_REVIEW');
    const race = await Promise.all([ver, ver2].map((r) => post(r.token, `/admin/verification/requests/${requestId}/request-completion`, { expectedVersion: v, message: 'policy changed, please resubmit' })));
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 409], 'exactly one concurrent decision wins');
    assert.equal(await t.prisma.verificationStatusHistory.count({ where: { toStatus: 'NEEDS_COMPLETION' } }), 1);

    // self-review: an admin who is also the captain cannot review their own request
    const selfAdmin = await createAdmin(t, { roles: ['VERIFICATION_SPECIALIST'] });
    await t.prisma.captainProfile.create({ data: { userId: selfAdmin.userId, fullName: 'Self Reviewer' } });
    const captainRow = await t.prisma.captainProfile.findFirst({ where: { userId: selfAdmin.userId } });
    const reqRow = await t.prisma.verificationRequest.create({ data: { captainId: captainRow.id, subject: 'CAPTAIN', subjectRef: captainRow.id, openKey: captainRow.id, policyId: (await t.prisma.documentRequirementPolicy.findFirst({ where: { status: 'ACTIVE' } })).id } });
    const selfLogin = await request(t.app).post(`${V1}/auth/admin/login`).send({ email: selfAdmin.email, password: selfAdmin.password });
    const self = await post(selfLogin.body.data.accessToken, `/admin/verification/requests/${reqRow.id}/start-review`, { expectedVersion: 1 });
    assert.equal(self.status, 403);
    assert.equal(self.body.error.code, 'SELF_REVIEW');
  });

  test('concurrent submissions create exactly one open request', async () => {
    const sa = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    await activatePolicy(sa, 'CAPTAIN', IDENTITY);
    const c = await readyCaptain();
    await idDoc(c.token, 'FRONT');
    await idDoc(c.token, 'BACK');
    const results = await Promise.all(Array.from({ length: 5 }, () => post(c.token, '/captain/verification/submit', { subject: 'CAPTAIN' })));
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.ok(results.filter((r) => r.status !== 201).every((r) => r.status === 409));
    assert.equal(await t.prisma.verificationRequest.count(), 1);
  });

  test('RBAC: operations can view but not decide or open documents; only SUPER_ADMIN configures policies', async () => {
    const sa = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const ops = await adminToken(t, { roles: ['OPERATIONS_MANAGER'] });
    const ver = await adminToken(t, { roles: ['VERIFICATION_SPECIALIST'] });
    const sup = await adminToken(t, { roles: ['CUSTOMER_SUPPORT'] });
    await activatePolicy(sa, 'CAPTAIN', IDENTITY);
    const c = await readyCaptain();
    const requestId = await openRequest(c);
    assert.equal((await get(ops.token, `/admin/verification/requests/${requestId}`)).status, 200);
    assert.equal((await post(ops.token, `/admin/verification/requests/${requestId}/start-review`, { expectedVersion: 1 })).status, 403);
    assert.equal((await get(sup.token, '/admin/verification/requests')).status, 403, 'support has no verification access');
    assert.equal((await post(ver.token, '/admin/verification/policies', { subject: 'CAPTAIN', requirements: [] })).status, 403, 'specialists cannot change requirements');
    assert.equal((await post(ver.token, '/admin/verification/document-types', { code: 'X', nameAr: 'x', nameEn: 'x', subject: 'CAPTAIN', slots: ['A1'] })).status, 403);
    assert.equal((await get(c.token, '/admin/verification/requests')).body.error.code, 'WRONG_APP');
    const viewerRole = await t.prisma.role.findUnique({ where: { code: 'OPERATIONS_MANAGER' }, include: { permissions: { include: { permission: true } } } });
    assert.ok(!viewerRole.permissions.some((p) => ['verification.documents.view', 'verification.configure', 'verification.review'].includes(p.permission.code)));
  });

  test('vehicle verification + eligibility with stable reason codes (fail closed until every policy exists)', async () => {
    const sa = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const ver = await adminToken(t, { roles: ['VERIFICATION_SPECIALIST'] });
    await activatePolicy(sa, 'CAPTAIN', IDENTITY);
    const c = await readyCaptain(['LOCAL_SHIPPING', 'PASSENGER_RIDE'], ['PUBLIC_TRANSPORT', 'PRIVATE_VEHICLE']);
    const veh = await post(c.token, '/captain/vehicles', { vehicleTypeCode: 'SEDAN', plateNumber: 'ق ر ب 456', model: 'Elantra', seats: 4 });
    const codes = async (q) => (await get(c.token, `/captain/eligibility?${q}`)).body.data.reasons.map((r) => r.code);
    assert.ok((await codes('service=LOCAL_SHIPPING&transportMethod=PUBLIC_TRANSPORT')).includes('CAPTAIN_NOT_VERIFIED'));

    const reqId = await openRequest(c);
    await approveAll(ver, reqId);
    let r = await codes('service=LOCAL_SHIPPING&transportMethod=PUBLIC_TRANSPORT');
    assert.deepEqual(r, ['COMPATIBILITY_NOT_CONFIGURED'], 'no default compatibility (DEC-20)');
    assert.equal((await put(sa.token, '/admin/compatibility/PUBLIC_TRANSPORT/PASSENGER_RIDE', { isActive: true })).body.error.code, 'RIDES_REQUIRE_VEHICLE');
    await put(sa.token, '/admin/compatibility/PUBLIC_TRANSPORT/LOCAL_SHIPPING', { isActive: true });
    await put(sa.token, '/admin/compatibility/PRIVATE_VEHICLE/PASSENGER_RIDE', { isActive: true });
    const ok = (await get(c.token, '/captain/eligibility?service=LOCAL_SHIPPING&transportMethod=PUBLIC_TRANSPORT')).body.data;
    assert.equal(ok.eligible, true, JSON.stringify(ok.reasons));

    r = await codes('service=PASSENGER_RIDE&transportMethod=PRIVATE_VEHICLE');
    assert.deepEqual(r, ['VEHICLE_REQUIRED']);
    r = await codes(`service=PASSENGER_RIDE&transportMethod=PRIVATE_VEHICLE&vehicleId=${veh.body.data.id}`);
    assert.ok(r.includes('VEHICLE_NOT_VERIFIED') && r.includes('DOCUMENT_POLICY_MISSING'), r.join());
    const vsub = await post(c.token, '/captain/verification/submit', { subject: 'VEHICLE', vehicleId: veh.body.data.id });
    assert.equal(vsub.body.error.code, 'DOCUMENT_POLICY_MISSING');
    await post(sa.token, '/admin/verification/document-types', { code: 'VEHICLE_LICENSE', nameAr: 'رخصة السيارة', nameEn: 'Vehicle licence', subject: 'VEHICLE', slots: ['FRONT'] });
    await activatePolicy(sa, 'VEHICLE', [{ documentTypeCode: 'VEHICLE_LICENSE', groupCode: 'VEHICLE_LICENSE', isRequired: true, requiresExpiry: true }]);
    const vdoc = await upload(c.token, { subject: 'VEHICLE', vehicleId: veh.body.data.id, documentTypeCode: 'VEHICLE_LICENSE', slot: 'FRONT', expiresOn: future() }, pdf(), 'application/pdf');
    assert.equal(vdoc.status, 201, JSON.stringify(vdoc.body));
    const vreq = await post(c.token, '/captain/verification/submit', { subject: 'VEHICLE', vehicleId: veh.body.data.id });
    assert.equal(vreq.status, 201);
    assert.equal((await request(t.app).patch(`${V1}/captain/vehicles/${veh.body.data.id}`).set(k(c.token)).send({ expectedVersion: 2, model: 'Swap' })).body.error.code, 'VEHICLE_LOCKED');
    await approveAll(ver, vreq.body.data.requestId);
    const rides = (await get(c.token, `/captain/eligibility?service=PASSENGER_RIDE&transportMethod=PRIVATE_VEHICLE&vehicleId=${veh.body.data.id}`)).body.data;
    assert.equal(rides.eligible, true, JSON.stringify(rides.reasons));

    await t.prisma.documentVersion.updateMany({ where: { document: { subject: 'VEHICLE' } }, data: { expiresOn: new Date('2001-01-01') } });
    r = await codes(`service=PASSENGER_RIDE&transportMethod=PRIVATE_VEHICLE&vehicleId=${veh.body.data.id}`);
    assert.deepEqual(r, ['DOCUMENT_EXPIRED'], 'expired documents block eligibility');
    const other = await captain();
    assert.ok((await codes(`service=PASSENGER_RIDE&transportMethod=PRIVATE_VEHICLE&vehicleId=${veh.body.data.id}`)).length > 0);
    assert.deepEqual((await get(other.token, `/captain/eligibility?service=PASSENGER_RIDE&transportMethod=PRIVATE_VEHICLE&vehicleId=${veh.body.data.id}`)).body.data.reasons.map((x) => x.code).filter((x) => x.startsWith('VEHICLE')), ['VEHICLE_NOT_FOUND'], 'cannot use another captain vehicle');
    const susp = await adminToken(t, { roles: ['OPERATIONS_MANAGER'] });
    await request(t.app).patch(`${V1}/admin/users/${c.user.id}/status`).set(k(susp.token)).send({ status: 'SUSPENDED', reason: 'eligibility check' });
    const adminView = (await get(ver.token, `/admin/captains/${c.user.id}/eligibility?service=LOCAL_SHIPPING&transportMethod=PUBLIC_TRANSPORT`)).body.data;
    assert.ok(adminView.reasons.some((x) => x.code === 'ACCOUNT_NOT_ACTIVE'));
  });

  test('failed decisions roll back completely (no status change, history, audit or event)', async () => {
    const sa = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const ver = await adminToken(t, { roles: ['VERIFICATION_SPECIALIST'] });
    await activatePolicy(sa, 'CAPTAIN', IDENTITY);
    const c = await readyCaptain();
    const requestId = await openRequest(c);
    const d = await detail(ver.token, requestId);
    const sr = await post(ver.token, `/admin/verification/requests/${requestId}/start-review`, { expectedVersion: d.request.version });
    const counts = async () => [await t.prisma.verificationStatusHistory.count(), await t.prisma.auditLog.count({ where: { action: { startsWith: 'verification.' } } }), await t.prisma.outboxEvent.count({ where: { eventType: { startsWith: 'verification.' } } })];
    const before = await counts();
    const notMet = await post(ver.token, `/admin/verification/requests/${requestId}/approve`, { expectedVersion: sr.body.data.version });
    assert.equal(notMet.body.error.code, 'REQUIREMENTS_NOT_MET', 'nothing accepted yet');
    assert.deepEqual(await counts(), before);
    assert.equal((await t.prisma.captainProfile.findFirst({ where: { userId: c.user.id } })).verificationStatus, 'UNDER_REVIEW');
    assert.equal(await t.prisma.idempotencyKey.count({ where: { status: 'IN_PROGRESS' } }), 0);
  });

  test('Valkey outage: document uploads fail closed (503) and recover; audit never stores file data or names', async () => {
    let down = true;
    const store = createValkeyRateLimitStore(async () => {
      if (down) throw new Error('simulated outage');
      return t.valkey.ready('cache');
    });
    const o = await buildRealApi({ DOCUMENT_MAX_BYTES: '20000' }, { storeOverride: store });
    try {
      await o.prisma.vehicleType.findFirst();
      down = false;
      const c = await signUp(o, { app: 'captain', phone: randomPhone(), fullName: 'Outage Captain' });
      down = true;
      const r = await request(o.app).post(`${V1}/captain/documents`).query({ subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT' })
        .set({ ...bearer(c.accessToken), 'Idempotency-Key': idemKey(), 'Content-Type': 'image/jpeg', 'X-File-Name': 'my-real-name.jpg' }).send(jpeg());
      assert.equal(r.status, 503);
      assert.equal(await o.prisma.documentVersion.count(), 0);
      assert.equal((await o.storage.list()).length, 0, 'nothing written while failing closed');
      down = false;
      const ok = await request(o.app).post(`${V1}/captain/documents`).query({ subject: 'CAPTAIN', documentTypeCode: 'NATIONAL_ID', slot: 'FRONT' })
        .set({ ...bearer(c.accessToken), 'Idempotency-Key': idemKey(), 'Content-Type': 'image/jpeg', 'X-File-Name': 'my-real-name.jpg' }).send(jpeg());
      assert.equal(ok.status, 201);
      const audits = JSON.stringify(await o.prisma.auditLog.findMany({ where: { action: { startsWith: 'document.' } } }));
      assert.ok(!audits.includes('my-real-name'), 'file names never in audit');
    } finally {
      await o.close();
    }
  });
});
