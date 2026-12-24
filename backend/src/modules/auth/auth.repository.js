/**
 * The ONLY module code that touches otp_challenges, user_devices, user_sessions and refresh_tokens.
 * Row locks use raw `SELECT ... FOR UPDATE` (InnoDB current reads) where races matter.
 */
const toChallenge = (r) =>
  r && {
    id: r.id,
    phoneE164: r.phone_e164,
    appType: r.app_type,
    codeHash: r.code_hash,
    status: r.status,
    attemptCount: Number(r.attempt_count),
    maxAttempts: Number(r.max_attempts),
    expiresAt: new Date(r.expires_at),
    verifiedAt: r.verified_at ? new Date(r.verified_at) : null,
    consumedAt: r.consumed_at ? new Date(r.consumed_at) : null,
  };

export function createAuthRepository() {
  return {
    // ------------------------------------------- OTP challenges -------------------------------------------
    supersedePending: (db, phoneE164) =>
      db.otpChallenge.updateMany({ where: { phoneE164, purpose: 'LOGIN', status: 'PENDING' }, data: { status: 'SUPERSEDED' } }),
    createChallenge: (db, data) => db.otpChallenge.create({ data, select: { id: true, expiresAt: true } }),
    markDeliveryFailed: (db, id) => db.otpChallenge.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'DELIVERY_FAILED' } }),
    async lockChallenge(db, id) {
      const rows = await db.$queryRaw`
        SELECT id, phone_e164, app_type, code_hash, status, attempt_count, max_attempts, expires_at, verified_at, consumed_at
          FROM otp_challenges WHERE id = ${id} FOR UPDATE`;
      return toChallenge(rows[0]);
    },
    recordFailedAttempt: (db, id, { lock }) =>
      db.otpChallenge.update({ where: { id }, data: { attemptCount: { increment: 1 }, ...(lock ? { status: 'LOCKED' } : {}) } }),
    markVerified: (db, id) => db.otpChallenge.update({ where: { id }, data: { status: 'VERIFIED', verifiedAt: new Date(), attemptCount: { increment: 1 } } }),
    /** Single-use: succeeds once per verified challenge. */
    async consume(db, id) {
      const { count } = await db.otpChallenge.updateMany({ where: { id, status: 'VERIFIED', consumedAt: null }, data: { consumedAt: new Date() } });
      return count === 1;
    },

    // ------------------------------------------------ devices ---------------------------------------------
    upsertDevice: (db, { userId, appType, platform, deviceKey, label }) =>
      db.userDevice.upsert({
        where: { userId_appType_deviceKey: { userId, appType, deviceKey } },
        create: { userId, appType, platform, deviceKey, label: label ?? null },
        update: { platform, lastSeenAt: new Date(), revokedAt: null, ...(label ? { label } : {}) },
        select: { id: true },
      }),
    listDevices: (db, userId) =>
      db.userDevice.findMany({ where: { userId, revokedAt: null }, orderBy: { lastSeenAt: 'desc' }, select: { id: true, appType: true, platform: true, label: true, lastSeenAt: true, createdAt: true } }),
    findDevice: (db, id) => db.userDevice.findUnique({ where: { id }, select: { id: true, userId: true, revokedAt: true } }),
    revokeDevice: (db, id) => db.userDevice.update({ where: { id }, data: { revokedAt: new Date() } }),

    // ------------------------------------------------ sessions --------------------------------------------
    createSession: (db, data) => db.userSession.create({ data, select: { id: true, expiresAt: true } }),
    findSession: (db, id) =>
      db.userSession.findUnique({ where: { id }, select: { id: true, userId: true, deviceId: true, appType: true, expiresAt: true, revokedAt: true } }),
    listActiveSessions: (db, userId) =>
      db.userSession.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { lastUsedAt: 'desc' },
        select: { id: true, appType: true, deviceId: true, createdAt: true, lastUsedAt: true, expiresAt: true, userAgent: true },
      }),
    touchSession: (db, id) => db.userSession.update({ where: { id }, data: { lastUsedAt: new Date() } }),
    /** Revoke sessions matching `where` (only active ones) and their refresh tokens. Returns the count. */
    async revokeSessions(db, where, reason) {
      const active = await db.userSession.findMany({ where: { ...where, revokedAt: null }, select: { id: true } });
      if (!active.length) return 0;
      const ids = active.map((s) => s.id);
      await db.userSession.updateMany({ where: { id: { in: ids }, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: reason } });
      await db.refreshToken.updateMany({ where: { sessionId: { in: ids }, status: 'ACTIVE' }, data: { status: 'REVOKED' } });
      return ids.length;
    },

    // --------------------------------------------- refresh tokens ------------------------------------------
    insertRefreshToken: (db, data) => db.refreshToken.create({ data, select: { id: true } }),
    async lockRefreshToken(db, tokenHash) {
      const rows = await db.$queryRaw`
        SELECT id, session_id, status, expires_at, rotated_at FROM refresh_tokens WHERE token_hash = ${tokenHash} FOR UPDATE`;
      const r = rows[0];
      return r && { id: r.id, sessionId: r.session_id, status: r.status, expiresAt: new Date(r.expires_at), rotatedAt: r.rotated_at ? new Date(r.rotated_at) : null };
    },
    markRotated: (db, id, replacedById) => db.refreshToken.update({ where: { id }, data: { status: 'ROTATED', rotatedAt: new Date(), replacedById } }),
  };
}
