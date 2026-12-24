// Public interface of the access-control module.
export { createAccessControlService } from './access-control.service.js';
export { createAccessControlRouter } from './access-control.routes.js';
export { registerAccessControlEvents, ACCESS_EVENTS } from './access-control.events.js';
export { PERMISSIONS, ROLES, ALL_PERMISSION_CODES, SUPER_ADMIN } from './access-control.catalog.js';
export { accessControlSwagger } from './access-control.swagger.js';
