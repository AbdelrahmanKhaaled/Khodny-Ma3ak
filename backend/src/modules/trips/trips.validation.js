import { z } from 'zod';
import { paginationSchema } from '../../utils/pagination.js';

/** Decimals travel as STRINGS ("120.50"); integer JSON numbers are accepted too. Floats are rejected. */
const decimalInput = z.union([z.string().trim().min(1).max(24), z.number().int().nonnegative()]);
/** Timestamps need an explicit offset or Z; they are stored in UTC. */
const timestamp = z.iso.datetime({ offset: true });
const expectedVersion = z.number().int().min(1);
export const SERVICE_CODES = ['LOCAL_SHIPPING', 'INTERNATIONAL_SHIPPING', 'PASSENGER_RIDE'];
const serviceCode = z.enum(SERVICE_CODES);
const TRIP_STATUSES = ['DRAFT', 'PUBLISHED', 'ONGOING', 'COMPLETED', 'CANCELLED'];

const capacity = z.object({
  seats: z.number().int().optional(),
  maxWeightKg: decimalInput.optional(),
  maxParcels: z.number().int().optional(),
}).strict();
const pricing = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  unitPrice: decimalInput.nullable().optional(),
  fullCapacityPrice: decimalInput.nullable().optional(),
}).strict();
const serviceOffer = z.object({ serviceCode, capacity, pricing }).strict();

const tripFields = {
  originCityId: z.uuid(),
  destinationCityId: z.uuid(),
  departureAt: timestamp,
  arrivalAt: timestamp,
  transportMethodCode: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/),
  vehicleId: z.uuid().optional(),
  services: z.array(serviceOffer).min(1).max(3),
};

export const createTripBody = z.object(tripFields).strict();
export const updateTripBody = z.object({
  ...Object.fromEntries(Object.entries(tripFields).map(([k, v]) => [k, v.optional()])),
  vehicleId: z.uuid().nullable().optional(),
  expectedVersion,
}).strict();
export const assessBody = z.object({
  expectedVersion,
  purpose: z.enum(['PUBLICATION', 'RESCHEDULE']).default('PUBLICATION'),
  departureAt: timestamp.optional(),
  arrivalAt: timestamp.optional(),
}).strict();
export const applyAssessmentBody = z.object({ expectedVersion, assessmentId: z.uuid(), acknowledgeCommission: z.boolean().optional() }).strict();
export const reviseOfferBody = z.object({ expectedVersion, capacity: capacity.optional(), pricing }).strict();

export const tripParams = z.object({ id: z.uuid() });
export const serviceParams = z.object({ id: z.uuid(), serviceCode });
export const myTripsQuery = paginationSchema.extend({ status: z.enum(TRIP_STATUSES).optional() });
export const adminTripsQuery = paginationSchema.extend({
  status: z.enum(TRIP_STATUSES).optional(),
  captainId: z.uuid().optional(),
  serviceCode: serviceCode.optional(),
  originCityId: z.uuid().optional(),
  destinationCityId: z.uuid().optional(),
  departureFrom: timestamp.optional(),
  departureTo: timestamp.optional(),
  reference: z.string().regex(/^[A-Za-z0-9-]{2,20}$/).optional(),
});
