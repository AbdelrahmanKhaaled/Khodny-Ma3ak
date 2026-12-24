/** The ONLY module that touches roles, permissions, role_permissions, user_roles. */
export function createAccessControlRepository() {
  return {
    async permissionCodesForUser(db, userId) {
      const rows = await db.$queryRaw`
        SELECT DISTINCT p.code AS code
          FROM user_roles ur
          JOIN role_permissions rp ON rp.role_id = ur.role_id
          JOIN permissions p ON p.id = rp.permission_id
         WHERE ur.user_id = ${userId}`;
      return rows.map((r) => r.code).sort();
    },
    roleCodesForUser: async (db, userId) =>
      (await db.userRole.findMany({ where: { userId }, select: { role: { select: { code: true } } } })).map((r) => r.role.code).sort(),
    listRoles: (db) =>
      db.role.findMany({ orderBy: { code: 'asc' }, include: { permissions: { select: { permission: { select: { code: true } } } } } }),
    listPermissions: (db) => db.permission.findMany({ orderBy: { code: 'asc' }, select: { code: true, description: true } }),
    findRoleByCode: (db, code) =>
      db.role.findUnique({ where: { code }, include: { permissions: { select: { permission: { select: { code: true } } } } } }),
    findAssignment: (db, userId, roleId) => db.userRole.findUnique({ where: { userId_roleId: { userId, roleId } } }),
    assign: (db, { userId, roleId, assignedBy }) => db.userRole.create({ data: { userId, roleId, assignedBy } }),
    revoke: (db, { userId, roleId }) => db.userRole.deleteMany({ where: { userId, roleId } }),
    /**
     * Lock every holder of a role together with the holders' user rows and return their account status.
     * Role revocation and account status changes both take this lock FIRST, so concurrent attempts to remove
     * the last active holder serialise instead of both succeeding.
     */
    async lockHoldersWithStatus(db, roleCode) {
      const rows = await db.$queryRaw`
        SELECT ur.user_id AS user_id, u.status AS status
          FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
          JOIN users u ON u.id = ur.user_id
         WHERE r.code = ${roleCode}
           FOR UPDATE`;
      return rows.map((r) => ({ userId: r.user_id, status: r.status }));
    },
  };
}
