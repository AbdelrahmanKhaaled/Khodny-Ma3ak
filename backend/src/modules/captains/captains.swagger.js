import { op } from '../../config/openapi.helpers.js';

const C = ['Captain onboarding'];
const V = ['Verification (admin)'];
const K = { auth: true, app: 'captain' };
const A = { auth: true, app: 'admin' };
const codes = { type: 'object', required: ['codes'], properties: { codes: { type: 'array', items: { type: 'string' } } } };
const expected = { type: 'object', required: ['expectedVersion'], properties: { expectedVersion: { type: 'integer' } } };
const vehicle = { type: 'object', properties: { vehicleTypeCode: { type: 'string' }, plateNumber: { type: 'string' }, model: { type: 'string' }, seats: { type: 'integer' }, cargoCapacityKg: { type: 'number' } } };

/** Phase 03b endpoints (captains, vehicles, documents, verification). */
export const captainsSwagger = {
  tags: [
    { name: 'Captain onboarding', description: 'Captain app: selections, vehicles, documents, verification, eligibility (own data only)' },
    { name: 'Verification (admin)', description: 'Review queue, decisions, private document access, requirement policies, compatibility' },
  ],
  paths: {
    '/captain/onboarding': { get: op({ tags: C, ...K, summary: 'Resumable onboarding progress and submission blockers' }) },
    '/captain/selections': { get: op({ tags: C, ...K, summary: 'My active services and transport methods' }) },
    '/captain/services': { put: op({ tags: C, ...K, idempotent: true, summary: 'Replace my services (frozen while UNDER_REVIEW)', body: codes, errors: [409] }) },
    '/captain/transport-methods': { put: op({ tags: C, ...K, idempotent: true, summary: 'Replace my transport methods (frozen while UNDER_REVIEW)', body: codes, errors: [409] }) },
    '/captain/eligibility': { get: op({ tags: C, ...K, summary: 'Service eligibility with stable reason codes (fail closed)', query: ['service', 'transportMethod', 'vehicleId'] }) },
    '/captain/vehicles': {
      get: op({ tags: C, ...K, summary: 'My vehicles' }),
      post: op({ tags: C, ...K, idempotent: true, ok: 201, summary: 'Register a vehicle (FR-AUTH-009)', body: vehicle, errors: [409] }),
    },
    '/captain/vehicles/{id}': {
      get: op({ tags: C, ...K, summary: 'Vehicle detail (404 for other captains)', params: ['id'], errors: [404] }),
      patch: op({ tags: C, ...K, idempotent: true, summary: 'Update vehicle (expectedVersion; VEHICLE_LOCKED while UNDER_REVIEW/VERIFIED)', params: ['id'], body: { ...vehicle, required: ['expectedVersion'] }, errors: [404, 409] }),
    },
    '/captain/vehicles/{id}/archive': { post: op({ tags: C, ...K, idempotent: true, summary: 'Archive a vehicle (no hard delete)', params: ['id'], body: expected, errors: [404, 409] }) },
    '/captain/document-types': { get: op({ tags: C, ...K, summary: 'Active document types and slots' }) },
    '/captain/documents': {
      get: op({ tags: C, ...K, summary: 'My documents with current version metadata' }),
      post: {
        ...op({
          tags: C, ...K, idempotent: true, ok: 201, summary: 'Upload a document version (raw binary body)',
          description: 'Body = file bytes; Content-Type must be image/jpeg, image/png or application/pdf AND match the file signature. Query: subject, documentTypeCode, slot, vehicleId (vehicle docs), expiresOn (YYYY-MM-DD). Optional X-File-Name (display only). Errors: 413 FILE_TOO_LARGE, 415 FILE_TYPE_NOT_ALLOWED / FILE_SIGNATURE_MISMATCH, 409 DOCUMENT_UNDER_REVIEW / DOCUMENT_LOCKED.',
          query: ['subject', 'documentTypeCode', 'slot', 'vehicleId', 'expiresOn'], errors: [409, 413, 415],
        }),
        requestBody: { required: true, content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } }, 'image/png': { schema: { type: 'string', format: 'binary' } }, 'application/pdf': { schema: { type: 'string', format: 'binary' } } } },
      },
    },
    '/captain/documents/{id}': { get: op({ tags: C, ...K, summary: 'Document version history (metadata only)', params: ['id'], errors: [404] }) },
    '/captain/documents/{id}/versions/{versionId}/content': { get: op({ tags: C, ...K, summary: 'Download my document (decrypted, integrity-checked, audited, no-store)', params: ['id', 'versionId'], errors: [404] }) },
    '/captain/verification': { get: op({ tags: C, ...K, summary: 'My verification status, latest requests, captain-visible notes and corrections' }) },
    '/captain/verification/submit': { post: op({ tags: C, ...K, idempotent: true, ok: 201, summary: 'Submit CAPTAIN or VEHICLE verification', body: { type: 'object', required: ['subject'], properties: { subject: { type: 'string', enum: ['CAPTAIN', 'VEHICLE'] }, vehicleId: { type: 'string' } } }, errors: [404, 409] }) },

    '/admin/verification/requests': { get: op({ tags: V, ...A, permission: 'verification.view', summary: 'Verification queue (oldest first)', query: ['status', 'subject', 'captainId', 'page', 'pageSize'] }) },
    '/admin/verification/requests/{id}': { get: op({ tags: V, ...A, permission: 'verification.view', summary: 'Request detail: captain, vehicle, selections, document versions, items, notes, history, approval check', params: ['id'], errors: [404] }) },
    '/admin/verification/requests/{id}/start-review': { post: op({ tags: V, ...A, permission: 'verification.review', idempotent: true, summary: 'SUBMITTED -> IN_REVIEW', params: ['id'], body: expected, errors: [404, 409] }) },
    '/admin/verification/requests/{id}/items/{versionId}': { put: op({ tags: V, ...A, permission: 'verification.review', idempotent: true, summary: 'Decide on an exact document version (ACCEPTED / NEEDS_CORRECTION + note)', params: ['id', 'versionId'], body: { type: 'object', required: ['decision', 'expectedVersion'], properties: { decision: { type: 'string', enum: ['ACCEPTED', 'NEEDS_CORRECTION'] }, note: { type: 'string' }, expectedVersion: { type: 'integer' } } }, errors: [404, 409] }) },
    '/admin/verification/requests/{id}/notes': { post: op({ tags: V, ...A, permission: 'verification.review', idempotent: true, summary: 'Add an INTERNAL or CAPTAIN-visible note', params: ['id'], body: { type: 'object', required: ['visibility', 'body'], properties: { visibility: { type: 'string', enum: ['INTERNAL', 'CAPTAIN'] }, body: { type: 'string' } } } }) },
    '/admin/verification/requests/{id}/request-completion': { post: op({ tags: V, ...A, permission: 'verification.review', idempotent: true, summary: 'IN_REVIEW -> NEEDS_COMPLETION (message shown to the captain)', params: ['id'], body: { type: 'object', required: ['expectedVersion', 'message'], properties: { expectedVersion: { type: 'integer' }, message: { type: 'string' } } }, errors: [404, 409] }) },
    '/admin/verification/requests/{id}/approve': { post: op({ tags: V, ...A, permission: 'verification.review', idempotent: true, summary: 'IN_REVIEW -> VERIFIED (all required groups accepted; policy unchanged; never your own)', params: ['id'], body: expected, errors: [404, 409] }) },
    '/admin/verification/document-versions/{versionId}/content': { get: op({ tags: V, ...A, permission: 'verification.documents.view', summary: 'Download a document for review (audited access log, NFR-SEC-05)', params: ['versionId'], errors: [404] }) },
    '/admin/verification/document-types': {
      get: op({ tags: V, ...A, permission: 'verification.view', summary: 'Document types' }),
      post: op({ tags: V, ...A, permission: 'verification.configure', idempotent: true, ok: 201, summary: 'Create a document type', body: { type: 'object' }, errors: [409] }),
    },
    '/admin/verification/document-types/{id}': { patch: op({ tags: V, ...A, permission: 'verification.configure', idempotent: true, summary: 'Rename / activate / deactivate a document type', params: ['id'], body: { type: 'object' }, errors: [404] }) },
    '/admin/verification/policies': {
      get: op({ tags: V, ...A, permission: 'verification.view', summary: 'Requirement policies (all versions)' }),
      post: op({ tags: V, ...A, permission: 'verification.configure', idempotent: true, ok: 201, summary: 'Create a DRAFT requirement policy version', body: { type: 'object' } }),
    },
    '/admin/verification/policies/{id}/activate': { post: op({ tags: V, ...A, permission: 'verification.configure', idempotent: true, summary: 'Activate a DRAFT policy (retires the previous one)', params: ['id'], errors: [404, 409] }) },
    '/admin/captains/{userId}': { get: op({ tags: V, ...A, permission: 'verification.view', summary: 'Captain detail: profile, selections, vehicles, documents, requests, history', params: ['userId'], errors: [404] }) },
    '/admin/captains/{userId}/eligibility': { get: op({ tags: V, ...A, permission: 'verification.view', summary: 'Captain eligibility', params: ['userId'], query: ['service', 'transportMethod', 'vehicleId'] }) },
    '/admin/compatibility': { get: op({ tags: V, ...A, permission: 'masterdata.view', summary: 'Transport method / service compatibility (DEC-20, no defaults)' }) },
    '/admin/compatibility/{transportMethodCode}/{serviceCode}': { put: op({ tags: V, ...A, permission: 'masterdata.manage', idempotent: true, summary: 'Set compatibility', params: ['transportMethodCode', 'serviceCode'], body: { type: 'object', required: ['isActive'], properties: { isActive: { type: 'boolean' } } }, errors: [404] }) },
  },
};
