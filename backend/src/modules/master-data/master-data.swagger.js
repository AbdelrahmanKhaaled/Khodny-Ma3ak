import { op } from '../../config/openapi.helpers.js';
import { RESOURCE_NAMES } from './master-data.resources.js';

const T = ['Master data'];
const resource = { name: 'resource', in: 'path', required: true, schema: { type: 'string', enum: RESOURCE_NAMES } };

const withResource = (operation) => ({ ...operation, parameters: [resource, ...(operation.parameters ?? []).filter((p) => p.name !== 'resource')] });

export const masterDataSwagger = {
  tags: [{ name: 'Master data', description: `Resources: ${RESOURCE_NAMES.join(', ')}. Codes are immutable; no DELETE (deactivate with isActive=false).` }],
  paths: {
    '/master-data/{resource}': {
      get: withResource(op({
        tags: T, summary: 'Public list of ACTIVE items',
        description: 'Filters: governorates?countryId, cities?countryId&governorateId. Children of inactive parents are hidden.',
        params: ['resource'], query: ['countryId', 'governorateId', { name: 'page', schema: { type: 'integer' } }, { name: 'pageSize', schema: { type: 'integer', maximum: 100 } }],
        data: { type: 'array', items: { type: 'object' } }, errors: [422],
      })),
    },
    '/admin/master-data/{resource}': {
      get: withResource(op({ tags: T, summary: 'Admin list (includes inactive)', auth: true, app: 'admin', permission: 'masterdata.view', params: ['resource'], query: ['isActive', 'countryId', 'governorateId', 'page', 'pageSize'], data: { type: 'array', items: { type: 'object' } } })),
      post: withResource(op({
        tags: T, summary: 'Create an item', auth: true, app: 'admin', permission: 'masterdata.manage', idempotent: true, ok: 201, params: ['resource'],
        description: 'Body depends on the resource: countries {isoCode,nameAr,nameEn,dialCode?}; governorates {countryId,code,nameAr,nameEn?}; cities {countryId,governorateId?,code,nameAr,nameEn?}; transport-methods {code,nameAr,nameEn,requiresVehicle}; shipment-categories / vehicle-types {code,nameAr,nameEn?}. services cannot be created (405 MASTERDATA_FIXED_SET). Duplicates: 409 MASTERDATA_DUPLICATE.',
        body: { type: 'object' }, errors: [405, 409],
      })),
    },
    '/admin/master-data/{resource}/{id}': {
      get: withResource(op({ tags: T, summary: 'Admin item detail', auth: true, app: 'admin', permission: 'masterdata.view', params: ['resource', 'id'], errors: [404] })),
      patch: withResource(op({
        tags: T, summary: 'Update / activate / deactivate an item', auth: true, app: 'admin', permission: 'masterdata.manage', idempotent: true, params: ['resource', 'id'],
        description: 'Codes, isoCode and requiresVehicle are immutable. services: names and sortOrder only.', body: { type: 'object' }, errors: [404, 409],
      })),
    },
  },
};
