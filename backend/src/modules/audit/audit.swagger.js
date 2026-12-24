import { op } from '../../config/openapi.helpers.js';

export const auditSwagger = {
  tags: [{ name: 'Audit', description: 'Append-only audit log (read only)' }],
  paths: {
    '/admin/audit-logs': {
      get: op({
        tags: ['Audit'], summary: 'Search the audit log', auth: true, app: 'admin', permission: 'audit.view',
        description: 'Metadata is redacted before storage (no passwords, OTPs, tokens). IP addresses are stored only as keyed hashes and are not returned.',
        query: ['actorId', 'action', 'resourceType', 'resourceId', { name: 'outcome', schema: { type: 'string', enum: ['SUCCESS', 'FAILURE', 'DENIED'] } }, { name: 'from', schema: { type: 'string', format: 'date-time' } }, { name: 'to', schema: { type: 'string', format: 'date-time' } }, 'page', 'pageSize'],
        data: { type: 'array', items: { type: 'object' } },
      }),
    },
  },
};
