// MOCKED / pure-logic tests for Phase 03 (no MySQL, no Valkey). Real equivalents: tests/real/identity*, rbac*.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT } from 'jose';
import { parseEnv } from '../../src/config/env.js';
import { createHasher, createPasswordHasher, createPhoneNormalizer, randomDigits, safeEqualHex, maskPhone } from '../../src/modules/auth/auth.crypto.js';
import { createTokenService, AUDIENCE } from '../../src/modules/auth/auth.tokens.js';
import { toAsciiDigits, otpVerifyBody, adminLoginBody, mobileDevice } from '../../src/modules/auth/auth.validation.js';
import { assertAuthConfig } from '../../src/modules/auth/index.js';
import { redactMetadata, auditContext } from '../../src/modules/audit/audit.service.js';
import { PERMISSIONS, ROLES, ALL_PERMISSION_CODES, SUPER_ADMIN } from '../../src/modules/access-control/access-control.catalog.js';
import { RESOURCES } from '../../src/modules/master-data/master-data.resources.js';
import { createSmsSender } from '../../src/infrastructure/sms/sms.js';
import { requireApp } from '../../src/middlewares/auth.middleware.js';
import { createIdempotencyService } from '../../src/infrastructure/idempotency/idempotency.service.js';
import { buildOpenApiDocument } from '../../src/config/swagger.js';
import { authSwagger } from '../../src/modules/auth/auth.swagger.js';
import { usersSwagger } from '../../src/modules/users/users.swagger.js';
import { accessControlSwagger } from '../../src/modules/access-control/access-control.swagger.js';
import { masterDataSwagger } from '../../src/modules/master-data/master-data.swagger.js';
import { auditSwagger } from '../../src/modules/audit/audit.swagger.js';
import { fullNameSchema, emailSchema } from '../../src/modules/users/index.js';

const AUTH = { AUTH_JWT_SECRET: 'J'.repeat(48), AUTH_HMAC_SECRET: 'H'.repeat(48) };
const env = (o = {}) => parseEnv({ NODE_ENV: 'test', ...AUTH, ...o });
const silent = { warn() {}, info() {}, error() {}, debug() {} };

test('phone normalisation: national/international/Arabic-Indic digits -> one E.164; invalid, landline and foreign refused', () => {
  const n = createPhoneNormalizer(env());
  assert.equal(n('01012345678'), '+201012345678');
  assert.equal(n('+20 101 234 5678'), '+201012345678');
  assert.equal(n('٠١٠١٢٣٤٥٦٧٨'), '+201012345678');
  for (const bad of ['', '123', '0223456789', '+966501234567', 'phone', '0'.repeat(40), null, 12345]) assert.equal(n(bad), null, String(bad));
  assert.equal(createPhoneNormalizer(env({ PHONE_ALLOWED_REGIONS: 'EG,SA' }))('+966501234567'), '+966501234567');
});

test('OTP/code helpers: random digits, timing-safe compare, Arabic digits accepted in codes, masking', () => {
  const c = randomDigits(6);
  assert.match(c, /^\d{6}$/);
  assert.equal(new Set(Array.from({ length: 200 }, () => randomDigits(6))).size > 190, true);
  assert.equal(safeEqualHex('ab', 'ab'), true);
  assert.equal(safeEqualHex('ab', 'ac'), false);
  assert.equal(safeEqualHex('ab', 'abcd'), false);
  assert.equal(toAsciiDigits('١٢٣٤٥٦'), '123456');
  assert.equal(toAsciiDigits('۱۲۳'), '123');
  assert.equal(otpVerifyBody.safeParse({ challengeId: crypto.randomUUID(), code: '١٢٣٤٥٦', app: 'customer', device: { deviceKey: 'abcdefgh', platform: 'IOS' } }).data.code, '123456');
  assert.equal(otpVerifyBody.safeParse({ challengeId: crypto.randomUUID(), code: '12a456', app: 'customer', device: { deviceKey: 'abcdefgh', platform: 'IOS' } }).success, false);
  assert.equal(otpVerifyBody.safeParse({ challengeId: crypto.randomUUID(), code: '123456', app: 'admin', device: { deviceKey: 'abcdefgh', platform: 'IOS' } }).success, false, 'admins cannot use OTP');
  assert.equal(mobileDevice.safeParse({ deviceKey: 'short', platform: 'IOS' }).success, false);
  assert.equal(maskPhone('+201012345678'), '+2010*****678');
});

test('keyed hashing is purpose-separated and secret-dependent', () => {
  const h1 = createHasher('a'.repeat(32));
  const h2 = createHasher('b'.repeat(32));
  assert.notEqual(h1.hmac('otp', 'x'), h1.hmac('refresh', 'x'));
  assert.notEqual(h1.hmac('otp', 'x'), h2.hmac('otp', 'x'));
  assert.match(h1.hmac('otp', 'x'), /^[0-9a-f]{64}$/);
  assert.throws(() => createHasher(''), /required/);
});

test('Argon2id: PHC format with configured parameters, verify, rehash detection, dummy verify', async () => {
  const e = env({ ARGON2_MEMORY_KIB: '19456', ARGON2_TIME_COST: '2' });
  const p = createPasswordHasher(e);
  const hash = await p.hash('Correct-Horse-Battery');
  assert.match(hash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.equal(await p.verify(hash, 'Correct-Horse-Battery'), true);
  assert.equal(await p.verify(hash, 'wrong'), false);
  assert.equal(await p.verify('not-a-hash', 'x'), false);
  assert.equal(p.needsRehash(hash), false);
  assert.equal(createPasswordHasher(env({ ARGON2_MEMORY_KIB: '32768', ARGON2_TIME_COST: '2' })).needsRehash(hash), true);
  assert.equal(await p.verifyDummy('anything'), false);
  assert.throws(() => parseEnv({ ARGON2_MEMORY_KIB: '1024' }), /ARGON2_MEMORY_KIB/, 'below OWASP minimum refused');
});

test('JWTs: access round-trip; audience separation; tampering, wrong secret, expiry and alg confusion refused', async () => {
  const tokens = createTokenService(env());
  const { token, expiresAt } = await tokens.signAccess({ userId: 'u1', sessionId: 's1', app: 'customer' });
  assert.ok(expiresAt > new Date());
  assert.deepEqual(await tokens.verifyAccess(token), { userId: 'u1', sessionId: 's1', app: 'customer' });
  const reg = await tokens.signRegistration({ challengeId: 'c1', phone: '+201012345678', app: 'captain' });
  await assert.rejects(tokens.verifyAccess(reg.token), (e) => e.statusCode === 401, 'registration token is not an access token');
  await assert.rejects(tokens.verifyRegistration(token), (e) => e.code === 'REGISTRATION_TOKEN_INVALID');
  const other = createTokenService(env({ AUTH_JWT_SECRET: 'Z'.repeat(48) }));
  await assert.rejects(other.verifyAccess(token), (e) => e.statusCode === 401);
  const [h, p, s] = token.split('.');
  const forged = `${h}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), app: 'admin' })).toString('base64url')}.${s}`;
  await assert.rejects(tokens.verifyAccess(forged), (e) => e.statusCode === 401);
  const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${p}.`;
  await assert.rejects(tokens.verifyAccess(none), (e) => e.statusCode === 401);
  const now = Math.floor(Date.now() / 1000);
  const expired = await new SignJWT({ sid: 's1', app: 'customer' }).setProtectedHeader({ alg: 'HS256' }).setIssuer('khodny-maak').setAudience(AUDIENCE.access).setSubject('u1').setIssuedAt(now - 3600).setExpirationTime(now - 60).sign(new TextEncoder().encode(AUTH.AUTH_JWT_SECRET));
  await assert.rejects(tokens.verifyAccess(expired), (e) => e.code === 'TOKEN_EXPIRED');
  await assert.rejects(tokens.verifyAccess('x'.repeat(5000)), (e) => e.statusCode === 401);
});

test('env: auth secrets and dev/test adapters can never leak into production', () => {
  assert.throws(() => parseEnv({ AUTH_JWT_SECRET: 'short' }), /at least 32/);
  assert.throws(() => parseEnv({ AUTH_JWT_SECRET: 'CHANGE_ME_'.repeat(4) }), /placeholder/);
  assert.throws(() => parseEnv({ ...AUTH, AUTH_HMAC_SECRET: AUTH.AUTH_JWT_SECRET }), /must differ/);
  assert.throws(() => parseEnv({ NODE_ENV: 'production', DATABASE_URL: 'mysql://u:p@h/d', VALKEY_URL: 'redis://h' }), /AUTH_JWT_SECRET and AUTH_HMAC_SECRET are required/);
  const prod = { NODE_ENV: 'production', DATABASE_URL: 'mysql://u:p@h/d', VALKEY_URL: 'redis://h', ...AUTH, DOCUMENT_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64') };
  assert.throws(() => parseEnv({ ...prod, SMS_PROVIDER: 'console' }), /development/);
  assert.throws(() => parseEnv({ ...prod, SMS_PROVIDER: 'memory' }), /NODE_ENV=test/);
  assert.throws(() => parseEnv({ NODE_ENV: 'development', SMS_PROVIDER: 'memory' }), /NODE_ENV=test/);
  assert.equal(parseEnv(prod).SMS_PROVIDER, 'disabled');
  assert.throws(() => parseEnv({ PHONE_DEFAULT_REGION: 'SA' }), /PHONE_ALLOWED_REGIONS/);
  assert.throws(() => assertAuthConfig(parseEnv({})), /AUTH_JWT_SECRET, AUTH_HMAC_SECRET/);
});

test('SMS port: disabled refuses (503), console/memory adapters re-check their environment at runtime', async () => {
  await assert.rejects(createSmsSender(env(), silent).sendOtp({ to: '+201012345678', code: '123456' }), (e) => e.code === 'OTP_DELIVERY_UNAVAILABLE');
  assert.throws(() => createSmsSender({ SMS_PROVIDER: 'console', NODE_ENV: 'production' }, silent), /only allowed in development/);
  assert.throws(() => createSmsSender({ SMS_PROVIDER: 'memory', NODE_ENV: 'production' }, silent), /only allowed in tests/);
  const mem = createSmsSender(env({ SMS_PROVIDER: 'memory' }), silent);
  await mem.sendOtp({ to: '+201012345678', code: '654321' });
  assert.equal(mem.lastCodeFor('+201012345678'), '654321');
});

test('audit redaction: credential keys, JWT-like and long opaque strings removed; context never trusts input', () => {
  const out = redactMetadata({
    password: 'p', newPassword: 'n', otp: '123456', code: '123456', refreshToken: 'r', accessToken: 'a', authorization: 'Bearer x',
    nested: { qrToken: 'q', ok: 'kept', jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlLXZhbHVl', opaque: 'A'.repeat(43) },
    list: [{ secret: 's' }], phone: '+2010*****678', long: 'x'.repeat(600),
  });
  for (const k of ['password', 'newPassword', 'otp', 'code', 'refreshToken', 'accessToken', 'authorization']) assert.equal(out[k], '[REDACTED]', k);
  assert.equal(out.nested.qrToken, '[REDACTED]');
  assert.equal(out.nested.ok, 'kept');
  assert.equal(out.nested.jwt, '[REDACTED]');
  assert.equal(out.nested.opaque, '[REDACTED]');
  assert.equal(out.list[0].secret, '[REDACTED]');
  assert.equal(out.phone, '+2010*****678');
  assert.ok(out.long.length < 520);
  assert.deepEqual(auditContext({ id: 'r1', ip: '1.2.3.4', body: { actorId: 'spoof' } }), { actorType: 'ANONYMOUS', actorId: null, correlationId: 'r1', ip: '1.2.3.4' });
  assert.equal(auditContext({ auth: { userId: 'u', app: 'admin' } }).actorType, 'ADMIN');
});

test('RBAC catalogue: deterministic, known permissions only, no customer packages, super admin has everything', () => {
  assert.equal(new Set(ALL_PERMISSION_CODES).size, PERMISSIONS.length);
  assert.ok(!ALL_PERMISSION_CODES.some((p) => p.startsWith('packages.')));
  const sa = ROLES.find((r) => r.code === SUPER_ADMIN);
  assert.deepEqual([...sa.permissions].sort(), [...ALL_PERMISSION_CODES].sort());
  for (const r of ROLES) for (const p of r.permissions) assert.ok(ALL_PERMISSION_CODES.includes(p), `${r.code}:${p}`);
  assert.ok(!ROLES.find((r) => r.code === 'REPORTS_VIEWER').permissions.some((p) => p.endsWith('.manage')));
  assert.ok(Object.isFrozen(ROLES) && Object.isFrozen(ROLES[0].permissions));
});

test('requireApp: deny by default', async () => {
  const run = (req) => new Promise((resolve) => requireApp('admin')(req, {}, resolve));
  assert.equal((await run({})).statusCode, 401);
  assert.equal((await run({ auth: { app: 'customer' } })).code, 'WRONG_APP');
  assert.equal(await run({ auth: { app: 'admin' } }), undefined);
});

test('master-data schemas: stable codes, strict bodies, services cannot be created, immutables not updatable', () => {
  assert.equal(RESOURCES.services.create, null);
  assert.equal(RESOURCES['vehicle-types'].create.safeParse({ code: 'sedan', nameAr: 'x' }).success, false);
  assert.equal(RESOURCES['vehicle-types'].create.safeParse({ code: 'SEDAN', nameAr: 'سيدان' }).success, true);
  assert.equal(RESOURCES['vehicle-types'].create.safeParse({ code: 'SEDAN', nameAr: 'x', restricted: true }).success, false, 'unknown fields refused');
  assert.equal(RESOURCES.governorates.update.safeParse({ code: 'NEW' }).success, false, 'code immutable');
  assert.equal(RESOURCES['transport-methods'].update.safeParse({ requiresVehicle: false }).success, false);
  assert.equal(RESOURCES.services.update.safeParse({ isActive: false }).success, false);
  assert.equal(RESOURCES['shipment-categories'].create.safeParse({ code: 'LIQUIDS', nameAr: '<b>' }).success, false);
  assert.ok(!('restricted' in RESOURCES['shipment-categories'].create.shape), 'no DEC-13 flag');
});

test('user input schemas: names and emails normalised and bounded', () => {
  assert.equal(fullNameSchema.safeParse('  أحمد علي  ').data, 'أحمد علي');
  for (const bad of ['a', 'x'.repeat(161), 'bad\u0000name', '<script>', 'zero\u200bwidth']) assert.equal(fullNameSchema.safeParse(bad).success, false, JSON.stringify(bad));
  assert.equal(emailSchema.safeParse(' Admin@Example.COM ').data, 'admin@example.com');
  assert.equal(emailSchema.safeParse('not-an-email').success, false);
  assert.equal(adminLoginBody.safeParse({ email: 'a@b.co', password: 'x'.repeat(2000) }).success, false);
});

test('idempotency identifier regressions (Step 3): Unicode, spaces, length bounds, actor and operation formats', async () => {
  const svc = createIdempotencyService({ prisma: {}, env: env(), logger: silent });
  const base = { actorId: 'actor-1', operation: 'masterdata.create', fingerprint: 'f', run() {} };
  for (const key of ['ключ-ключ-ключ-ключ', 'valid-looking-key-with space', 'trailing-space-key-abc ', 'ａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐ', 'a'.repeat(15), 'a'.repeat(161), 'é'.repeat(20)]) {
    await assert.rejects(svc.execute({ ...base, key }), (e) => e.statusCode === 400, JSON.stringify(key));
  }
  await assert.rejects(svc.execute({ ...base, key: 'k'.repeat(20), actorId: 'actör' }), /server-issued id/);
  await assert.rejects(svc.execute({ ...base, key: 'k'.repeat(20), actorId: 'a'.repeat(65) }), /server-issued id/);
  await assert.rejects(svc.execute({ ...base, key: 'k'.repeat(20), operation: 'MasterData.Create' }), /lower-case/);
  await assert.rejects(svc.execute({ ...base, key: 'k'.repeat(20), operation: 'op with space' }), /lower-case/);
});

test('OpenAPI: every Phase 03 path documented; protected operations declare bearer auth; public ones declare none', () => {
  const doc = buildOpenApiDocument({ modules: [authSwagger, usersSwagger, accessControlSwagger, masterDataSwagger, auditSwagger] });
  assert.ok(doc.components.securitySchemes.bearerAuth);
  for (const p of ['/auth/otp/request', '/auth/otp/verify', '/auth/register/customer', '/auth/register/captain', '/auth/admin/login', '/auth/refresh', '/auth/logout', '/me', '/me/sessions', '/me/devices/{id}', '/admin/users', '/admin/users/{id}/status', '/admin/roles', '/admin/users/{userId}/roles/{roleCode}', '/master-data/{resource}', '/admin/master-data/{resource}/{id}', '/admin/audit-logs']) {
    assert.ok(doc.paths[p], p);
  }
  for (const [path, ops] of Object.entries(doc.paths)) {
    for (const [method, o] of Object.entries(ops)) {
      if (path.startsWith('/admin') || path.startsWith('/me') || path.endsWith('/logout') || path.endsWith('/logout-all')) assert.deepEqual(o.security, [{ bearerAuth: [] }], `${method} ${path}`);
      if (path.startsWith('/admin') && method !== 'get') assert.ok(o.parameters.some((x) => x.name === 'Idempotency-Key'), `${method} ${path} idempotent`);
    }
  }
  assert.deepEqual(doc.paths['/auth/otp/request'].post.security, []);
});
