import { RIDE_SERVICE_CODE } from './captains.service.js';

/**
 * Reusable captain service-eligibility check (for future trip publication and service operations).
 * FAIL CLOSED: a missing policy (document requirements, compatibility) is a reason, never a pass.
 * NOT included (later phases): debt limit, subscriptions, commissions, any financial rule.
 *
 * Stable reason codes:
 *   ACCOUNT_NOT_ACTIVE, NOT_A_CAPTAIN, CAPTAIN_NOT_VERIFIED,
 *   SERVICE_UNKNOWN, SERVICE_INACTIVE, SERVICE_NOT_SELECTED,
 *   TRANSPORT_METHOD_REQUIRED, TRANSPORT_METHOD_UNKNOWN, TRANSPORT_METHOD_INACTIVE, TRANSPORT_METHOD_NOT_SELECTED,
 *   COMPATIBILITY_NOT_CONFIGURED, RIDES_REQUIRE_VEHICLE_TRANSPORT,
 *   VEHICLE_REQUIRED, VEHICLE_NOT_FOUND, VEHICLE_INACTIVE, VEHICLE_TYPE_INACTIVE, VEHICLE_NOT_VERIFIED,
 *   DOCUMENT_POLICY_MISSING, DOCUMENT_MISSING, DOCUMENT_NOT_ACCEPTED, DOCUMENT_EXPIRED, DOCUMENT_EXPIRY_MISSING
 * Document reasons carry { subject: 'CAPTAIN'|'VEHICLE', group, documentType?, slot? }.
 */
export function createEligibilityService({ users, captains, masterData, vehicles, verification }) {
  return {
    async evaluate(db, userId, { serviceCode, transportMethodCode, vehicleId } = {}) {
      const reasons = [];
      const add = (code, extra = {}) => reasons.push({ code, ...extra });
      const result = () => ({ eligible: reasons.length === 0, reasons, evaluatedAt: new Date().toISOString(), context: { serviceCode: serviceCode ?? null, transportMethodCode: transportMethodCode ?? null, vehicleId: vehicleId ?? null } });

      const captain = await users.getCaptainByUserId(db, userId);
      if (!captain) {
        add('NOT_A_CAPTAIN');
        return result();
      }
      if (captain.user.status !== 'ACTIVE') add('ACCOUNT_NOT_ACTIVE');
      if (captain.verificationStatus !== 'VERIFIED') add('CAPTAIN_NOT_VERIFIED', { status: captain.verificationStatus });

      const sel = await captains.selections(db, captain.id);
      const [service] = serviceCode ? await masterData.findByCodes(db, 'services', [serviceCode]) : [];
      if (!service) add('SERVICE_UNKNOWN');
      else {
        if (!service.isActive) add('SERVICE_INACTIVE');
        if (!sel.services.some((s) => s.id === service.id)) add('SERVICE_NOT_SELECTED');
      }

      let tm;
      if (!transportMethodCode) add('TRANSPORT_METHOD_REQUIRED');
      else {
        [tm] = await masterData.findByCodes(db, 'transport-methods', [transportMethodCode]);
        if (!tm) add('TRANSPORT_METHOD_UNKNOWN');
        else {
          if (!tm.isActive) add('TRANSPORT_METHOD_INACTIVE');
          if (!sel.transportMethods.some((t) => t.id === tm.id)) add('TRANSPORT_METHOD_NOT_SELECTED');
        }
      }
      if (service && tm) {
        if (!(await captains.isCompatible(db, tm.id, service.id))) add('COMPATIBILITY_NOT_CONFIGURED');
        if (service.code === RIDE_SERVICE_CODE && !tm.requiresVehicle) add('RIDES_REQUIRE_VEHICLE_TRANSPORT');
      }

      const vehicleNeeded = Boolean(tm?.requiresVehicle || service?.code === RIDE_SERVICE_CODE);
      if (vehicleNeeded) {
        const vehicle = vehicleId ? await vehicles.findById(db, vehicleId) : null;
        if (!vehicleId) add('VEHICLE_REQUIRED');
        else if (!vehicle || vehicle.captainId !== captain.id) add('VEHICLE_NOT_FOUND');
        else {
          if (vehicle.status !== 'ACTIVE') add('VEHICLE_INACTIVE');
          const [type] = await masterData.findManyByIds(db, 'vehicle-types', [vehicle.vehicleTypeId]);
          if (!type?.isActive) add('VEHICLE_TYPE_INACTIVE');
          if (vehicle.verificationStatus !== 'VERIFIED') add('VEHICLE_NOT_VERIFIED', { status: vehicle.verificationStatus });
          const vdocs = await verification.evaluate(db, { captainId: captain.id, subject: 'VEHICLE', vehicleId: vehicle.id, mode: 'eligibility' });
          if (!vdocs.policyConfigured) add('DOCUMENT_POLICY_MISSING', { subject: 'VEHICLE' });
          for (const i of vdocs.issues) add(i.code, { subject: 'VEHICLE', ...i.detail });
        }
      }

      const cdocs = await verification.evaluate(db, { captainId: captain.id, subject: 'CAPTAIN', mode: 'eligibility' });
      if (!cdocs.policyConfigured) add('DOCUMENT_POLICY_MISSING', { subject: 'CAPTAIN' });
      for (const i of cdocs.issues) add(i.code, { subject: 'CAPTAIN', ...i.detail });
      return result();
    },
  };
}
