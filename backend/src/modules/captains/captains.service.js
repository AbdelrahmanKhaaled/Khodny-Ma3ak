import { ApiError } from '../../utils/ApiError.js';
import { createCaptainsRepository } from './captains.repository.js';
import { CAPTAIN_EVENTS } from './captains.events.js';

/** Approved rule: passenger rides require a registered vehicle (SRS FR-AUTH-009, FR-TRV-002/003). */
export const RIDE_SERVICE_CODE = 'PASSENGER_RIDE';

/**
 * Captain onboarding: selected services and transport methods, onboarding progress, compatibility matrix.
 * The captain identity always comes from the authenticated session (users.getCaptainByUserId).
 * Selections can be saved incrementally and resumed; they are frozen while a captain verification request
 * is open (the reviewer must see a stable picture).
 */
export function createCaptainsService({ users, masterData, vehicles, verification, audit, bus }) {
  const repo = createCaptainsRepository();

  async function requireCaptain(db, userId) {
    const captain = await users.getCaptainByUserId(db, userId);
    if (!captain) throw new ApiError(403, 'A captain profile is required', { code: 'NOT_A_CAPTAIN' });
    return captain;
  }

  async function selections(db, captainId) {
    const [svc, tm] = await Promise.all([repo.activeServices(db, captainId), repo.activeTransportMethods(db, captainId)]);
    const [services, transportMethods] = await Promise.all([
      svc.length ? masterData.findManyByIds(db, 'services', svc.map((s) => s.serviceId)) : [],
      tm.length ? masterData.findManyByIds(db, 'transport-methods', tm.map((t) => t.transportMethodId)) : [],
    ]);
    return {
      services: services.map((s) => ({ id: s.id, code: s.code, isActive: s.isActive })),
      transportMethods: transportMethods.map((t) => ({ id: t.id, code: t.code, requiresVehicle: t.requiresVehicle, isActive: t.isActive })),
    };
  }

  async function resolveCodes(db, resource, codes) {
    const unique = [...new Set(codes)];
    const rows = await masterData.findByCodes(db, resource, unique);
    const missing = unique.filter((c) => !rows.some((r) => r.code === c && r.isActive));
    if (missing.length) throw ApiError.validation(missing.map((c) => ({ path: resource, message: `unknown or inactive code ${c}` })));
    return rows;
  }

  async function replaceSelection(tx, userId, kind, codes, ctx) {
    const captain = await requireCaptain(tx, userId);
    const locked = await users.lockCaptain(tx, captain.id);
    if (locked.verificationStatus === 'UNDER_REVIEW') throw new ApiError(409, 'Selections cannot change while verification is in progress', { code: 'VERIFICATION_IN_PROGRESS' });
    const resource = kind === 'services' ? 'services' : 'transport-methods';
    const rows = await resolveCodes(tx, resource, codes);
    if (kind === 'services') await repo.replaceServices(tx, captain.id, rows.map((r) => r.id));
    else await repo.replaceTransportMethods(tx, captain.id, rows.map((r) => r.id));
    const sorted = rows.map((r) => r.code).sort();
    await audit.record(tx, { action: `captain.${kind}_updated`, resourceType: 'captain', resourceId: captain.id, metadata: { codes: sorted } }, ctx);
    await bus.publish(tx, { type: CAPTAIN_EVENTS.selectionsChanged, aggregate: { type: 'captain', id: captain.id }, correlationId: ctx.correlationId, payload: { captainId: captain.id, kind, codes: sorted } });
    return selections(tx, captain.id);
  }

  return {
    RIDE_SERVICE_CODE,
    requireCaptain,
    selections,
    setServices: (tx, userId, codes, ctx) => replaceSelection(tx, userId, 'services', codes, ctx),
    setTransportMethods: (tx, userId, codes, ctx) => replaceSelection(tx, userId, 'transport_methods', codes, ctx),
    vehicleRequiredForOnboarding: (sel) => sel.services.some((s) => s.code === RIDE_SERVICE_CODE),

    /** Resumable onboarding progress (FR-AUTH-006..009). Read-only; never changes state. */
    async onboarding(db, userId) {
      const captain = await requireCaptain(db, userId);
      const sel = await selections(db, captain.id);
      const activeVehicles = (await vehicles.listForCaptain(db, captain.id)).filter((v) => v.status === 'ACTIVE');
      const vehicleRequired = this.vehicleRequiredForOnboarding(sel);
      const docs = await verification.readiness(db, { captainId: captain.id, subject: 'CAPTAIN' });
      const open = await verification.openRequestFor(db, captain.id);
      const steps = {
        profile: { complete: Boolean(captain.fullName) },
        services: { complete: sel.services.length > 0, selected: sel.services.map((s) => s.code) },
        transportMethods: { complete: sel.transportMethods.length > 0, selected: sel.transportMethods.map((t) => t.code) },
        vehicle: { required: vehicleRequired, complete: !vehicleRequired || activeVehicles.length > 0, activeVehicles: activeVehicles.length },
        documents: docs,
      };
      const blockers = [
        !steps.profile.complete && 'PROFILE_INCOMPLETE',
        !steps.services.complete && 'SERVICES_NOT_SELECTED',
        !steps.transportMethods.complete && 'TRANSPORT_METHODS_NOT_SELECTED',
        !steps.vehicle.complete && 'VEHICLE_REQUIRED',
        !docs.policyConfigured && 'DOCUMENT_POLICY_MISSING',
        docs.policyConfigured && !docs.complete && 'DOCUMENTS_INCOMPLETE',
        open && 'VERIFICATION_ALREADY_OPEN',
        !['NEW', 'NEEDS_COMPLETION'].includes(captain.verificationStatus) && !open && `STATUS_${captain.verificationStatus}`,
      ].filter(Boolean);
      return { captainId: captain.id, verificationStatus: captain.verificationStatus, steps, canSubmit: blockers.length === 0, blockers };
    },

    // ---------------------------------------- compatibility (DEC-20) ----------------------------------------
    async listCompatibility(db) {
      const rows = await repo.listCompatibility(db);
      const [tms, svcs] = await Promise.all([
        masterData.findManyByIds(db, 'transport-methods', rows.map((r) => r.transportMethodId)),
        masterData.findManyByIds(db, 'services', rows.map((r) => r.serviceId)),
      ]);
      return rows.map((r) => ({ transportMethodCode: tms.find((t) => t.id === r.transportMethodId)?.code, serviceCode: svcs.find((s) => s.id === r.serviceId)?.code, isActive: r.isActive }));
    },
    async setCompatibility(tx, transportMethodCode, serviceCode, isActive, ctx) {
      const [tm] = await masterData.findByCodes(tx, 'transport-methods', [transportMethodCode]);
      const [svc] = await masterData.findByCodes(tx, 'services', [serviceCode]);
      if (!tm || !svc) throw ApiError.notFound('Unknown transport method or service');
      if (isActive && svc.code === RIDE_SERVICE_CODE && !tm.requiresVehicle) {
        throw new ApiError(422, 'Passenger rides require a transport method with a registered vehicle (approved rule)', { code: 'RIDES_REQUIRE_VEHICLE' });
      }
      const before = await repo.findCompatibility(tx, tm.id, svc.id);
      await repo.upsertCompatibility(tx, tm.id, svc.id, isActive);
      if (before?.isActive !== isActive) {
        await audit.record(tx, { action: 'masterdata.compatibility_changed', resourceType: 'transport_method_service', resourceId: `${tm.code}:${svc.code}`, metadata: { from: before?.isActive ?? null, to: isActive } }, ctx);
        await bus.publish(tx, { type: CAPTAIN_EVENTS.compatibilityChanged, aggregate: { type: 'transport_method', id: tm.id }, correlationId: ctx.correlationId, payload: { transportMethodCode: tm.code, serviceCode: svc.code, isActive } });
      }
      return { transportMethodCode: tm.code, serviceCode: svc.code, isActive, changed: before?.isActive !== isActive };
    },
    isCompatible: async (db, transportMethodId, serviceId) => Boolean((await repo.findCompatibility(db, transportMethodId, serviceId))?.isActive),
    /** Trip publication: SHARE-lock the compatibility rows so a concurrent deactivation waits for the commit. */
    shareLockCompatibility: (tx, transportMethodId, serviceIds) => repo.shareLockCompatibility(tx, transportMethodId, serviceIds),
  };
}
