import { z } from 'zod';
import { RESOURCE_NAMES } from './master-data.resources.js';

export const MASTER_DATA_EVENTS = Object.freeze({ itemChanged: 'masterdata.item_changed' });

export function registerMasterDataEvents(registry) {
  registry.define({
    type: MASTER_DATA_EVENTS.itemChanged,
    version: 1,
    payload: z.object({ resource: z.enum(RESOURCE_NAMES), itemId: z.string().max(64), change: z.enum(['created', 'updated']) }).strict(),
  });
}
