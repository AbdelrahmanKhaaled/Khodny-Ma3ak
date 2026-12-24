import { registerUserEvents } from '../modules/users/users.events.js';
import { registerAccessControlEvents } from '../modules/access-control/access-control.events.js';
import { registerMasterDataEvents } from '../modules/master-data/master-data.events.js';
import { registerCaptainEvents } from '../modules/captains/captains.events.js';
import { registerVehicleEvents } from '../modules/vehicles/vehicles.service.js';
import { registerDocumentEvents } from '../modules/documents/documents.service.js';
import { registerVerificationEvents } from '../modules/verification/verification.service.js';
import { registerTripEvents } from '../modules/trips/trips.events.js';
import { registerTermsEvents } from '../modules/terms/terms.service.js';

/**
 * Extension point: business modules that own domain events and/or react to them.
 * Each entry: { name, registerEvents(registry), registerConsumers(bus) }
 * Phase 03/03b/04 register event CONTRACTS (so the worker can validate what the API publishes) and no consumers:
 * nothing reacts to these events yet (no SMS/FCM/email in these phases). Consumers arrive with their modules.
 */
export const eventModules = [
  { name: 'users', registerEvents: registerUserEvents },
  { name: 'access-control', registerEvents: registerAccessControlEvents },
  { name: 'master-data', registerEvents: registerMasterDataEvents },
  { name: 'captains', registerEvents: registerCaptainEvents },
  { name: 'vehicles', registerEvents: registerVehicleEvents },
  { name: 'documents', registerEvents: registerDocumentEvents },
  { name: 'verification', registerEvents: registerVerificationEvents },
  { name: 'trips', registerEvents: registerTripEvents },
  { name: 'terms', registerEvents: registerTermsEvents },
];
