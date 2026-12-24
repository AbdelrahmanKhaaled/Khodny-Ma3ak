import { toSkipTake } from '../../utils/pagination.js';

export const TRIP_INCLUDE = {
  services: {
    include: {
      service: { select: { id: true, code: true, isActive: true } },
      seatCapacity: true,
      cargoCapacity: true,
      priceVersions: { orderBy: { version: 'asc' } },
    },
    orderBy: { createdAt: 'asc' },
  },
};

/**
 * The ONLY code touching trips, trip_services, trip_seat_capacity, trip_cargo_capacity, trip_service_price_versions,
 * trip_status_history, trip_commission_assessments and trip_commission_acknowledgements.
 * Lock order used by every writer: (captain-side rows: users -> captain_profiles -> vehicles -> compatibility,
 * all SHARE) -> trips (UPDATE) -> trip_services -> capacity rows -> price versions / assessments.
 */
export function createTripsRepository() {
  return {
    findTrip: (db, id) => db.trip.findUnique({ where: { id }, include: TRIP_INCLUDE }),
    findTripPlain: (db, id) => db.trip.findUnique({ where: { id } }),
    referenceExists: async (db, reference) => Boolean(await db.trip.findUnique({ where: { reference }, select: { id: true } })),
    createTrip: (db, data) => db.trip.create({ data }),
    updateTrip: (db, id, data) => db.trip.update({ where: { id }, data }),
    /** Current read + exclusive row lock, scoped to the owner. */
    async lockTrip(db, id, captainId) {
      const rows = await db.$queryRaw`SELECT id FROM trips WHERE id = ${id} AND captain_id = ${captainId} FOR UPDATE`;
      return rows.length ? db.trip.findUnique({ where: { id }, include: TRIP_INCLUDE }) : null;
    },
    async listTrips(db, where, page, orderBy = [{ departureAt: 'asc' }, { id: 'asc' }]) {
      const [items, total] = await Promise.all([
        db.trip.findMany({ where, orderBy, include: TRIP_INCLUDE, ...toSkipTake(page) }),
        db.trip.count({ where }),
      ]);
      return { items, total };
    },

    // -------------------------------------------- services / capacity --------------------------------------------
    createTripService: (db, data) => db.tripService.create({ data }),
    updateTripService: (db, id, data) => db.tripService.update({ where: { id }, data }),
    deactivateOtherServices: (db, tripId, keepIds) => db.tripService.updateMany({ where: { tripId, status: 'ACTIVE', id: { notIn: keepIds } }, data: { status: 'REMOVED' } }),
    upsertSeatCapacity: (db, tripServiceId, maxSeats) =>
      db.tripSeatCapacity.upsert({ where: { tripServiceId }, create: { tripServiceId, maxSeats }, update: { maxSeats, version: { increment: 1 } } }),
    upsertCargoCapacity: (db, tripServiceId, maxWeightKg, maxParcels) =>
      db.tripCargoCapacity.upsert({ where: { tripServiceId }, create: { tripServiceId, maxWeightKg, maxParcels }, update: { maxWeightKg, maxParcels, version: { increment: 1 } } }),
    async lockSeatCapacity(db, tripServiceId) {
      await db.$queryRaw`SELECT id FROM trip_seat_capacity WHERE trip_service_id = ${tripServiceId} FOR UPDATE`;
      return db.tripSeatCapacity.findUnique({ where: { tripServiceId } });
    },
    async lockCargoCapacity(db, tripServiceId) {
      await db.$queryRaw`SELECT id FROM trip_cargo_capacity WHERE trip_service_id = ${tripServiceId} FOR UPDATE`;
      return db.tripCargoCapacity.findUnique({ where: { tripServiceId } });
    },
    /** Conditional resize: never below what is already allocated. Returns affected rows (0 = refused). */
    resizeSeats: (db, tripServiceId, maxSeats) =>
      db.$executeRaw`UPDATE trip_seat_capacity SET max_seats = ${maxSeats}, version = version + 1, updated_at = UTC_TIMESTAMP(3)
                     WHERE trip_service_id = ${tripServiceId} AND allocated_seats <= ${maxSeats}`,
    resizeCargo: (db, tripServiceId, maxWeightKg, maxParcels) =>
      db.$executeRaw`UPDATE trip_cargo_capacity SET max_weight_kg = ${maxWeightKg}, max_parcels = ${maxParcels}, version = version + 1, updated_at = UTC_TIMESTAMP(3)
                     WHERE trip_service_id = ${tripServiceId} AND allocated_weight_kg <= ${maxWeightKg} AND allocated_parcels <= ${maxParcels}`,

    // ---------------------------------------------- price versions -----------------------------------------------
    createPriceVersion: (db, data) => db.tripServicePriceVersion.create({ data }),
    lastPriceVersion: async (db, tripServiceId) =>
      (await db.tripServicePriceVersion.findFirst({ where: { tripServiceId }, orderBy: { version: 'desc' }, select: { version: true } }))?.version ?? 0,

    // ------------------------------------------- history / assessments -------------------------------------------
    addHistory: (db, data) => db.tripStatusHistory.create({ data }),
    history: (db, tripId) => db.tripStatusHistory.findMany({ where: { tripId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    createAssessment: (db, data) => db.tripCommissionAssessment.create({ data }),
    findAssessment: (db, id, tripId) => db.tripCommissionAssessment.findFirst({ where: { id, tripId } }),
    latestAssessment: (db, tripId) => db.tripCommissionAssessment.findFirst({ where: { tripId }, orderBy: [{ evaluatedAt: 'desc' }, { id: 'desc' }] }),
    assessments: (db, tripId) => db.tripCommissionAssessment.findMany({ where: { tripId }, orderBy: [{ evaluatedAt: 'asc' }, { id: 'asc' }] }),
    createAcknowledgement: (db, data) => db.tripCommissionAcknowledgement.create({ data }),
    acknowledgements: (db, tripId) => db.tripCommissionAcknowledgement.findMany({ where: { tripId }, orderBy: { acknowledgedAt: 'asc' } }),
  };
}
