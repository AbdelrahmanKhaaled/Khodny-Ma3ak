import { toSkipTake } from '../../utils/pagination.js';

const PROFILE_SELECT = {
  id: true,
  phoneE164: true,
  status: true,
  statusChangedAt: true,
  createdAt: true,
  customerProfile: { select: { fullName: true, email: true, createdAt: true, updatedAt: true } },
  captainProfile: { select: { fullName: true, verificationStatus: true, createdAt: true, updatedAt: true } },
  adminProfile: { select: { displayName: true, email: true, lastLoginAt: true, createdAt: true } },
};

/** The ONLY module that touches users, customer_profiles, captain_profiles, admin_profiles. */
export function createUsersRepository() {
  return {
    PROFILE_SELECT,
    findById: (db, id) => db.user.findUnique({ where: { id }, select: PROFILE_SELECT }),
    findByPhone: (db, phoneE164) => db.user.findUnique({ where: { phoneE164 }, select: PROFILE_SELECT }),
    // ---- captain profile (Phase 03b). Only this module touches captain_profiles. ----
    captainByUserId: (db, userId) =>
      db.captainProfile.findUnique({ where: { userId }, select: { id: true, userId: true, fullName: true, verificationStatus: true, user: { select: { status: true } } } }),
    captainById: (db, id) =>
      db.captainProfile.findUnique({ where: { id }, select: { id: true, userId: true, fullName: true, verificationStatus: true, createdAt: true, updatedAt: true, user: { select: { status: true, phoneE164: true, createdAt: true } } } }),
    /** Current read + row lock of a captain profile (serialises submissions/decisions per captain). */
    async lockCaptain(db, id) {
      const rows = await db.$queryRaw`SELECT id, user_id, verification_status FROM captain_profiles WHERE id = ${id} FOR UPDATE`;
      const r = rows[0];
      return r ? { id: r.id, userId: r.user_id, verificationStatus: r.verification_status } : null;
    },
    /** SHARE lock on the captain row and its user row (trip publication: blocks concurrent status/verification
     *  changes until commit; lock order users -> captain_profiles, same as every other writer). */
    async shareLockCaptainAndUser(db, captainId) {
      const rows = await db.$queryRaw`SELECT u.id FROM users u JOIN captain_profiles c ON c.user_id = u.id WHERE c.id = ${captainId} LOCK IN SHARE MODE`;
      return rows.length === 1;
    },
    setCaptainStatus: (db, id, verificationStatus) => db.captainProfile.update({ where: { id }, data: { verificationStatus } }),
    /** Lock the user row and return its CURRENT status (InnoDB current read). */
    async lockStatusById(db, id) {
      const rows = await db.$queryRaw`SELECT status FROM users WHERE id = ${id} FOR UPDATE`;
      return rows[0]?.status ?? null;
    },
    /** Lock the user row for the rest of the transaction (concurrent registrations / status changes). */
    async lockById(db, id) {
      const rows = await db.$queryRaw`SELECT id FROM users WHERE id = ${id} FOR UPDATE`;
      return rows.length === 1;
    },
    /** Locking read of an account and its mobile profiles (InnoDB current read, row/gap locks). */
    async lockAccountByPhone(db, phoneE164) {
      const rows = await db.$queryRaw`
        SELECT u.id, u.status, cp.id AS customer_profile_id, kp.id AS captain_profile_id
          FROM users u
          LEFT JOIN customer_profiles cp ON cp.user_id = u.id
          LEFT JOIN captain_profiles kp ON kp.user_id = u.id
         WHERE u.phone_e164 = ${phoneE164}
           FOR UPDATE`;
      const r = rows[0];
      return r ? { id: r.id, status: r.status, customerProfileId: r.customer_profile_id, captainProfileId: r.captain_profile_id } : null;
    },
    createUser: (db, data) => db.user.create({ data, select: { id: true } }),
    createCustomerProfile: (db, data) => db.customerProfile.create({ data }),
    createCaptainProfile: (db, data) => db.captainProfile.create({ data }),
    updateCustomerProfile: (db, userId, data) => db.customerProfile.update({ where: { userId }, data }),
    updateCaptainProfile: (db, userId, data) => db.captainProfile.update({ where: { userId }, data }),
    setStatus: (db, id, status) => db.user.update({ where: { id }, data: { status, statusChangedAt: new Date() } }),

    async list(db, { type, status, q }, page) {
      const profile = { customer: 'customerProfile', captain: 'captainProfile', admin: 'adminProfile' }[type];
      const nameField = type === 'admin' ? 'displayName' : 'fullName';
      const where = {
        [profile]: { isNot: null },
        ...(status ? { status } : {}),
        ...(q
          ? { OR: [{ phoneE164: { contains: q } }, { [profile]: { is: { [nameField]: { contains: q } } } }, ...(type !== 'captain' ? [{ [profile]: { is: { email: { contains: q.toLowerCase() } } } }] : [])] }
          : {}),
      };
      const [items, total] = await Promise.all([
        db.user.findMany({ where, select: PROFILE_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...toSkipTake(page) }),
        db.user.count({ where }),
      ]);
      return { items, total };
    },

    // ---- admin credentials (used by the auth module through the users public service) ----
    findAdminByEmail: (db, email) =>
      db.adminProfile.findUnique({ where: { email }, select: { id: true, userId: true, passwordHash: true, lockedUntil: true, user: { select: { status: true } } } }),
    findAdminByUserId: (db, userId) =>
      db.adminProfile.findUnique({ where: { userId }, select: { id: true, userId: true, email: true, passwordHash: true } }),
    /** Atomic failure counter; locks the account when the threshold is reached (lock time from the app clock). */
    async recordAdminFailure(db, profileId, { maxFailures, lockUntil }) {
      await db.$executeRaw`
        UPDATE admin_profiles
           SET locked_until = IF(failed_login_count + 1 >= ${maxFailures}, ${lockUntil}, locked_until),
               failed_login_count = IF(failed_login_count + 1 >= ${maxFailures}, 0, failed_login_count + 1),
               updated_at = UTC_TIMESTAMP(3)
         WHERE id = ${profileId}`;
      return db.adminProfile.findUnique({ where: { id: profileId }, select: { lockedUntil: true } });
    },
    recordAdminSuccess: (db, profileId, passwordHash) =>
      db.adminProfile.update({ where: { id: profileId }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date(), ...(passwordHash ? { passwordHash } : {}) } }),
    updateAdminPassword: (db, userId, passwordHash) =>
      db.adminProfile.update({ where: { userId }, data: { passwordHash, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null } }),
    createAdminProfile: (db, data) => db.adminProfile.create({ data, select: { id: true } }),
  };
}
