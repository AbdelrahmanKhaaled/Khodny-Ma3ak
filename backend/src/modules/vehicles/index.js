// Public interface of the vehicles module.
export { createVehiclesService, registerVehicleEvents, VEHICLE_EVENTS } from './vehicles.service.js';
export { createCaptainVehiclesRouter } from './vehicles.routes.js';
export { normalizePlate } from './vehicles.validation.js';
