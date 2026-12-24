import { z } from 'zod';
import { ApiError } from '../../utils/ApiError.js';
import { normalizePlate } from './vehicles.validation.js';

export const VEHICLE_EVENTS = Object.freeze({ registered: 'vehicle.registered', updated: 'vehicle.updated', archived: 'vehicle.archived' });

export function registerVehicleEvents(registry) {
  const p = z.object({ captainId: z.string().max(64), vehicleId: z.string().max(64) }).strict();
  registry.define({ type: VEHICLE_EVENTS.registered, version: 1, payload: p });
  registry.define({ type: VEHICLE_EVENTS.updated, version: 1, payload: p });
  registry.define({ type: VEHICLE_EVENTS.archived, version: 1, payload: p });
}

/** Reviewed fields cannot change while a review is running or after verification (re-review policy pending: DEC-B15). */
const LOCKED_STATES = new Set(['UNDER_REVIEW', 'VERIFIED']);
const isUnique = (err) => err?.code === 'P2002';

const toView = (v) => v && ({
  id: v.id,
  vehicleTypeId: v.vehicleTypeId,
  plateNumber: v.plateNumber,
  model: v.model,
  seats: v.seats,
  cargoCapacityKg: v.cargoCapacityKg === null ? null : Number(v.cargoCapacityKg),
  status: v.status,
  verificationStatus: v.verificationStatus,
  version: v.version,
  createdAt: v.createdAt,
  updatedAt: v.updatedAt,
});

/**
 * Vehicles module: the ONLY code touching the vehicles table. Ownership is always the authenticated captain;
 * another captain's vehicle id answers 404 (no enumeration). No hard delete: vehicles are archived.
 */
export function createVehiclesService({ users, masterData, audit, bus }) {
  async function requireCaptain(db, userId) {
    const c = await users.getCaptainByUserId(db, userId);
    if (!c) throw new ApiError(403, 'A captain profile is required', { code: 'NOT_A_CAPTAIN' });
    return c;
  }
  async function vehicleType(db, code) {
    const [t] = await masterData.findByCodes(db, 'vehicle-types', [code]);
    if (!t || !t.isActive) throw ApiError.validation([{ path: 'vehicleTypeCode', message: 'unknown or inactive vehicle type' }]);
    return t;
  }
  async function lockOwned(tx, captainId, id) {
    const rows = await tx.$queryRaw`SELECT id FROM vehicles WHERE id = ${id} AND captain_id = ${captainId} FOR UPDATE`;
    if (!rows.length) throw ApiError.notFound('Vehicle not found');
    return tx.vehicle.findUnique({ where: { id } });
  }
  const dup = () => new ApiError(409, 'You already registered a vehicle with this plate number', { code: 'VEHICLE_PLATE_DUPLICATE' });

  return {
    toView,
    findById: (db, id) => db.vehicle.findUnique({ where: { id } }),
    listForCaptain: (db, captainId) => db.vehicle.findMany({ where: { captainId }, orderBy: { createdAt: 'asc' } }),
    /** SHARE lock + current read (trip publication: verification/archive cannot change until commit). */
    async shareLockVehicle(tx, id) {
      await tx.$queryRaw`SELECT id FROM vehicles WHERE id = ${id} LOCK IN SHARE MODE`;
      return tx.vehicle.findUnique({ where: { id } });
    },
    /** Current read + row lock (verification decisions). */
    async lockVehicle(tx, id) {
      await tx.$queryRaw`SELECT id FROM vehicles WHERE id = ${id} FOR UPDATE`;
      return tx.vehicle.findUnique({ where: { id } });
    },
    setVerificationStatus: (tx, id, verificationStatus) => tx.vehicle.update({ where: { id }, data: { verificationStatus, version: { increment: 1 } } }),

    async listMine(db, userId) {
      const c = await requireCaptain(db, userId);
      return (await this.listForCaptain(db, c.id)).map(toView);
    },
    async getMine(db, userId, id) {
      const c = await requireCaptain(db, userId);
      const v = await db.vehicle.findFirst({ where: { id, captainId: c.id } });
      if (!v) throw ApiError.notFound('Vehicle not found');
      return toView(v);
    },

    async create(tx, userId, input, ctx) {
      const c = await requireCaptain(tx, userId);
      const type = await vehicleType(tx, input.vehicleTypeCode);
      let v;
      try {
        v = await tx.vehicle.create({
          data: { captainId: c.id, vehicleTypeId: type.id, plateNumber: input.plateNumber, plateNormalized: normalizePlate(input.plateNumber), model: input.model, seats: input.seats, cargoCapacityKg: input.cargoCapacityKg ?? null },
        });
      } catch (err) {
        if (isUnique(err)) throw dup();
        throw err;
      }
      await audit.record(tx, { action: 'vehicle.registered', resourceType: 'vehicle', resourceId: v.id, metadata: { vehicleTypeCode: type.code } }, ctx);
      await bus.publish(tx, { type: VEHICLE_EVENTS.registered, aggregate: { type: 'vehicle', id: v.id }, correlationId: ctx.correlationId, payload: { captainId: c.id, vehicleId: v.id } });
      return toView(v);
    },

    async update(tx, userId, id, input, ctx) {
      const c = await requireCaptain(tx, userId);
      const v = await lockOwned(tx, c.id, id);
      if (v.status !== 'ACTIVE') throw new ApiError(409, 'Archived vehicles cannot be changed', { code: 'VEHICLE_ARCHIVED' });
      if (LOCKED_STATES.has(v.verificationStatus)) throw new ApiError(409, 'Reviewed vehicle data cannot change (re-verification policy pending)', { code: 'VEHICLE_LOCKED' });
      if (v.version !== input.expectedVersion) throw new ApiError(409, 'The vehicle was changed by another request', { code: 'STALE_VERSION' });
      const data = {};
      if (input.vehicleTypeCode) data.vehicleTypeId = (await vehicleType(tx, input.vehicleTypeCode)).id;
      if (input.plateNumber) Object.assign(data, { plateNumber: input.plateNumber, plateNormalized: normalizePlate(input.plateNumber) });
      if (input.model) data.model = input.model;
      if (input.seats) data.seats = input.seats;
      if (input.cargoCapacityKg !== undefined) data.cargoCapacityKg = input.cargoCapacityKg;
      let updated;
      try {
        updated = await tx.vehicle.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
      } catch (err) {
        if (isUnique(err)) throw dup();
        throw err;
      }
      await audit.record(tx, { action: 'vehicle.updated', resourceType: 'vehicle', resourceId: id, metadata: { fields: Object.keys(data) } }, ctx);
      await bus.publish(tx, { type: VEHICLE_EVENTS.updated, aggregate: { type: 'vehicle', id }, correlationId: ctx.correlationId, payload: { captainId: c.id, vehicleId: id } });
      return toView(updated);
    },

    async archive(tx, userId, id, { expectedVersion }, ctx) {
      const c = await requireCaptain(tx, userId);
      const v = await lockOwned(tx, c.id, id);
      if (v.status === 'ARCHIVED') return toView(v);
      if (v.verificationStatus === 'UNDER_REVIEW') throw new ApiError(409, 'A vehicle under review cannot be archived', { code: 'VERIFICATION_IN_PROGRESS' });
      if (v.version !== expectedVersion) throw new ApiError(409, 'The vehicle was changed by another request', { code: 'STALE_VERSION' });
      const updated = await tx.vehicle.update({ where: { id }, data: { status: 'ARCHIVED', version: { increment: 1 } } });
      await audit.record(tx, { action: 'vehicle.archived', resourceType: 'vehicle', resourceId: id }, ctx);
      await bus.publish(tx, { type: VEHICLE_EVENTS.archived, aggregate: { type: 'vehicle', id }, correlationId: ctx.correlationId, payload: { captainId: c.id, vehicleId: id } });
      return toView(updated);
    },
  };
}
