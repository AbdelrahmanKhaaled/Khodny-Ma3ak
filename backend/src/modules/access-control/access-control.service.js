import { ApiError } from '../../utils/ApiError.js';
import { createAccessControlRepository } from './access-control.repository.js';
import { SUPER_ADMIN } from './access-control.catalog.js';
import { ACCESS_EVENTS } from './access-control.events.js';

const permsOf = (role) => role.permissions.map((p) => p.permission.code);

/**
 * Database-backed RBAC. Deny by default: an admin has exactly the union of the permissions of their roles.
 *
 * Role-assignment safeguards (privilege-escalation prevention):
 *   1. only admin accounts can hold roles;
 *   2. nobody changes their own roles;
 *   3. the actor must already hold EVERY permission of the role being assigned or revoked;
 *   4. the last SUPER_ADMIN holder cannot be removed (holder rows are locked to prevent races).
 */
export function createAccessControlService({ users, audit, bus }) {
  const repo = createAccessControlRepository();

  async function loadGuardedRole(db, actor, targetUserId, roleCode) {
    if (actor.userId === targetUserId) throw new ApiError(403, 'You cannot change your own roles', { code: 'SELF_ROLE_CHANGE' });
    const target = await users.getAccountSummary(db, targetUserId);
    if (!target) throw ApiError.notFound('User not found');
    if (!target.isAdmin) throw new ApiError(409, 'Roles can only be assigned to admin accounts', { code: 'NOT_AN_ADMIN' });
    const role = await repo.findRoleByCode(db, roleCode);
    if (!role) throw ApiError.notFound('Role not found');
    const actorPerms = new Set(actor.permissions ?? []);
    const missing = permsOf(role).filter((p) => !actorPerms.has(p));
    if (missing.length) throw new ApiError(403, 'You cannot grant or revoke a role with permissions you do not hold', { code: 'PRIVILEGE_ESCALATION' });
    return role;
  }

  return {
    permissionsForUser: (db, userId) => repo.permissionCodesForUser(db, userId),

    /**
     * Refuse any change that would leave no ACTIVE Super Admin (role revocation, suspension, deactivation).
     * Suspended/deactivated holders do not count. Locks holder + user rows (call before other row locks).
     */
    async assertNotLastActiveSuperAdmin(tx, targetUserId) {
      const holders = await repo.lockHoldersWithStatus(tx, SUPER_ADMIN);
      const active = holders.filter((h) => h.status === 'ACTIVE');
      if (active.some((h) => h.userId === targetUserId) && active.length <= 1) {
        throw new ApiError(409, 'The last active Super Admin cannot be removed, suspended or deactivated', { code: 'LAST_SUPER_ADMIN' });
      }
    },
    rolesForUser: (db, userId) => repo.roleCodesForUser(db, userId),

    async listRoles(db) {
      const roles = await repo.listRoles(db);
      return roles.map((r) => ({ code: r.code, name: r.name, description: r.description, isSystem: r.isSystem, permissions: permsOf(r).sort() }));
    },
    listPermissions: (db) => repo.listPermissions(db),

    /** Assign (idempotent semantics: assigning an existing role reports changed=false). Runs in the caller's tx. */
    async assignRole(tx, actor, targetUserId, roleCode, ctx) {
      const role = await loadGuardedRole(tx, actor, targetUserId, roleCode);
      if (await repo.findAssignment(tx, targetUserId, role.id)) return { userId: targetUserId, roleCode, changed: false };
      try {
        await repo.assign(tx, { userId: targetUserId, roleId: role.id, assignedBy: actor.userId });
      } catch (err) {
        // A concurrent request assigned the same role first: same outcome, report it idempotently.
        if (err?.code === 'P2002') return { userId: targetUserId, roleCode, changed: false };
        throw err;
      }
      await audit.record(tx, { action: 'access.role_assigned', resourceType: 'user', resourceId: targetUserId, metadata: { roleCode } }, ctx);
      await bus.publish(tx, { type: ACCESS_EVENTS.roleAssigned, aggregate: { type: 'user', id: targetUserId }, correlationId: ctx.correlationId, payload: { userId: targetUserId, roleCode } });
      return { userId: targetUserId, roleCode, changed: true };
    },

    async revokeRole(tx, actor, targetUserId, roleCode, ctx) {
      if (roleCode === SUPER_ADMIN) await this.assertNotLastActiveSuperAdmin(tx, targetUserId);
      const role = await loadGuardedRole(tx, actor, targetUserId, roleCode);
      const { count } = await repo.revoke(tx, { userId: targetUserId, roleId: role.id });
      if (count === 0) return { userId: targetUserId, roleCode, changed: false };
      await audit.record(tx, { action: 'access.role_revoked', resourceType: 'user', resourceId: targetUserId, metadata: { roleCode } }, ctx);
      await bus.publish(tx, { type: ACCESS_EVENTS.roleRevoked, aggregate: { type: 'user', id: targetUserId }, correlationId: ctx.correlationId, payload: { userId: targetUserId, roleCode } });
      return { userId: targetUserId, roleCode, changed: true };
    },
  };
}
