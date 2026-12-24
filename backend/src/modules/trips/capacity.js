import { ApiError } from '../../utils/ApiError.js';
import { toUnits, fromUnits, SCALE, INT_DIGITS } from './money.js';

/**
 * Transactional capacity primitives (R-45, R-46) for Phase 05 final booking confirmation. NOT exposed over HTTP
 * and NOT called by any Phase 04 endpoint (no bookings, holds or reservations exist yet).
 *
 * Every allocation is ONE conditional UPDATE whose WHERE clause carries the whole invariant
 * (allocated + n <= max, trip PUBLISHED, service ACTIVE); 0 affected rows = refused, nothing changed. Both cargo
 * limits (weight AND parcels) are checked in the same statement. Weight uses exact DECIMAL arithmetic in MySQL
 * (the value is passed as a canonical decimal string). CHECK constraints are the last line of defence.
 *
 * Callers must run inside the booking-confirmation transaction (with the booking row write and the outbox
 * event), after locking the trip row (lock order: trip -> trip_service -> capacity). A rollback undoes the
 * allocation. Releasing capacity depends on the cancellation policy (DEC-B5) and is intentionally absent.
 */
const insufficient = (details) => new ApiError(409, 'Not enough remaining capacity on this trip', { code: 'INSUFFICIENT_CAPACITY', details });

export function positiveSeats(n) {
  if (!Number.isSafeInteger(n) || n < 1) throw ApiError.validation([{ path: 'seats', message: 'must be a positive integer' }]);
  return n;
}

export function createCapacityPrimitives() {
  return {
    async allocateSeats(tx, { tripServiceId, seats }) {
      positiveSeats(seats);
      const n = await tx.$executeRaw`
        UPDATE trip_seat_capacity c
          JOIN trip_services s ON s.id = c.trip_service_id
          JOIN trips t ON t.id = s.trip_id
           SET c.allocated_seats = c.allocated_seats + ${seats}, c.version = c.version + 1, c.updated_at = UTC_TIMESTAMP(3)
         WHERE c.trip_service_id = ${tripServiceId}
           AND c.allocated_seats + ${seats} <= c.max_seats
           AND s.status = 'ACTIVE' AND t.status = 'PUBLISHED'`;
      if (n !== 1) throw insufficient([{ tripServiceId, requestedSeats: seats }]);
      const row = await tx.tripSeatCapacity.findUnique({ where: { tripServiceId } });
      return { tripServiceId, allocatedSeats: row.allocatedSeats, remainingSeats: row.maxSeats - row.allocatedSeats };
    },

    async allocateCargo(tx, { tripServiceId, weightKg, parcels }) {
      let w;
      try {
        w = toUnits(weightKg, SCALE.quantity, INT_DIGITS.quantity);
      } catch (err) {
        throw ApiError.validation([{ path: 'weightKg', message: err.message }]);
      }
      if (w <= 0n) throw ApiError.validation([{ path: 'weightKg', message: 'must be positive' }]);
      if (!Number.isSafeInteger(parcels) || parcels < 1) throw ApiError.validation([{ path: 'parcels', message: 'must be a positive integer' }]);
      const weight = fromUnits(w, SCALE.quantity);
      const n = await tx.$executeRaw`
        UPDATE trip_cargo_capacity c
          JOIN trip_services s ON s.id = c.trip_service_id
          JOIN trips t ON t.id = s.trip_id
           SET c.allocated_weight_kg = c.allocated_weight_kg + CAST(${weight} AS DECIMAL(10,3)),
               c.allocated_parcels = c.allocated_parcels + ${parcels},
               c.version = c.version + 1, c.updated_at = UTC_TIMESTAMP(3)
         WHERE c.trip_service_id = ${tripServiceId}
           AND c.allocated_weight_kg + CAST(${weight} AS DECIMAL(10,3)) <= c.max_weight_kg
           AND c.allocated_parcels + ${parcels} <= c.max_parcels
           AND s.status = 'ACTIVE' AND t.status = 'PUBLISHED'`;
      if (n !== 1) throw insufficient([{ tripServiceId, requestedWeightKg: weight, requestedParcels: parcels }]);
      const row = await tx.tripCargoCapacity.findUnique({ where: { tripServiceId } });
      return {
        tripServiceId,
        allocatedWeightKg: row.allocatedWeightKg.toFixed(3),
        allocatedParcels: row.allocatedParcels,
        remainingWeightKg: fromUnits(toUnits(row.maxWeightKg, 3) - toUnits(row.allocatedWeightKg, 3), 3),
        remainingParcels: row.maxParcels - row.allocatedParcels,
      };
    },
  };
}
