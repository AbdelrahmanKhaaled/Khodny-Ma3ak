import { z } from 'zod';

const code = z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/, 'UPPER_SNAKE_CASE, 2-40 chars');
const name = (max) => z.string().trim().min(1).max(max).regex(/^[^\p{C}<>]+$/u, 'contains invalid characters');
const id = z.uuid();
const isActive = z.boolean();

/**
 * Master data approved for Phase 03 (ERD V2 "Geography and master data"), with stable immutable codes,
 * activation flags and NO hard delete (deactivate instead: FKs are RESTRICT and history must stay valid).
 *
 * Deliberately excluded (not hard-coded):
 *   - transport_method_services (service compatibility, DEC-20 / trips phase)
 *   - a platform "restricted category" flag on shipment categories (DEC-13)
 *   - locations, discovery banners, customer addresses (later phases / proposed CMS)
 * services: exactly the three approved services, seeded; only display names and sort order are editable.
 */
export const RESOURCES = Object.freeze({
  countries: {
    model: 'country',
    entity: 'country',
    orderBy: [{ nameEn: 'asc' }],
    create: z.object({ isoCode: z.string().regex(/^[A-Z]{2}$/), nameAr: name(100), nameEn: name(100), dialCode: z.string().regex(/^\+\d{1,4}$/).optional(), isActive: isActive.optional() }).strict(),
    update: z.object({ nameAr: name(100).optional(), nameEn: name(100).optional(), dialCode: z.string().regex(/^\+\d{1,4}$/).nullable().optional(), isActive: isActive.optional() }).strict(),
    filters: z.object({}).strict(),
    publicWhere: () => ({ isActive: true }),
  },
  governorates: {
    model: 'governorate',
    entity: 'governorate',
    orderBy: [{ nameAr: 'asc' }],
    create: z.object({ countryId: id, code, nameAr: name(100), nameEn: name(100).optional(), isActive: isActive.optional() }).strict(),
    update: z.object({ nameAr: name(100).optional(), nameEn: name(100).nullable().optional(), isActive: isActive.optional() }).strict(),
    filters: z.object({ countryId: id.optional() }).strict(),
    publicWhere: () => ({ isActive: true, country: { isActive: true } }),
  },
  cities: {
    model: 'city',
    entity: 'city',
    orderBy: [{ nameAr: 'asc' }],
    create: z.object({ countryId: id, governorateId: id.optional(), code, nameAr: name(120), nameEn: name(120).optional(), isActive: isActive.optional() }).strict(),
    update: z.object({ governorateId: id.nullable().optional(), nameAr: name(120).optional(), nameEn: name(120).nullable().optional(), isActive: isActive.optional() }).strict(),
    filters: z.object({ countryId: id.optional(), governorateId: id.optional() }).strict(),
    publicWhere: () => ({ isActive: true, country: { isActive: true }, OR: [{ governorateId: null }, { governorate: { isActive: true } }] }),
  },
  services: {
    model: 'service',
    entity: 'service',
    orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    create: null, // fixed set (R: exactly three services)
    update: z.object({ nameAr: name(100).optional(), nameEn: name(100).optional(), sortOrder: z.number().int().min(0).max(1000).optional() }).strict(),
    filters: z.object({}).strict(),
    publicWhere: () => ({ isActive: true }),
  },
  'transport-methods': {
    model: 'transportMethod',
    entity: 'transport_method',
    orderBy: [{ code: 'asc' }],
    // requiresVehicle is fixed at creation: changing it would silently change booking rules.
    create: z.object({ code, nameAr: name(100), nameEn: name(100), requiresVehicle: z.boolean(), isActive: isActive.optional() }).strict(),
    update: z.object({ nameAr: name(100).optional(), nameEn: name(100).optional(), isActive: isActive.optional() }).strict(),
    filters: z.object({}).strict(),
    publicWhere: () => ({ isActive: true }),
  },
  'shipment-categories': {
    model: 'shipmentCategory',
    entity: 'shipment_category',
    orderBy: [{ nameAr: 'asc' }],
    create: z.object({ code, nameAr: name(100), nameEn: name(100).optional(), isActive: isActive.optional() }).strict(),
    update: z.object({ nameAr: name(100).optional(), nameEn: name(100).nullable().optional(), isActive: isActive.optional() }).strict(),
    filters: z.object({}).strict(),
    publicWhere: () => ({ isActive: true }),
  },
  'vehicle-types': {
    model: 'vehicleType',
    entity: 'vehicle_type',
    orderBy: [{ nameAr: 'asc' }],
    create: z.object({ code, nameAr: name(100), nameEn: name(100).optional(), isActive: isActive.optional() }).strict(),
    update: z.object({ nameAr: name(100).optional(), nameEn: name(100).nullable().optional(), isActive: isActive.optional() }).strict(),
    filters: z.object({}).strict(),
    publicWhere: () => ({ isActive: true }),
  },
});

export const RESOURCE_NAMES = Object.freeze(Object.keys(RESOURCES));
