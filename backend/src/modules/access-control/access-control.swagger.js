import { op } from '../../config/openapi.helpers.js';

const T = ['Access control'];

export const accessControlSwagger = {
  tags: [{ name: 'Access control', description: 'Roles and permissions (database-backed RBAC, deny by default)' }],
  paths: {
    '/admin/roles': { get: op({ tags: T, summary: 'List roles with their permissions', auth: true, app: 'admin', permission: 'admins.view', data: { type: 'array', items: { type: 'object' } } }) },
    '/admin/permissions': { get: op({ tags: T, summary: 'List permissions', auth: true, app: 'admin', permission: 'admins.view', data: { type: 'array', items: { type: 'object' } } }) },
    '/admin/users/{userId}/roles/{roleCode}': {
      put: op({
        tags: T, summary: 'Assign a role to an admin account', auth: true, app: 'admin', permission: 'admins.manage', idempotent: true, params: ['userId', 'roleCode'],
        description: 'Rules: target must be an admin; never your own roles; you must already hold every permission of the role (PRIVILEGE_ESCALATION otherwise). Assigning an existing role returns changed=false.',
        errors: [404, 409],
      }),
      delete: op({
        tags: T, summary: 'Revoke a role from an admin account', auth: true, app: 'admin', permission: 'admins.manage', idempotent: true, params: ['userId', 'roleCode'],
        description: 'Same rules as assignment; the last SUPER_ADMIN cannot be removed (LAST_SUPER_ADMIN).',
        errors: [404, 409],
      }),
    },
  },
};
