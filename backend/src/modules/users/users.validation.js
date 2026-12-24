import { z } from 'zod';
import { paginationSchema } from '../../utils/pagination.js';

/** Person/display name: trimmed, 2-160 chars, no control/format characters or angle brackets. */
export const fullName = z.string().trim().min(2).max(160).regex(/^[^\p{C}<>]+$/u, 'contains invalid characters');

/** Email: NFKC + lower-case + trimmed. Customer email stays OPTIONAL until DEC-17 is decided. */
export const email = z
  .string()
  .trim()
  .max(254)
  .transform((v) => v.normalize('NFKC').toLowerCase())
  .pipe(z.email());

export const updateCustomerProfileBody = z.object({ fullName: fullName.optional(), email: email.nullable().optional() }).strict()
  .refine((v) => Object.keys(v).length > 0, 'nothing to update');
export const updateCaptainProfileBody = z.object({ fullName: fullName.optional() }).strict()
  .refine((v) => Object.keys(v).length > 0, 'nothing to update');

export const listUsersQuery = paginationSchema.extend({
  type: z.enum(['customer', 'captain', 'admin']),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']).optional(),
  q: z.string().trim().min(2).max(80).optional(),
});

export const userIdParams = z.object({ id: z.uuid() });

export const changeStatusBody = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']),
  reason: z.string().trim().min(3).max(500).regex(/^[^\p{Cc}]+$/u),
}).strict();
