// MOCKED / pure-logic tests for Phase 03b (no MySQL, no Valkey). Real equivalents: tests/real/captains.real.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from '../../src/config/env.js';
import { validateUpload, detectFileType, sanitizeFilename } from '../../src/modules/documents/file-validation.js';
import { createDocumentCipher } from '../../src/infrastructure/storage/document-cipher.js';
import { createLocalPrivateStorage, STORAGE_KEY } from '../../src/infrastructure/storage/private-storage.js';
import { normalizePlate } from '../../src/modules/vehicles/vehicles.validation.js';
import { createRequirementsEvaluator } from '../../src/modules/verification/requirements.js';
import { ROLES, ALL_PERMISSION_CODES } from '../../src/modules/access-control/access-control.catalog.js';
import { buildOpenApiDocument } from '../../src/config/swagger.js';
import { captainsSwagger } from '../../src/modules/captains/captains.swagger.js';

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(200)]);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(200)]);
const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(200)]);
const ALLOWED = ['image/jpeg', 'image/png', 'application/pdf'];

test('file validation: allow-list + signature match; size bounds; stored type comes from the signature', () => {
  assert.deepEqual(validateUpload({ buffer: jpeg, declaredType: 'image/jpeg', allowed: ALLOWED, maxBytes: 10_000 }), { mime: 'image/jpeg', ext: 'jpg' });
  assert.deepEqual(validateUpload({ buffer: png, declaredType: 'image/png; charset=binary', allowed: ALLOWED, maxBytes: 10_000 }), { mime: 'image/png', ext: 'png' });
  assert.equal(validateUpload({ buffer: pdf, declaredType: 'application/pdf', allowed: ['image/jpeg'], maxBytes: 10_000 }).error, 'FILE_TYPE_NOT_ALLOWED');
  assert.equal(validateUpload({ buffer: jpeg, declaredType: 'image/png', allowed: ALLOWED, maxBytes: 10_000 }).error, 'FILE_SIGNATURE_MISMATCH');
  assert.equal(validateUpload({ buffer: Buffer.concat([Buffer.from('<svg'), randomBytes(200)]), declaredType: 'image/svg+xml', allowed: ALLOWED, maxBytes: 10_000 }).error, 'FILE_TYPE_NOT_ALLOWED');
  assert.equal(validateUpload({ buffer: Buffer.concat([Buffer.from('MZ'), randomBytes(200)]), declaredType: 'image/jpeg', allowed: ALLOWED, maxBytes: 10_000 }).error, 'FILE_TYPE_NOT_ALLOWED');
  assert.equal(validateUpload({ buffer: jpeg, declaredType: 'image/jpeg', allowed: ALLOWED, maxBytes: 100 }).error, 'FILE_TOO_LARGE');
  assert.equal(validateUpload({ buffer: Buffer.from([0xff, 0xd8, 0xff]), declaredType: 'image/jpeg', allowed: ALLOWED, maxBytes: 100 }).error, 'FILE_TOO_SMALL');
  assert.equal(validateUpload({ buffer: Buffer.alloc(0), declaredType: 'image/jpeg', allowed: ALLOWED, maxBytes: 100 }).error, 'FILE_EMPTY');
  assert.equal(detectFileType(Buffer.from('plain text file')), null);
});

test('filenames are display-only and sanitised (no paths, no control characters)', () => {
  assert.equal(sanitizeFilename('..%2F..%2Fetc%2Fpasswd'), 'passwd');
  assert.equal(sanitizeFilename('C:\\Users\\x\\scan.pdf'), 'scan.pdf');
  assert.equal(sanitizeFilename('بطاقة الهوية.jpg'), 'بطاقة الهوية.jpg');
  assert.equal(sanitizeFilename('bad\u0000\u202Ename<script>.png'), 'badnamescript.png');
  assert.equal(sanitizeFilename('..'), null);
  assert.equal(sanitizeFilename(''), null);
  assert.ok(sanitizeFilename('a'.repeat(500)).length <= 100);
});

test('document cipher: AES-256-GCM round trip, tamper detection, key-id routing, bad keys refused', () => {
  const key = randomBytes(32).toString('base64');
  const c = createDocumentCipher({ keyId: 'k1', keyBase64: key });
  const enc = c.encrypt(pdf);
  assert.equal(enc.subarray(0, 4).toString(), 'KMD1');
  assert.ok(!enc.includes(pdf.subarray(9, 60)), 'ciphertext does not contain plaintext');
  assert.ok(c.decrypt(enc).equals(pdf));
  assert.notDeepEqual(c.encrypt(pdf), enc, 'random IV per object');
  const tampered = Buffer.from(enc);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => c.decrypt(tampered));
  assert.throws(() => createDocumentCipher({ keyId: 'k1', keyBase64: randomBytes(32).toString('base64') }).decrypt(enc), 'wrong key');
  const rotated = createDocumentCipher({ keyId: 'k2', keyBase64: randomBytes(32).toString('base64'), previousKeys: { k1: key } });
  assert.ok(rotated.decrypt(enc).equals(pdf), 'old objects readable after rotation');
  assert.throws(() => createDocumentCipher({ keyId: 'k1', keyBase64: 'c2hvcnQ=' }), /32 bytes/);
  assert.equal(c.sha256(Buffer.from('a')), 'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb');
});

test('private storage: only server keys, no traversal, never overwrites, temp files never listed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khodny-unit-storage-'));
  try {
    const s = createLocalPrivateStorage({ rootDir: dir });
    const key = s.newKey();
    assert.match(key, STORAGE_KEY);
    for (const bad of ['../../etc/passwd', '..', 'A'.repeat(64), `${key}/../x`, `${key}.tmp`, '', null]) {
      await assert.rejects(s.put(bad, Buffer.from('x')), /invalid storage key/, String(bad));
      await assert.rejects(s.get(bad), /invalid storage key/);
    }
    await s.put(key, Buffer.from('first'));
    await assert.rejects(s.put(key, Buffer.from('second')), (e) => e.code === 'EEXIST', 'existing objects are never replaced');
    assert.equal((await s.get(key)).toString(), 'first');
    assert.equal((await readFile(join(dir, key.slice(0, 2), key.slice(2, 4), key))).toString(), 'first', 'sharded layout');
    assert.deepEqual((await s.list()).map((o) => o.key), [key]);
    assert.equal(await s.delete(key), true);
    assert.equal(await s.delete(key), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('plate normalisation: separators, Arabic-Indic digits and case unify; junk refused', () => {
  assert.equal(normalizePlate('أ ب ج ١٢٣'), 'أبج123');
  assert.equal(normalizePlate('أبج-123'), 'أبج123');
  assert.equal(normalizePlate('abc 123'), 'ABC123');
  assert.equal(normalizePlate('!'), null);
  assert.equal(normalizePlate('1'), null);
  assert.equal(normalizePlate('x'.repeat(30)), null);
});

test('env: document key must be 32 bytes; production requires it; allowed types limited to supported formats', () => {
  assert.throws(() => parseEnv({ DOCUMENT_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') }), /32 bytes/);
  assert.throws(() => parseEnv({ DOCUMENT_ALLOWED_MIME_TYPES: 'image/jpeg,image/svg+xml' }), /only image\/jpeg/);
  const prod = { NODE_ENV: 'production', DATABASE_URL: 'mysql://u:p@h/d', VALKEY_URL: 'redis://h', AUTH_JWT_SECRET: 'j'.repeat(40), AUTH_HMAC_SECRET: 'h'.repeat(40) };
  assert.throws(() => parseEnv(prod), /DOCUMENT_ENCRYPTION_KEY/);
  assert.equal(parseEnv({ ...prod, DOCUMENT_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64') }).DOCUMENT_MAX_BYTES, 5_242_880);
});

// ------------------------------------------- requirement evaluator (fakes) --------------------------------------
const type = (id, code, slots) => ({ id, code, slots });
const NID = type('t-nid', 'NATIONAL_ID', ['FRONT', 'BACK']);
const PASS = type('t-pass', 'PASSPORT', ['DATA_PAGE']);
const req = (documentType, groupCode, extra = {}) => ({ documentTypeId: documentType.id, documentType, groupCode, isRequired: true, requiresExpiry: false, requiredSlots: null, serviceId: null, transportMethodId: null, vehicleTypeId: null, ...extra });
function evaluator({ policy, docs = [], sel = { services: [], transportMethods: [] } }) {
  return createRequirementsEvaluator({
    repo: { activePolicy: async () => policy },
    documents: { currentForSubject: async () => docs },
    captainSelections: async () => sel,
    vehicles: { findById: async (_db, id) => ({ id, vehicleTypeId: 'vt-sedan' }) },
  });
}
const doc = (t, slot, version) => ({ documentTypeId: t.id, slot, version: { id: `${t.code}-${slot}`, reviewStatus: 'PENDING', expiresOn: null, ...version } });

test('requirements: no policy => not configured (fail closed), never complete', async () => {
  const r = await evaluator({ policy: null })({}, { captainId: 'c', subject: 'CAPTAIN' });
  assert.deepEqual([r.policyConfigured, r.complete], [false, false]);
});

test('requirements: alternatives within a group, all slots needed, optional groups never block', async () => {
  const policy = { id: 'p', version: 1, requirements: [req(NID, 'IDENTITY'), req(PASS, 'IDENTITY'), req(type('t-x', 'EXTRA', ['ONE']), 'EXTRA', { isRequired: false })] };
  let r = await evaluator({ policy, docs: [doc(NID, 'FRONT')] })({}, { captainId: 'c', subject: 'CAPTAIN' });
  assert.equal(r.complete, false);
  assert.deepEqual(r.issues.map((i) => [i.code, i.detail.slot]), [['DOCUMENT_MISSING', 'BACK']], 'best alternative reported');
  r = await evaluator({ policy, docs: [doc(PASS, 'DATA_PAGE')] })({}, { captainId: 'c', subject: 'CAPTAIN' });
  assert.equal(r.complete, true, 'passport alone satisfies the identity group; optional EXTRA missing is fine');
});

test('requirements: modes (submit / approve / eligibility), corrections and expiry', async () => {
  const policy = { id: 'p', version: 1, requirements: [req(PASS, 'IDENTITY', { requiresExpiry: true })] };
  const ev = (version, mode, approvedVersionIds) => evaluator({ policy, docs: [doc(PASS, 'DATA_PAGE', version)] })({}, { captainId: 'c', subject: 'CAPTAIN', mode, approvedVersionIds });
  const future = new Date(Date.now() + 86400_000 * 30);
  assert.deepEqual((await ev({ expiresOn: null }, 'submit')).issues.map((i) => i.code), ['DOCUMENT_EXPIRY_MISSING']);
  assert.deepEqual((await ev({ expiresOn: future, reviewStatus: 'NEEDS_CORRECTION' }, 'submit')).issues.map((i) => i.code), ['DOCUMENT_NEEDS_CORRECTION']);
  assert.equal((await ev({ expiresOn: future }, 'submit')).complete, true);
  assert.deepEqual((await ev({ expiresOn: future }, 'approve', new Set())).issues.map((i) => i.code), ['DOCUMENT_NOT_ACCEPTED']);
  assert.equal((await ev({ expiresOn: future }, 'approve', new Set(['PASSPORT-DATA_PAGE']))).complete, true, 'approval needs the exact version accepted');
  assert.deepEqual((await ev({ expiresOn: future, reviewStatus: 'PENDING' }, 'eligibility')).issues.map((i) => i.code), ['DOCUMENT_NOT_ACCEPTED']);
  assert.deepEqual((await ev({ expiresOn: new Date('2000-01-01'), reviewStatus: 'ACCEPTED' }, 'eligibility')).issues.map((i) => i.code), ['DOCUMENT_EXPIRED']);
});

test('requirements: scope by service, transport method and vehicle type', async () => {
  const LIC = type('t-lic', 'DRIVING_LICENSE', ['FRONT']);
  const policy = { id: 'p', version: 1, requirements: [req(LIC, 'RIDES', { serviceId: 's-ride' }), req(type('t-v', 'VEH', ['FRONT']), 'VEH', { vehicleTypeId: 'vt-truck' })] };
  const none = await evaluator({ policy, sel: { services: [{ id: 's-ship' }], transportMethods: [] } })({}, { captainId: 'c', subject: 'CAPTAIN' });
  assert.equal(none.complete, true, 'ride-only requirement does not apply to a shipping captain');
  const rides = await evaluator({ policy, sel: { services: [{ id: 's-ride' }], transportMethods: [] } })({}, { captainId: 'c', subject: 'CAPTAIN' });
  assert.deepEqual(rides.issues.map((i) => i.detail.documentType), ['DRIVING_LICENSE']);
  const veh = await evaluator({ policy: { ...policy, requirements: [policy.requirements[1]] } })({}, { captainId: 'c', subject: 'VEHICLE', vehicleId: 'v1' });
  assert.equal(veh.complete, true, 'truck-only requirement does not apply to a sedan');
});

test('RBAC: new document/configuration permissions are narrow; OpenAPI documents every Phase 03b path', () => {
  assert.ok(ALL_PERMISSION_CODES.includes('verification.documents.view') && ALL_PERMISSION_CODES.includes('verification.configure'));
  const holders = (p) => ROLES.filter((r) => r.permissions.includes(p)).map((r) => r.code).sort();
  assert.deepEqual(holders('verification.documents.view'), ['SUPER_ADMIN', 'VERIFICATION_SPECIALIST']);
  assert.deepEqual(holders('verification.configure'), ['SUPER_ADMIN']);
  assert.deepEqual(holders('verification.review'), ['SUPER_ADMIN', 'VERIFICATION_SPECIALIST']);
  const doc = buildOpenApiDocument({ modules: [captainsSwagger] });
  for (const p of ['/captain/onboarding', '/captain/vehicles/{id}', '/captain/documents', '/captain/verification/submit', '/admin/verification/requests/{id}/approve', '/admin/verification/document-versions/{versionId}/content', '/admin/verification/policies/{id}/activate', '/admin/compatibility/{transportMethodCode}/{serviceCode}', '/captain/eligibility']) assert.ok(doc.paths[p], p);
  for (const ops of Object.values(captainsSwagger.paths)) for (const o of Object.values(ops)) assert.deepEqual(o.security, [{ bearerAuth: [] }]);
});
