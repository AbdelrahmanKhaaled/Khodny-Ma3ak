import { op } from '../../config/openapi.helpers.js';

const T = ['Trips (captain)'];
const A = ['Trips (admin)'];
const L = ['Terms'];
const K = { auth: true, app: 'captain' };
const M = { auth: true, app: 'admin' };
const U = { auth: true };
const dec = { type: 'string', example: '300.00', description: 'Exact decimal as a string (no floats)' };
const capacity = { type: 'object', properties: { seats: { type: 'integer', description: 'PASSENGER_RIDE only' }, maxWeightKg: dec, maxParcels: { type: 'integer' } } };
const pricing = { type: 'object', properties: { currency: { type: 'string', example: 'EGP' }, unitPrice: dec, fullCapacityPrice: dec } };
const services = { type: 'array', minItems: 1, maxItems: 3, items: { type: 'object', required: ['serviceCode', 'capacity', 'pricing'], properties: { serviceCode: { type: 'string', enum: ['LOCAL_SHIPPING', 'INTERNATIONAL_SHIPPING', 'PASSENGER_RIDE'] }, capacity, pricing } } };
const ts = { type: 'string', format: 'date-time' };
const trip = {
  type: 'object',
  required: ['originCityId', 'destinationCityId', 'departureAt', 'arrivalAt', 'transportMethodCode', 'services'],
  properties: { originCityId: { type: 'string', format: 'uuid' }, destinationCityId: { type: 'string', format: 'uuid' }, departureAt: ts, arrivalAt: ts, transportMethodCode: { type: 'string' }, vehicleId: { type: 'string', format: 'uuid' }, services },
};
const apply = { type: 'object', required: ['expectedVersion', 'assessmentId'], properties: { expectedVersion: { type: 'integer' }, assessmentId: { type: 'string', format: 'uuid' }, acknowledgeCommission: { type: 'boolean' } } };

/** Phase 04 endpoints (trips, pricing, publication assessment, terms). */
export const tripsSwagger = {
  tags: [
    { name: 'Trips (captain)', description: 'Own trips: drafts, publication assessment, publication, reschedule, capacity and price revisions' },
    { name: 'Trips (admin)', description: 'Read-only trip inspection; assessments need trips.assessments.view' },
    { name: 'Terms', description: 'Versioned terms metadata and explicit user acceptance (content pending, DEC-B10)' },
  ],
  paths: {
    '/captain/trips': {
      get: op({ tags: T, ...K, summary: 'My trips (paged)', query: ['status', 'page', 'pageSize'] }),
      post: op({ tags: T, ...K, idempotent: true, ok: 201, summary: 'Create a DRAFT trip (structural validation only; eligibility is checked at assessment)', body: trip, errors: [404, 422] }),
    },
    '/captain/trips/{id}': {
      get: op({ tags: T, ...K, summary: 'Trip detail with price history and assessments (404 for other captains)', params: ['id'], errors: [404] }),
      patch: op({ tags: T, ...K, idempotent: true, summary: 'Edit a DRAFT (expectedVersion; every change bumps the version)', params: ['id'], body: { type: 'object', required: ['expectedVersion'], properties: { ...trip.properties, expectedVersion: { type: 'integer' } } }, errors: [404, 409, 422] }),
    },
    '/captain/trips/{id}/assessments': {
      post: op({ tags: T, ...K, idempotent: true, ok: 201, summary: 'Record an immutable publication (or RESCHEDULE) assessment: blockers, commission exemption, policy versions', params: ['id'], body: { type: 'object', required: ['expectedVersion'], properties: { expectedVersion: { type: 'integer' }, purpose: { type: 'string', enum: ['PUBLICATION', 'RESCHEDULE'] }, departureAt: ts, arrivalAt: ts } }, errors: [404, 409, 422] }),
    },
    '/captain/trips/{id}/publish': {
      post: op({ tags: T, ...K, idempotent: true, summary: 'Publish with the latest assessment (re-validated in the transaction; acknowledgement required when commission applies)', params: ['id'], body: apply, errors: [404, 409] }),
    },
    '/captain/trips/{id}/reschedule': {
      post: op({ tags: T, ...K, idempotent: true, summary: 'Apply a RESCHEDULE assessment (R-35: reassessment and, when commission applies, a new acknowledgement)', params: ['id'], body: apply, errors: [404, 409] }),
    },
    '/captain/trips/{id}/services/{serviceCode}/revisions': {
      post: op({ tags: T, ...K, idempotent: true, ok: 201, summary: 'New immutable price version (optionally new capacity, never below allocations); baseline = remaining capacity', params: ['id', 'serviceCode'], body: { type: 'object', required: ['expectedVersion', 'pricing'], properties: { expectedVersion: { type: 'integer' }, capacity, pricing } }, errors: [404, 409, 422] }),
    },
    '/admin/trips': { get: op({ tags: A, ...M, summary: 'Trips with filters and search (trips.view)', query: ['status', 'captainId', 'serviceCode', 'originCityId', 'destinationCityId', 'departureFrom', 'departureTo', 'reference', 'page', 'pageSize'], errors: [403] }) },
    '/admin/trips/{id}': { get: op({ tags: A, ...M, summary: 'Trip detail, price and status history (trips.view); assessments only with trips.assessments.view', params: ['id'], errors: [403, 404] }) },
    '/admin/trips/{id}/assessments': { get: op({ tags: A, ...M, summary: 'Commission assessments and acknowledgements (trips.assessments.view)', params: ['id'], errors: [403, 404] }) },
    '/terms/current': { get: op({ tags: L, ...U, summary: 'Active terms version of a kind allowed for my app (404 TERMS_NOT_AVAILABLE until content exists)', query: ['kind'], errors: [403, 404] }) },
    '/terms/acceptances': { get: op({ tags: L, ...U, summary: 'My immutable acceptances' }) },
    '/terms/{id}/accept': { post: op({ tags: L, ...U, idempotent: true, ok: 201, summary: 'Explicitly accept the ACTIVE version (immutable record; repeat returns the existing one)', params: ['id'], errors: [403, 404, 409] }) },
    '/admin/terms': {
      get: op({ tags: L, ...M, summary: 'Terms versions (terms.manage)', query: ['kind'], errors: [403] }),
      post: op({ tags: L, ...M, idempotent: true, ok: 201, summary: 'Create a DRAFT terms version (metadata + content reference only)', body: { type: 'object', required: ['kind', 'contentRef'], properties: { kind: { type: 'string', enum: ['CUSTOMER', 'CAPTAIN', 'COMMISSION'] }, contentRef: { type: 'string' }, contentSha256: { type: 'string' }, effectiveFrom: ts } }, errors: [403, 409] }),
    },
    '/admin/terms/{id}/activate': { post: op({ tags: L, ...M, idempotent: true, summary: 'Activate a DRAFT (retires the previous ACTIVE version of the kind)', params: ['id'], errors: [403, 404, 409] }) },
  },
};
