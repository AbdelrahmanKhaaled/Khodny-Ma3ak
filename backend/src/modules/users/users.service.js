import { ApiError } from '../../utils/ApiError.js';
import { createUsersRepository } from './users.repository.js';
import { USER_EVENTS } from './users.events.js';

const isUnique = (err) => err?.code === 'P2002';
const MANAGE_PERMISSION = { customer: 'customers.manage', captain: 'captains.manage', admin: 'admins.manage' };
const VIEW_PERMISSION = { customer: 'customers.view', captain: 'captains.view', admin: 'admins.view' };

const profilesOf = (u) => [u.customerProfile && 'customer', u.captainProfile && 'captain', u.adminProfile && 'admin'].filter(Boolean);

/** Shape exposed to the account owner. */
function toMe(u) {
  return {
    id: u.id,
    phone: u.phoneE164,
    status: u.status,
    customerProfile: u.customerProfile ? { fullName: u.customerProfile.fullName, email: u.customerProfile.email } : null,
    captainProfile: u.captainProfile ? { fullName: u.captainProfile.fullName, verificationStatus: u.captainProfile.verificationStatus } : null,
    adminProfile: u.adminProfile ? { displayName: u.adminProfile.displayName, email: u.adminProfile.email } : null,
  };
}

/** Shape exposed to admins: only the profile sections the viewer is permitted to see. */
function toAdminView(u, perms) {
  const allowed = (p) => perms.has(VIEW_PERMISSION[p]);
  return {
    id: u.id,
    phone: u.customerProfile || u.captainProfile ? u.phoneE164 : null,
    status: u.status,
    statusChangedAt: u.statusChangedAt,
    createdAt: u.createdAt,
    profiles: profilesOf(u),
    customerProfile: u.customerProfile && allowed('customer') ? u.customerProfile : undefined,
    captainProfile: u.captainProfile && allowed('captain') ? u.captainProfile : undefined,
    adminProfile: u.adminProfile && allowed('admin') ? u.adminProfile : undefined,
  };
}

/**
 * Users module public service. One identity per phone (R-02) with optional customer and captain profiles;
 * admin accounts have an admin profile (email + Argon2id hash) and usually no phone.
 * `sessions.revokeAllForUser` and `accessControl.permissionsForUser` are injected by the composition root
 * (modules never import each other's repositories).
 */
export function createUsersService({ audit, bus, sessions, accessControl }) {
  const repo = createUsersRepository();

  return {
    findByPhone: (db, phone) => repo.findByPhone(db, phone),

    async getAccountSummary(db, userId) {
      const u = await repo.findById(db, userId);
      if (!u) return null;
      return { id: u.id, status: u.status, isAdmin: Boolean(u.adminProfile), hasCustomer: Boolean(u.customerProfile), hasCaptain: Boolean(u.captainProfile) };
    },

    async getMe(db, userId) {
      const u = await repo.findById(db, userId);
      if (!u) throw ApiError.notFound('User not found');
      return toMe(u);
    },

    /**
     * Create (or extend) an identity with a customer/captain profile after a verified OTP. Runs in the
     * caller's transaction together with session creation, audit and the outbox event.
     */
    async registerProfile(tx, { phone, app, fullName, email }, ctx) {
      if (!['customer', 'captain'].includes(app)) throw ApiError.badRequest('Unsupported app');
      // Locking (current) reads only: under REPEATABLE READ a plain re-read could miss a row committed by a
      // concurrent registration after our snapshot. FOR UPDATE also serialises registrations per phone.
      let account = await repo.lockAccountByPhone(tx, phone);
      let newIdentity = false;
      if (!account) {
        try {
          await repo.createUser(tx, { phoneE164: phone });
          newIdentity = true;
        } catch (err) {
          if (!isUnique(err)) throw err; // a concurrent registration created it: reuse it
        }
        account = await repo.lockAccountByPhone(tx, phone);
      }
      if (!account) throw new ApiError(409, 'Concurrent registration, retry', { code: 'CONCURRENT_REGISTRATION' });
      if (account.status !== 'ACTIVE') throw new ApiError(403, 'This account is not active', { code: `ACCOUNT_${account.status}` });
      if ((app === 'customer' && account.customerProfileId) || (app === 'captain' && account.captainProfileId)) {
        throw new ApiError(409, `${app === 'customer' ? 'Customer' : 'Captain'} profile already exists`, { code: 'PROFILE_EXISTS' });
      }
      try {
        if (app === 'customer') await repo.createCustomerProfile(tx, { userId: account.id, fullName, email: email ?? null });
        // FR-AUTH-006 personal data only. Identity documents, services and vehicles are Phase 03b.
        else await repo.createCaptainProfile(tx, { userId: account.id, fullName });
      } catch (err) {
        if (isUnique(err)) throw new ApiError(409, 'Profile already exists', { code: 'PROFILE_EXISTS' });
        throw err;
      }
      await audit.record(tx, { action: 'identity.profile_created', resourceType: 'user', resourceId: account.id, metadata: { profile: app, newIdentity } }, { ...ctx, actorType: 'USER', actorId: account.id });
      await bus.publish(tx, { type: USER_EVENTS.registered, aggregate: { type: 'user', id: account.id }, correlationId: ctx.correlationId, payload: { userId: account.id, profile: app, newIdentity } });
      return { userId: account.id, newIdentity };
    },

    /** Current-read account state by phone for login decisions inside a transaction. */
    lockAccountByPhone: (tx, phone) => repo.lockAccountByPhone(tx, phone),

    async updateMyProfile(db, userId, app, data, ctx) {
      const u = await repo.findById(db, userId);
      if (!u) throw ApiError.notFound('User not found');
      if (app === 'customer') {
        if (!u.customerProfile) throw ApiError.notFound('Customer profile not found');
        await repo.updateCustomerProfile(db, userId, { ...(data.fullName ? { fullName: data.fullName } : {}), ...(data.email !== undefined ? { email: data.email } : {}) });
      } else if (app === 'captain') {
        if (!u.captainProfile) throw ApiError.notFound('Captain profile not found');
        await repo.updateCaptainProfile(db, userId, { fullName: data.fullName });
      } else {
        throw ApiError.forbidden();
      }
      await audit.record(db, { action: 'identity.profile_updated', resourceType: 'user', resourceId: userId, metadata: { profile: app, fields: Object.keys(data) } }, ctx);
      return toMe(await repo.findById(db, userId));
    },

    // ------------------------------------------------ admin -----------------------------------------------
    async listUsers(db, viewerPermissions, query) {
      const perms = new Set(viewerPermissions);
      if (!perms.has(VIEW_PERMISSION[query.type])) throw ApiError.forbidden();
      const { items, total } = await repo.list(db, { type: query.type, status: query.status, q: query.q }, query);
      return { items: items.map((u) => toAdminView(u, perms)), total };
    },

    async getUserForAdmin(db, viewerPermissions, userId) {
      const perms = new Set(viewerPermissions);
      const u = await repo.findById(db, userId);
      // Hide existence when the viewer may not see any profile of this account.
      if (!u || !profilesOf(u).some((p) => perms.has(VIEW_PERMISSION[p]))) throw ApiError.notFound('User not found');
      return toAdminView(u, perms);
    },

    /**
     * Suspend / deactivate / reactivate. The actor needs the manage permission of EVERY profile the target
     * has, never acts on themself, and for admin targets must hold every permission the target holds
     * (a lesser admin cannot lock out a more privileged one). Non-active => all sessions revoked atomically.
     */
    async changeStatus(tx, actor, userId, { status, reason }, ctx) {
      if (actor.userId === userId) throw new ApiError(403, 'You cannot change your own account status', { code: 'SELF_STATUS_CHANGE' });
      // 1. Authorisation first (profiles never disappear, so a plain read is sufficient and leaks nothing).
      const u = await repo.findById(tx, userId);
      if (!u) throw ApiError.notFound('User not found');
      const perms = new Set(actor.permissions ?? []);
      const needed = profilesOf(u).map((p) => MANAGE_PERMISSION[p]);
      if (!needed.length || needed.some((p) => !perms.has(p))) throw ApiError.forbidden();
      if (u.adminProfile) {
        const targetPerms = await accessControl.permissionsForUser(tx, userId);
        if (targetPerms.some((p) => !perms.has(p))) throw new ApiError(403, 'Target admin holds permissions you do not hold', { code: 'PRIVILEGE_ESCALATION' });
      }
      // 2. Super-admin holder lock (same order as role revocation, avoids deadlocks), 3. user row lock with a
      // CURRENT read of the status (the plain read above may be an older snapshot).
      if (status !== 'ACTIVE') await accessControl.assertNotLastActiveSuperAdmin(tx, userId);
      const current = await repo.lockStatusById(tx, userId);
      if (!current) throw ApiError.notFound('User not found');
      u.status = current;
      if (u.status === status) return { userId, status, changed: false };
      await repo.setStatus(tx, userId, status);
      let revokedSessions = 0;
      if (status !== 'ACTIVE') revokedSessions = await sessions.revokeAllForUser(tx, userId, `ACCOUNT_${status}`);
      await audit.record(tx, { action: 'identity.status_changed', resourceType: 'user', resourceId: userId, metadata: { from: u.status, to: status, reason, revokedSessions } }, ctx);
      await bus.publish(tx, { type: USER_EVENTS.statusChanged, aggregate: { type: 'user', id: userId }, correlationId: ctx.correlationId, payload: { userId, from: u.status, to: status } });
      return { userId, status, changed: true, revokedSessions };
    },

    // ------------------------------------ captain profile (Phase 03b) -------------------------------------
    /** Captain profile of the authenticated user (never from client input). */
    getCaptainByUserId: (db, userId) => repo.captainByUserId(db, userId),
    getCaptainById: (db, captainId) => repo.captainById(db, captainId),
    lockCaptain: (tx, captainId) => repo.lockCaptain(tx, captainId),
    /** Trip publication: SHARE-lock the captain and user rows (status / verification cannot change until commit). */
    shareLockCaptainAndUser: (tx, captainId) => repo.shareLockCaptainAndUser(tx, captainId),
    /** Only the verification module calls this, inside its decision transaction (history is written there). */
    setCaptainVerificationStatus: (tx, captainId, status) => repo.setCaptainStatus(tx, captainId, status),

    // ---------------------------------------- admin credentials -------------------------------------------
    findAdminByEmail: (db, email) => repo.findAdminByEmail(db, email),
    findAdminByUserId: (db, userId) => repo.findAdminByUserId(db, userId),
    recordAdminFailure: (db, profileId, opts) => repo.recordAdminFailure(db, profileId, opts),
    recordAdminSuccess: (db, profileId, newHash) => repo.recordAdminSuccess(db, profileId, newHash),
    updateAdminPassword: (db, userId, hash) => repo.updateAdminPassword(db, userId, hash),

    /** Operator bootstrap only (scripts/create-admin.mjs). Never exposed over HTTP. */
    async createAdminAccount(tx, { email, displayName, passwordHash }) {
      const { id } = await repo.createUser(tx, { phoneE164: null });
      await repo.createAdminProfile(tx, { userId: id, email, displayName, passwordHash });
      return id;
    },
  };
}
