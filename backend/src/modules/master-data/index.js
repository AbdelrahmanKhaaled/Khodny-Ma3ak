// Public interface of the master-data module.
export { createMasterDataService } from './master-data.service.js';
export { createPublicMasterDataRouter, createAdminMasterDataRouter } from './master-data.routes.js';
export { registerMasterDataEvents, MASTER_DATA_EVENTS } from './master-data.events.js';
export { RESOURCES as MASTER_DATA_RESOURCES, RESOURCE_NAMES as MASTER_DATA_RESOURCE_NAMES } from './master-data.resources.js';
export { masterDataSwagger } from './master-data.swagger.js';
