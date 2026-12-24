import { op, ref } from '../../config/openapi.helpers.js';

const T = ['Accounts'];
const statusBody = { type: 'object', required: ['status', 'reason'], properties: { status: { type: 'string', enum: ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'] }, reason: { type: 'string', minLength: 3, maxLength: 500 } } };

export const usersSwagger = {
  tags: [{ name: 'Accounts', description: 'My account and admin account management' }],
  paths: {
    '/me': { get: op({ tags: T, summary: 'My account (all apps)', auth: true, data: ref('Me') }) },
    '/me/customer-profile': {
      patch: op({ tags: T, summary: 'Update my customer profile', auth: true, app: 'customer', body: { type: 'object', properties: { fullName: { type: 'string' }, email: { type: 'string', format: 'email', nullable: true } } }, data: ref('Me'), errors: [404] }),
    },
    '/me/captain-profile': {
      patch: op({ tags: T, summary: 'Update my captain profile', auth: true, app: 'captain', body: { type: 'object', properties: { fullName: { type: 'string' } } }, data: ref('Me'), errors: [404] }),
    },
    '/admin/users': {
      get: op({
        tags: T, summary: 'List accounts by type', auth: true, app: 'admin', permission: 'customers.view | captains.view | admins.view (by type)',
        query: [{ name: 'type', required: true, schema: { type: 'string', enum: ['customer', 'captain', 'admin'] } }, { name: 'status', schema: { type: 'string', enum: ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'] } }, 'q', { name: 'page', schema: { type: 'integer' } }, { name: 'pageSize', schema: { type: 'integer', maximum: 100 } }],
        data: { type: 'array', items: { type: 'object' } },
      }),
    },
    '/admin/users/{id}': {
      get: op({ tags: T, summary: 'Account detail (only the profile sections the viewer may see)', auth: true, app: 'admin', permission: 'view permission of at least one profile', params: ['id'], errors: [404] }),
    },
    '/admin/users/{id}/status': {
      patch: op({
        tags: T, summary: 'Suspend / deactivate / reactivate an account', auth: true, app: 'admin', idempotent: true, params: ['id'], body: statusBody,
        permission: 'manage permission of EVERY profile of the account; for admin targets also every permission the target holds',
        description: 'Never on yourself. Non-active status revokes every session of the account immediately. Audited; emits identity.user_status_changed.',
        errors: [404, 409],
      }),
    },
  },
};
