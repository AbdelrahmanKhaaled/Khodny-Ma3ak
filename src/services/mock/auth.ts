/**
 * DEMO authentication — runs entirely in the browser. It is NOT production security:
 * credentials are checked against a SHA-256 digest; the password itself is never stored or persisted.
 */
import { getDb } from '@/mocks/db';
import { DEMO_ADMIN_EMAIL } from '@/mocks/seed';
import type { AuthService, Session } from '@/services/contracts';
import { ServiceError } from '@/services/contracts';
import { lookups, respond } from './core';

const DEMO_PASSWORD_SHA256 = '11eecee636899469c8f0db8c75282b38a997496a4bf6a2babc77e4480b6f9bea';

async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const adminRow = (id: string) => {
  const L = lookups();
  const a = L.admins.get(id);
  if (!a) throw new ServiceError('المستخدم غير موجود', 'not_found');
  return { ...a, roleName: L.d.roles.find((r) => r.id === a.roleId)?.name ?? a.roleId };
};

export const authMock: AuthService = {
  async login(email, password, remember) {
    const digest = await sha256(password);
    await new Promise((r) => setTimeout(r, 650 + Math.random() * 400));
    if (email.trim().toLowerCase() !== DEMO_ADMIN_EMAIL || digest !== DEMO_PASSWORD_SHA256) {
      throw new ServiceError('invalid_credentials', 'validation');
    }
    const admin = getDb().admins.find((a) => a.email === DEMO_ADMIN_EMAIL)!;
    admin.lastLoginAt = new Date().toISOString();
    const now = Date.now();
    const session: Session = {
      token: crypto.randomUUID(), adminId: admin.id, issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + (remember ? 7 * 24 : 8) * 3600_000).toISOString(), remember, demo: true,
    };
    return { session, admin: adminRow(admin.id) };
  },
  me: (adminId) => respond(() => adminRow(adminId), [60, 140]),
  requestPasswordReset: () => respond(() => ({ simulated: true as const }), [600, 900]),
};
