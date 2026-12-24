import { requireAuth, requireApp } from '../middlewares/auth.middleware.js';
import { createEventRegistry } from '../infrastructure/events/event.registry.js';
import { createEventBus } from '../infrastructure/events/event-bus.js';
import { createOutboxRepository } from '../infrastructure/events/outbox.repository.js';
import { createProcessedEventRepository } from '../infrastructure/events/processed-event.repository.js';
import { createIdempotencyService } from '../infrastructure/idempotency/idempotency.service.js';
import { createSmsSender } from '../infrastructure/sms/sms.js';
import { createAuditService, createAuditRouter, auditSwagger } from '../modules/audit/index.js';
import { createAccessControlService, createAccessControlRouter, accessControlSwagger } from '../modules/access-control/index.js';
import { createUsersService, createMeRouter, createAdminUsersRouter, usersSwagger } from '../modules/users/index.js';
import { createAuthModule, createAuthRouter, createMySecurityRouter, createHasher, authSwagger } from '../modules/auth/index.js';
import { createMasterDataService, createPublicMasterDataRouter, createAdminMasterDataRouter, masterDataSwagger } from '../modules/master-data/index.js';
import { createVehiclesService, createCaptainVehiclesRouter } from '../modules/vehicles/index.js';
import { createDocumentsModule, createCaptainDocumentsRouter, createAdminDocumentsRouter } from '../modules/documents/index.js';
import { createVerificationService, createCaptainVerificationRouter, createAdminVerificationRouter } from '../modules/verification/index.js';
import { createCaptainsService, createEligibilityService, createCaptainRouter, createAdminCaptainsRouter, captainsSwagger } from '../modules/captains/index.js';
import { createTermsService, createTermsRouter, createAdminTermsRouter } from '../modules/terms/index.js';
import { createTripsService, createCaptainTripsRouter, createAdminTripsRouter, createCapacityPrimitives, createDisabledPublicationPolicy, tripsSwagger } from '../modules/trips/index.js';
import { eventModules } from '../workers/modules.js';

/**
 * Composition root for the API process. Modules receive each other's PUBLIC services by injection
 * (never repositories). Event contracts are registered once and shared with the worker (workers/modules.js).
 */
export function buildApi({ env, logger, prisma, rateLimitStore, sms, storage, publicationPolicy }) {
  const registry = createEventRegistry();
  for (const m of eventModules) m.registerEvents?.(registry);
  const bus = createEventBus({ registry, outbox: createOutboxRepository(), processed: createProcessedEventRepository(), prisma, logger });
  const idempotency = createIdempotencyService({ prisma, env, logger });
  const hasher = createHasher(env.AUTH_HMAC_SECRET);
  const audit = createAuditService({ hasher, logger });

  // users <-> auth: users needs session revocation (suspension), auth needs users. Late-bound reference.
  let sessionsRef;
  const sessionsProxy = { revokeAllForUser: (...args) => sessionsRef.revokeAllForUser(...args) };
  let usersRef;
  const usersProxy = { getAccountSummary: (...args) => usersRef.getAccountSummary(...args) };

  const accessControl = createAccessControlService({ users: usersProxy, audit, bus });
  const users = createUsersService({ audit, bus, sessions: sessionsProxy, accessControl });
  usersRef = users;
  const { sessions, auth } = createAuthModule({ env, prisma, users, accessControl, audit, sms: sms ?? createSmsSender(env, logger), rateLimitStore, logger });
  sessionsRef = sessions;
  const masterData = createMasterDataService({ audit, bus });

  // Phase 03b. documents <-> verification and captains <-> verification are late-bound (public services only).
  let verificationRef;
  const verificationProxy = {
    hasOpenRequest: (...a) => verificationRef.hasOpenRequest(...a),
    readiness: (...a) => verificationRef.readiness(...a),
    openRequestFor: (...a) => verificationRef.openRequestFor(...a),
  };
  const vehicles = createVehiclesService({ users, masterData, audit, bus });
  const captains = createCaptainsService({ users, masterData, vehicles, verification: verificationProxy, audit, bus });
  const { documents, storage: privateStorage } = createDocumentsModule({ env, users, vehicles, verificationGuard: verificationProxy, audit, bus, storage });
  const verification = createVerificationService({ users, vehicles, documents, captains, audit, bus });
  verificationRef = verification;
  const eligibility = createEligibilityService({ users, captains, masterData, vehicles, verification });

  // Phase 04. The financial publication policy is a port: until Phase 07 the only production adapter is 'disabled'
  // (publication fails closed). Test-only adapters are refused outside NODE_ENV=test.
  const policy = publicationPolicy ?? createDisabledPublicationPolicy();
  if (policy.testOnly && !env.isTest) throw new Error('test-only publication policy adapters are allowed only with NODE_ENV=test');
  const terms = createTermsService({ audit, bus });
  const trips = createTripsService({ env, users, captains, masterData, vehicles, eligibility, terms, publicationPolicy: policy, audit, bus });
  const capacity = createCapacityPrimitives();

  const authenticate = requireAuth((token) => sessions.verifyAccessToken(token));
  const requireAdmin = requireApp('admin');
  const deps = { env, logger, prisma, idempotency, authenticate, requireAdmin, rateLimitStore };

  function mountRoutes(app) {
    app.use('/api/v1/auth', createAuthRouter({ ...deps, auth }));
    app.use('/api/v1/me', createMeRouter({ ...deps, users, accessControl }));
    app.use('/api/v1/me', createMySecurityRouter({ ...deps, sessions, auth }));
    app.use('/api/v1/master-data', createPublicMasterDataRouter({ ...deps, masterData }));
    app.use('/api/v1/admin', createAdminUsersRouter({ ...deps, users }));
    app.use('/api/v1/admin', createAccessControlRouter({ ...deps, accessControl }));
    app.use('/api/v1/admin', createAdminMasterDataRouter({ ...deps, masterData }));
    app.use('/api/v1/admin', createAuditRouter({ ...deps, audit }));
    // Phase 03b
    app.use('/api/v1/captain', createCaptainRouter({ ...deps, captains, eligibility }));
    app.use('/api/v1/captain', createCaptainVehiclesRouter({ ...deps, vehicles }));
    app.use('/api/v1/captain', createCaptainDocumentsRouter({ ...deps, documents }));
    app.use('/api/v1/captain', createCaptainVerificationRouter({ ...deps, verification }));
    app.use('/api/v1/admin', createAdminVerificationRouter({ ...deps, verification, masterData, documents }));
    app.use('/api/v1/admin', createAdminDocumentsRouter({ ...deps, documents }));
    app.use('/api/v1/admin', createAdminCaptainsRouter({ ...deps, captains, eligibility }));
    // Phase 04
    app.use('/api/v1/captain', createCaptainTripsRouter({ ...deps, trips }));
    app.use('/api/v1/admin', createAdminTripsRouter({ ...deps, trips }));
    app.use('/api/v1/terms', createTermsRouter({ ...deps, terms }));
    app.use('/api/v1/admin', createAdminTermsRouter({ ...deps, terms }));
  }

  return {
    mountRoutes,
    docs: { modules: [authSwagger, usersSwagger, accessControlSwagger, masterDataSwagger, auditSwagger, captainsSwagger, tripsSwagger] },
    services: { auth, sessions, users, accessControl, masterData, audit, idempotency, bus, registry, vehicles, captains, documents, verification, eligibility, storage: privateStorage, terms, trips, capacity, publicationPolicy: policy },
  };
}
