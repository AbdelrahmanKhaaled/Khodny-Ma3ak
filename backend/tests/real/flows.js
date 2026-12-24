// Reusable HTTP flows for the real identity tests (synthetic data only).
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { randomPhone, toE164 } from './helpers.js';
import { seedReferenceData } from '../../prisma/seed-data.js';

export const V1 = '/api/v1';
export const device = (platform = 'ANDROID') => ({ deviceKey: `dev-${randomUUID()}`, platform });
export const bearer = (token) => ({ Authorization: `Bearer ${token}` });
export const idemKey = () => `idem-${randomUUID()}`;

export async function requestCode(t, { phone, app = 'customer', e164 = toE164(phone) }) {
  const res = await request(t.app).post(`${V1}/auth/otp/request`).send({ phone, app });
  return { res, code: t.sms.lastCodeFor(e164), challengeId: res.body.data?.challengeId };
}

export async function verify(t, { challengeId, code, app = 'customer', dev = device() }) {
  return request(t.app).post(`${V1}/auth/otp/verify`).send({ challengeId, code, app, device: dev });
}

/** OTP -> verify -> register. Returns the token bundle and the phone used. */
export async function signUp(t, { app = 'customer', phone = randomPhone(), fullName = 'Test User', email, dev = device() } = {}) {
  const { code, challengeId } = await requestCode(t, { phone, app });
  const v = await verify(t, { challengeId, code, app, dev });
  if (v.body.data?.status !== 'REGISTRATION_REQUIRED') throw new Error(`expected registration, got ${v.status} ${JSON.stringify(v.body)}`);
  const r = await request(t.app).post(`${V1}/auth/register/${app}`).send({ registrationToken: v.body.data.registrationToken, fullName, ...(email ? { email } : {}), device: dev });
  if (r.status !== 201) throw new Error(`register failed ${r.status} ${JSON.stringify(r.body)}`);
  return { ...r.body.data, phone, dev };
}

/** Sign an existing mobile user in again (cooldown key cleared: tests manipulate only their own namespace). */
export async function signIn(t, { app = 'customer', phone, dev = device() }) {
  await clearOtpLimits(t);
  const { code, challengeId } = await requestCode(t, { phone, app });
  return verify(t, { challengeId, code, app, dev });
}

export async function clearOtpLimits(t) {
  const c = await t.valkey.ready('cache');
  let cursor = '0';
  do {
    const [next, keys] = await c.scan(cursor, 'MATCH', `${t.env.VALKEY_KEY_PREFIX}:otp:*`, 'COUNT', 200);
    cursor = next;
    if (keys.length) await c.del(...keys);
  } while (cursor !== '0');
}

export const seed = (t) => seedReferenceData(t.prisma);

/** Test fixture: create an admin directly (the HTTP API has no admin-creation endpoint by design). */
export async function createAdmin(t, { roles = [], email = `admin-${randomUUID().slice(0, 8)}@example.test`, password = `Pw-${randomUUID()}`, displayName = 'Test Admin' } = {}) {
  const { createPasswordHasher } = await import('../../src/modules/auth/index.js');
  const hash = await createPasswordHasher(t.env).hash(password);
  const userId = await t.prisma.$transaction(async (tx) => {
    const id = await t.s.users.createAdminAccount(tx, { email, displayName, passwordHash: hash });
    for (const code of roles) {
      const role = await tx.role.findUnique({ where: { code } });
      if (!role) throw new Error(`role ${code} missing (seed first)`);
      await tx.userRole.create({ data: { userId: id, roleId: role.id } });
    }
    return id;
  });
  return { userId, email, password };
}

export async function adminLogin(t, { email, password }) {
  return request(t.app).post(`${V1}/auth/admin/login`).send({ email, password });
}

export async function adminToken(t, opts) {
  const a = await createAdmin(t, opts);
  const res = await adminLogin(t, a);
  if (res.status !== 200) throw new Error(`admin login failed ${res.status} ${JSON.stringify(res.body)}`);
  return { ...a, token: res.body.data.accessToken, refreshToken: res.body.data.refreshToken };
}

/** Create a custom role directly (fixture) to test escalation rules with non-catalogue permission sets. */
export async function createRole(t, code, permissionCodes) {
  const perms = await t.prisma.permission.findMany({ where: { code: { in: permissionCodes } } });
  const role = await t.prisma.role.create({ data: { code, name: code, isSystem: false } });
  if (perms.length) await t.prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) });
  return role;
}
