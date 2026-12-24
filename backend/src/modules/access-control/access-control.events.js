import { z } from 'zod';

export const ACCESS_EVENTS = Object.freeze({ roleAssigned: 'access.role_assigned', roleRevoked: 'access.role_revoked' });

const payload = z.object({ userId: z.string().max(64), roleCode: z.string().max(50) }).strict();

export function registerAccessControlEvents(registry) {
  registry.define({ type: ACCESS_EVENTS.roleAssigned, version: 1, payload });
  registry.define({ type: ACCESS_EVENTS.roleRevoked, version: 1, payload });
}
