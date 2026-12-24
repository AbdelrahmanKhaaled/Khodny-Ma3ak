import { z } from 'zod';

/**
 * Plate normalisation for duplicate detection: NFKC, Arabic-Indic digits -> ASCII, upper-case, separators
 * (spaces, hyphens, dots, underscores, slashes) removed. Arabic and Latin letters are kept (Egyptian plates mix
 * Arabic letters and digits). Display value keeps the captain's spacing.
 */
export function normalizePlate(raw) {
  if (typeof raw !== 'string') return null;
  const v = raw
    .normalize('NFKC')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\s\-._/\\]+/g, '')
    .toUpperCase();
  return /^[\p{L}\p{N}]{2,15}$/u.test(v) ? v : null;
}

const plate = z.string().trim().min(2).max(40).refine((v) => normalizePlate(v) !== null, 'invalid plate number')
  .transform((v) => v.replace(/\s+/g, ' '));
const code = z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/);
const model = z.string().trim().min(2).max(100).regex(/^[^\p{C}<>]+$/u);
const seats = z.number().int().min(1).max(60);
const cargo = z.number().positive().max(100000).refine((v) => Math.round(v * 1000) === v * 1000, 'max 3 decimals');

export const createVehicleBody = z.object({ vehicleTypeCode: code, plateNumber: plate, model, seats, cargoCapacityKg: cargo.optional() }).strict();
export const updateVehicleBody = z.object({
  expectedVersion: z.number().int().min(1),
  vehicleTypeCode: code.optional(),
  plateNumber: plate.optional(),
  model: model.optional(),
  seats: seats.optional(),
  cargoCapacityKg: cargo.nullable().optional(),
}).strict().refine((v) => Object.keys(v).length > 1, 'nothing to update');
export const archiveVehicleBody = z.object({ expectedVersion: z.number().int().min(1) }).strict();
export const vehicleIdParams = z.object({ id: z.uuid() });
