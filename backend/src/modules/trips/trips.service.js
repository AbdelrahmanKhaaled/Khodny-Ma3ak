import { createHash, randomBytes } from 'node:crypto';
import { ApiError } from '../../utils/ApiError.js';
import { createTripsRepository } from './trips.repository.js';
import { TRIP_EVENTS } from './trips.events.js';
import { loadFinancialFacts, decideCommission } from './publication-policy.js';
import { toUnits, fromUnits, SCALE, INT_DIGITS, remainingFullPrice, DecimalFormatError } from './money.js';

/** The three approved services and the capacity each one consumes (R-40). */
export const SERVICE_CAPACITY = Object.freeze({ PASSENGER_RIDE: 'SEAT', LOCAL_SHIPPING: 'CARGO', INTERNATIONAL_SHIPPING: 'CARGO' });
const PRICING_UNIT = Object.freeze({ SEAT: 'SEAT', CARGO: 'KG' });
/** Definitions of the two shipping services: local = within one country, international = across countries. */
const ROUTE_SCOPE = Object.freeze({ LOCAL_SHIPPING: 'DOMESTIC', INTERNATIONAL_SHIPPING: 'INTERNATIONAL' });
const RIDE = 'PASSENGER_RIDE';

/** 422 with a stable code (VALIDATION_ERROR when no specific code applies). */
const invalid = (path, message, code) => (code ? new ApiError(422, message, { code, details: [{ path, message }] }) : ApiError.validation([{ path, message }]));
const conflict = (code, message, details) => new ApiError(409, message, { code, details });
const iso = (d) => (d ? new Date(d).toISOString() : null);
const REF_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const newReference = () => `TR-${[...randomBytes(8)].map((b) => REF_ALPHABET[b % 32]).join('')}`;

function decimal(value, scale, intDigits, path, { positive = true } = {}) {
  try {
    const u = toUnits(value, scale, intDigits);
    if (positive && u <= 0n) throw new DecimalFormatError('must be greater than zero');
    return fromUnits(u, scale);
  } catch (err) {
    if (err instanceof DecimalFormatError) throw invalid(path, err.message);
    throw err;
  }
}

/** Canonical, validated offer (capacity + pricing) of one service. Amounts stay decimal STRINGS. */
function normalizeOffer(svc, kind, env, idx) {
  const p = `services.${idx}`;
  return { capacity: normalizeCapacity(svc.capacity, kind, `${p}.capacity`), pricing: normalizePricing(svc.pricing, env, `${p}.pricing`) };
}

function normalizeCapacity(cap = {}, kind, p) {
  let capacity;
  if (kind === 'SEAT') {
    if (cap.maxWeightKg !== undefined || cap.maxParcels !== undefined) throw invalid(p, 'passenger rides use seats only', 'CAPACITY_KIND_MISMATCH');
    if (!Number.isSafeInteger(cap.seats) || cap.seats < 1 || cap.seats > 999) throw invalid(`${p}.seats`, 'an integer between 1 and 999');
    capacity = { maxSeats: cap.seats };
  } else {
    if (cap.seats !== undefined) throw invalid(p, 'shipping uses weight and parcels only', 'CAPACITY_KIND_MISMATCH');
    if (cap.maxWeightKg === undefined || cap.maxParcels === undefined) throw invalid(p, 'both maxWeightKg and maxParcels are required (R-41)', 'CARGO_LIMITS_REQUIRED');
    if (!Number.isSafeInteger(cap.maxParcels) || cap.maxParcels < 1 || cap.maxParcels > 9999) throw invalid(`${p}.maxParcels`, 'an integer between 1 and 9999');
    capacity = { maxWeightKg: decimal(cap.maxWeightKg, SCALE.quantity, INT_DIGITS.quantity, `${p}.maxWeightKg`), maxParcels: cap.maxParcels };
  }
  return capacity;
}

const absent = (v) => v === undefined || v === null;

function normalizePricing(pr = {}, env, path) {
  const currency = pr.currency ?? env.DEFAULT_CURRENCY;
  if (!env.SUPPORTED_CURRENCIES.includes(currency)) throw invalid(`${path}.currency`, `supported: ${env.SUPPORTED_CURRENCIES.join(', ')}`, 'CURRENCY_NOT_SUPPORTED');
  if (absent(pr.unitPrice) && absent(pr.fullCapacityPrice)) throw invalid(path, 'set unitPrice, fullCapacityPrice or both', 'PRICING_MISSING');
  return {
    currency,
    unitPrice: absent(pr.unitPrice) ? null : decimal(pr.unitPrice, SCALE.unitPrice, INT_DIGITS.unitPrice, `${path}.unitPrice`),
    fullCapacityPrice: absent(pr.fullCapacityPrice) ? null : decimal(pr.fullCapacityPrice, SCALE.money, INT_DIGITS.money, `${path}.fullCapacityPrice`),
  };
}

/** Remaining capacity of a trip service as a canonical quantity string (seats or kg) plus the full view. */
function capacityState(ts) {
  if (ts.capacityKind === 'SEAT') {
    const c = ts.seatCapacity[0];
    return { remainingQty: fromUnits(BigInt(c.maxSeats - c.allocatedSeats) * 1000n, 3), allocated: c.allocatedSeats > 0, view: { maxSeats: c.maxSeats, allocatedSeats: c.allocatedSeats, remainingSeats: c.maxSeats - c.allocatedSeats } };
  }
  const c = ts.cargoCapacity[0];
  const rem = toUnits(c.maxWeightKg, 3) - toUnits(c.allocatedWeightKg, 3);
  return {
    remainingQty: fromUnits(rem, 3),
    allocated: toUnits(c.allocatedWeightKg, 3) > 0n || c.allocatedParcels > 0,
    view: {
      maxWeightKg: c.maxWeightKg.toFixed(3), allocatedWeightKg: c.allocatedWeightKg.toFixed(3), remainingWeightKg: fromUnits(rem, 3),
      maxParcels: c.maxParcels, allocatedParcels: c.allocatedParcels, remainingParcels: c.maxParcels - c.allocatedParcels,
    },
  };
}

function priceView(pv, remainingQty) {
  if (!pv) return null;
  const baselineQty = pv.baselineCapacityQty.toFixed(3);
  let remaining = null;
  if (pv.baselineFullPrice !== null && remainingQty !== undefined && toUnits(remainingQty, 3) <= toUnits(baselineQty, 3)) {
    remaining = remainingFullPrice({ baselineFullPrice: pv.baselineFullPrice.toFixed(2), baselineQty, remainingQty });
  }
  return {
    version: pv.version, reason: pv.reason, currency: pv.currency, pricingUnit: pv.pricingUnit,
    unitPrice: pv.unitPrice === null ? null : pv.unitPrice.toFixed(4),
    baselineFullPrice: pv.baselineFullPrice === null ? null : pv.baselineFullPrice.toFixed(2),
    baselineCapacityQty: baselineQty,
    remainingFullPrice: remaining,
    createdAt: pv.createdAt,
  };
}

export function tripView(trip, { priceHistory = false } = {}) {
  return {
    id: trip.id, reference: trip.reference, status: trip.status, version: trip.version, captainId: trip.captainId,
    transportMethodId: trip.transportMethodId, vehicleId: trip.vehicleId,
    originCityId: trip.originCityId, destinationCityId: trip.destinationCityId,
    departureAt: trip.departureAt, arrivalAt: trip.arrivalAt, publishedAt: trip.publishedAt,
    currentAssessmentId: trip.currentAssessmentId, createdAt: trip.createdAt, updatedAt: trip.updatedAt,
    services: (trip.services ?? []).filter((s) => s.status === 'ACTIVE').map((s) => {
      const st = capacityState(s);
      const current = s.priceVersions.find((v) => v.version === s.currentPriceVersion);
      return {
        id: s.id, serviceCode: s.service.code, capacityKind: s.capacityKind, pricingUnit: s.pricingUnit,
        capacity: st.view, price: priceView(current, st.remainingQty),
        ...(priceHistory ? { priceHistory: s.priceVersions.map((v) => priceView(v)) } : {}),
      };
    }),
  };
}

export function assessmentView(a) {
  return a && {
    id: a.id, tripId: a.tripId, tripVersion: a.tripVersion, purpose: a.purpose,
    departureAt: a.departureAt, arrivalAt: a.arrivalAt, publishable: a.publishable, blockers: a.blockers,
    commission: {
      financialAvailable: a.financialAvailable, provider: a.provider, isExempt: a.isExempt, reason: a.reason,
      requiresAcknowledgement: a.requiresAcknowledgement, boundaryBasis: a.boundaryBasis, boundaryAt: a.boundaryAt,
      subscriptionRef: a.subscriptionRef, subscriptionValidUntil: a.subscriptionValidUntil,
      commissionPolicyVersion: a.commissionPolicyVersion, debtPolicyVersion: a.debtPolicyVersion, debtBlocked: a.debtBlocked,
    },
    previousAssessmentId: a.previousAssessmentId, evaluatedAt: a.evaluatedAt,
  };
}

/**
 * Trips (Phase 04): captain-owned drafts, publication assessment, publication with commission acknowledgement,
 * rescheduling (R-35), capacity and price revisions (R-40..R-47). Identity always comes from the authenticated
 * captain session. Every mutation runs in the caller's idempotency transaction (READ COMMITTED) together with its
 * audit row and outbox event. No cancellation (DEC-B5), start/complete (Phase 06, DEC-08) or admin bypass.
 */
export function createTripsService({ env, users, captains, masterData, vehicles, eligibility, terms, publicationPolicy, audit, bus }) {
  const repo = createTripsRepository();

  async function requireCaptain(db, userId) {
    const captain = await users.getCaptainByUserId(db, userId);
    if (!captain) throw new ApiError(403, 'A captain profile is required', { code: 'NOT_A_CAPTAIN' });
    return captain;
  }
  async function ownedTrip(db, captainId, tripId) {
    const t = await repo.findTripPlain(db, tripId);
    if (!t || t.captainId !== captainId) throw ApiError.notFound('Trip not found');
    return t;
  }
  async function lockOwned(tx, captainId, tripId, expectedVersion) {
    const trip = await repo.lockTrip(tx, tripId, captainId);
    if (!trip) throw ApiError.notFound('Trip not found');
    if (expectedVersion !== undefined && trip.version !== expectedVersion) {
      throw conflict('STALE_VERSION', 'The trip changed since you loaded it; reload and retry', [{ currentVersion: trip.version }]);
    }
    return trip;
  }
  /** SHARE locks on everything eligibility reads about the captain, in the global order, BEFORE the trip lock. */
  async function lockCaptainSide(tx, captain, plainTrip, serviceIds) {
    await users.shareLockCaptainAndUser(tx, captain.id);
    if (plainTrip.vehicleId) await vehicles.shareLockVehicle(tx, plainTrip.vehicleId);
    if (serviceIds.length) await captains.shareLockCompatibility(tx, plainTrip.transportMethodId, serviceIds);
  }

  /** Structural validation of a complete draft (blocking, 422). Eligibility is evaluated at assessment time. */
  async function resolveDraft(db, captain, input) {
    const departureAt = new Date(input.departureAt);
    const arrivalAt = new Date(input.arrivalAt);
    if (!(arrivalAt > departureAt)) throw invalid('arrivalAt', 'must be after departureAt', 'SCHEDULE_INVALID');
    if (!(departureAt > new Date())) throw invalid('departureAt', 'must be in the future', 'SCHEDULE_IN_PAST');
    if (input.originCityId === input.destinationCityId) throw invalid('destinationCityId', 'must differ from the origin', 'ROUTE_INVALID');
    const cities = await masterData.findManyByIds(db, 'cities', [input.originCityId, input.destinationCityId]);
    const origin = cities.find((c) => c.id === input.originCityId);
    const destination = cities.find((c) => c.id === input.destinationCityId);
    if (!origin) throw invalid('originCityId', 'unknown city');
    if (!destination) throw invalid('destinationCityId', 'unknown city');

    const [tm] = await masterData.findByCodes(db, 'transport-methods', [input.transportMethodCode]);
    if (!tm) throw invalid('transportMethodCode', 'unknown transport method');
    let vehicle = null;
    if (input.vehicleId) {
      if (!tm.requiresVehicle) throw invalid('vehicleId', 'this transport method does not use a vehicle', 'VEHICLE_NOT_APPLICABLE');
      vehicle = await vehicles.findById(db, input.vehicleId);
      if (!vehicle || vehicle.captainId !== captain.id) throw ApiError.notFound('Vehicle not found');
      if (vehicle.status !== 'ACTIVE') throw invalid('vehicleId', 'archived vehicles cannot be used', 'VEHICLE_INACTIVE');
    } else if (tm.requiresVehicle) throw invalid('vehicleId', 'this transport method needs one of your vehicles', 'VEHICLE_REQUIRED');

    const codes = input.services.map((s) => s.serviceCode);
    if (new Set(codes).size !== codes.length) throw invalid('services', 'each service at most once');
    const rows = await masterData.findByCodes(db, 'services', codes);
    const kinds = new Set();
    const services = input.services.map((svc, idx) => {
      const service = rows.find((r) => r.code === svc.serviceCode);
      const kind = SERVICE_CAPACITY[svc.serviceCode];
      if (!service || !kind) throw invalid(`services.${idx}.serviceCode`, 'unknown service');
      // Two services on one trip may never draw on the same physical capacity: no sharing policy is approved.
      if (kinds.has(kind)) throw invalid('services', 'two services cannot share the same capacity (no shared-capacity policy is approved)', 'CAPACITY_SHARING_UNRESOLVED');
      kinds.add(kind);
      if (svc.serviceCode === RIDE && !tm.requiresVehicle) throw invalid('transportMethodCode', 'passenger rides require a registered vehicle', 'RIDES_REQUIRE_VEHICLE');
      const scope = ROUTE_SCOPE[svc.serviceCode];
      const domestic = origin.countryId === destination.countryId;
      if (scope === 'DOMESTIC' && !domestic) throw invalid(`services.${idx}.serviceCode`, 'local shipping requires origin and destination in the same country', 'ROUTE_SCOPE_MISMATCH');
      if (scope === 'INTERNATIONAL' && domestic) throw invalid(`services.${idx}.serviceCode`, 'international shipping requires origin and destination in different countries', 'ROUTE_SCOPE_MISMATCH');
      const offer = normalizeOffer(svc, kind, env, idx);
      checkVehicleCapacity(vehicle, kind, offer.capacity, `services.${idx}.capacity`);
      return { service, kind, offer };
    });
    return { departureAt, arrivalAt, origin, destination, tm, vehicle, services };
  }

  function checkVehicleCapacity(vehicle, kind, capacity, path) {
    if (!vehicle) return;
    if (kind === 'SEAT' && capacity.maxSeats > vehicle.seats) throw invalid(path, `the vehicle has ${vehicle.seats} seats`, 'CAPACITY_EXCEEDS_VEHICLE');
    if (kind === 'CARGO' && vehicle.cargoCapacityKg !== null && toUnits(capacity.maxWeightKg, 3) > toUnits(vehicle.cargoCapacityKg, 3)) {
      throw invalid(path, `the vehicle carries at most ${vehicle.cargoCapacityKg.toFixed(3)} kg`, 'CAPACITY_EXCEEDS_VEHICLE');
    }
  }

  const baselineOf = (kind, capacity) => (kind === 'SEAT' ? fromUnits(BigInt(capacity.maxSeats) * 1000n, 3) : capacity.maxWeightKg);

  async function writeService(tx, trip, existing, { service, kind, offer }, actorUserId, reason) {
    let ts = existing;
    const version = ts ? (await repo.lastPriceVersion(tx, ts.id)) + 1 : 1;
    if (!ts) ts = await repo.createTripService(tx, { tripId: trip.id, serviceId: service.id, capacityKind: kind, pricingUnit: PRICING_UNIT[kind], currentPriceVersion: 1 });
    else await repo.updateTripService(tx, ts.id, { status: 'ACTIVE', currentPriceVersion: version });
    if (kind === 'SEAT') await repo.upsertSeatCapacity(tx, ts.id, offer.capacity.maxSeats);
    else await repo.upsertCargoCapacity(tx, ts.id, offer.capacity.maxWeightKg, offer.capacity.maxParcels);
    await repo.createPriceVersion(tx, {
      tripServiceId: ts.id, version, pricingUnit: PRICING_UNIT[kind], currency: offer.pricing.currency,
      unitPrice: offer.pricing.unitPrice, baselineFullPrice: offer.pricing.fullCapacityPrice,
      baselineCapacityQty: baselineOf(kind, offer.capacity), reason, createdById: actorUserId,
    });
    return ts;
  }

  const draftInputOf = (trip) => ({
    originCityId: trip.originCityId, destinationCityId: trip.destinationCityId, departureAt: trip.departureAt, arrivalAt: trip.arrivalAt,
    transportMethodCode: null, vehicleId: trip.vehicleId,
    services: trip.services.filter((s) => s.status === 'ACTIVE').map((s) => {
      const pv = s.priceVersions.find((v) => v.version === s.currentPriceVersion);
      const c = s.capacityKind === 'SEAT' ? { seats: s.seatCapacity[0].maxSeats } : { maxWeightKg: s.cargoCapacity[0].maxWeightKg.toFixed(3), maxParcels: s.cargoCapacity[0].maxParcels };
      return { serviceCode: s.service.code, capacity: c, pricing: { currency: pv.currency, unitPrice: pv.unitPrice?.toFixed(4) ?? null, fullCapacityPrice: pv.baselineFullPrice?.toFixed(2) ?? null } };
    }),
  });

  const history = (tx, trip, from, to, event, version, ctx) =>
    repo.addHistory(tx, { tripId: trip.id, fromStatus: from, toStatus: to, event, tripVersion: version, actorType: ctx.actorType ?? 'USER', actorId: ctx.actorId ?? null });

  /** Canonical material inputs: any change produces a different hash (and every change also bumps trips.version). */
  function inputHash(trip, departureAt, arrivalAt) {
    const services = trip.services.filter((s) => s.status === 'ACTIVE').map((s) => ({ serviceId: s.serviceId, priceVersion: s.currentPriceVersion, capacity: capacityState(s).view })).sort((a, b) => a.serviceId.localeCompare(b.serviceId));
    const canonical = JSON.stringify({ tripId: trip.id, version: trip.version, departureAt: iso(departureAt), arrivalAt: iso(arrivalAt), origin: trip.originCityId, destination: trip.destinationCityId, transportMethodId: trip.transportMethodId, vehicleId: trip.vehicleId, services });
    return createHash('sha256').update(canonical).digest('hex');
  }

  /**
   * Full publication evaluation, always computed from current data inside the transaction (never cached).
   * Returns stable blocker codes; eligibility reasons carry the service code they apply to.
   */
  async function evaluate(tx, { captain, userId, trip, departureAt, arrivalAt, purpose }) {
    const blockers = [];
    const add = (code, extra = {}) => blockers.push({ code, ...extra });
    if (!(arrivalAt > departureAt)) add('SCHEDULE_INVALID');
    if (!(departureAt > new Date())) add('SCHEDULE_IN_PAST');

    const cities = await masterData.findManyByIds(tx, 'cities', [trip.originCityId, trip.destinationCityId]);
    const countries = await masterData.findManyByIds(tx, 'countries', [...new Set(cities.map((c) => c.countryId))]);
    for (const [which, cityId] of [['origin', trip.originCityId], ['destination', trip.destinationCityId]]) {
      const city = cities.find((c) => c.id === cityId);
      if (!city?.isActive) add('CITY_INACTIVE', { which });
      else if (!countries.find((c) => c.id === city.countryId)?.isActive) add('COUNTRY_INACTIVE', { which });
    }

    const active = trip.services.filter((s) => s.status === 'ACTIVE');
    if (!active.length) add('NO_SERVICES');
    const [tm] = await masterData.findManyByIds(tx, 'transport-methods', [trip.transportMethodId]);
    const vehicle = trip.vehicleId ? await vehicles.findById(tx, trip.vehicleId) : null;
    const merged = new Map();
    for (const s of active) {
      const pv = s.priceVersions.find((v) => v.version === s.currentPriceVersion);
      if (!pv) add('PRICING_MISSING', { service: s.service.code });
      const st = capacityState(s);
      if (toUnits(st.remainingQty, 3) === 0n) add('NO_REMAINING_CAPACITY', { service: s.service.code });
      try {
        checkVehicleCapacity(vehicle, s.capacityKind, s.capacityKind === 'SEAT' ? { maxSeats: st.view.maxSeats } : { maxWeightKg: st.view.maxWeightKg }, 'capacity');
      } catch {
        add('CAPACITY_EXCEEDS_VEHICLE', { service: s.service.code });
      }
      const result = await eligibility.evaluate(tx, userId, { serviceCode: s.service.code, transportMethodCode: tm?.code, vehicleId: trip.vehicleId ?? undefined });
      for (const r of result.reasons) {
        const key = JSON.stringify(r);
        if (merged.has(key)) merged.get(key).services.push(s.service.code);
        else merged.set(key, { ...r, services: [s.service.code] });
      }
    }
    blockers.push(...merged.values());

    const loaded = await loadFinancialFacts(publicationPolicy, tx, {
      captainId: captain.id, captainUserId: userId, tripId: trip.id, tripVersion: trip.version, purpose,
      departureAt, arrivalAt, serviceCodes: active.map((s) => s.service.code),
    });
    let financial = { financialAvailable: false, isExempt: null, reason: null, subscriptionRef: null, subscriptionValidUntil: null, boundaryBasis: null, boundaryAt: null, commissionPolicyVersion: null, debtPolicyVersion: null, debtBlocked: null };
    if (!loaded.available) add('FINANCIAL_POLICY_UNAVAILABLE');
    else {
      const f = loaded.facts;
      const c = decideCommission(f, { departureAt, arrivalAt });
      financial = { financialAvailable: true, ...c, commissionPolicyVersion: f.commissionPolicyVersion, debtPolicyVersion: f.debtPolicyVersion, debtBlocked: f.debtBlocked };
      // R-16: the debt limit blocks NEW publication only; existing trips (reschedules) continue (R-37 still recorded).
      if (purpose === 'PUBLICATION' && f.debtBlocked) add('DEBT_LIMIT_REACHED');
    }
    return {
      blockers, publishable: blockers.length === 0, inputHash: inputHash(trip, departureAt, arrivalAt), ...financial,
      requiresAcknowledgement: financial.financialAvailable && financial.isExempt === false,
    };
  }

  const COMPARED = ['inputHash', 'publishable', 'financialAvailable', 'isExempt', 'reason', 'subscriptionRef', 'boundaryBasis', 'commissionPolicyVersion', 'debtPolicyVersion', 'debtBlocked', 'requiresAcknowledgement'];
  function assertStillValid(a, fresh) {
    const changed = COMPARED.filter((k) => (a[k] ?? null) !== (fresh[k] ?? null));
    if (changed.length) throw conflict('ASSESSMENT_STALE', 'Something relevant changed since the assessment; assess again', [{ changed }, ...fresh.blockers]);
  }

  async function assessmentFor(tx, trip, assessmentId, purpose) {
    const a = await repo.findAssessment(tx, assessmentId, trip.id);
    if (!a) throw new ApiError(404, 'Assessment not found for this trip', { code: 'ASSESSMENT_NOT_FOUND' });
    if (a.purpose !== purpose) throw conflict('ASSESSMENT_PURPOSE_MISMATCH', `This is a ${a.purpose} assessment`);
    if (a.tripVersion !== trip.version) throw conflict('ASSESSMENT_STALE', 'The trip changed after this assessment; assess again', [{ changed: ['tripVersion'] }]);
    const latest = await repo.latestAssessment(tx, trip.id);
    if (latest.id !== a.id) throw conflict('ASSESSMENT_SUPERSEDED', 'A newer assessment exists for this trip; use it');
    if (!a.publishable) throw conflict('PUBLICATION_BLOCKED', 'This assessment found blockers', a.blockers);
    return a;
  }

  async function acknowledge(tx, trip, a, userId, acknowledgeCommission) {
    if (!a.requiresAcknowledgement) return null;
    if (acknowledgeCommission !== true) throw conflict('COMMISSION_ACKNOWLEDGEMENT_REQUIRED', 'Normal per-booking commission applies to this trip; explicit acknowledgement is required', [{ reason: a.reason }]);
    const commissionTerms = await terms.activeDocument(tx, 'COMMISSION');
    try {
      return await repo.createAcknowledgement(tx, { assessmentId: a.id, tripId: trip.id, tripVersion: a.tripVersion, captainUserId: userId, termsDocumentId: commissionTerms?.id ?? null });
    } catch (err) {
      if (err?.code === 'P2002') throw conflict('ACKNOWLEDGEMENT_ALREADY_USED', 'This assessment was already acknowledged and used; assess again');
      throw err;
    }
  }

  const reload = async (tx, id) => tripView(await repo.findTrip(tx, id));

  return {
    tripView, assessmentView,

    // --------------------------------------------------- reads ---------------------------------------------------
    async listMine(db, userId, { status }, page) {
      const captain = await requireCaptain(db, userId);
      const { items, total } = await repo.listTrips(db, { captainId: captain.id, ...(status ? { status } : {}) }, page);
      return { items: items.map((t) => tripView(t)), total };
    },
    async getMine(db, userId, tripId) {
      const captain = await requireCaptain(db, userId);
      await ownedTrip(db, captain.id, tripId);
      const trip = await repo.findTrip(db, tripId);
      return { ...tripView(trip, { priceHistory: true }), currentAssessment: assessmentView(trip.currentAssessmentId ? await repo.findAssessment(db, trip.currentAssessmentId, trip.id) : null), latestAssessment: assessmentView(await repo.latestAssessment(db, trip.id)) };
    },

    // -------------------------------------------------- drafts ---------------------------------------------------
    async createDraft(tx, userId, input, ctx) {
      const captain = await requireCaptain(tx, userId);
      const r = await resolveDraft(tx, captain, input);
      let reference = newReference();
      while (await repo.referenceExists(tx, reference)) reference = newReference();
      const trip = await repo.createTrip(tx, {
        reference, captainId: captain.id, transportMethodId: r.tm.id, vehicleId: r.vehicle?.id ?? null,
        originCityId: r.origin.id, destinationCityId: r.destination.id, departureAt: r.departureAt, arrivalAt: r.arrivalAt,
      });
      for (const s of r.services) await writeService(tx, trip, null, s, userId, 'INITIAL');
      await history(tx, trip, null, 'DRAFT', 'CREATED', 1, ctx);
      await audit.record(tx, { action: 'trip.draft_created', resourceType: 'trip', resourceId: trip.id, metadata: { services: r.services.map((s) => s.service.code) } }, ctx);
      await bus.publish(tx, { type: TRIP_EVENTS.draftCreated, aggregate: { type: 'trip', id: trip.id }, correlationId: ctx.correlationId, payload: { tripId: trip.id, captainId: captain.id, version: 1 } });
      return reload(tx, trip.id);
    },

    async updateDraft(tx, userId, tripId, { expectedVersion, ...changes }, ctx) {
      const captain = await requireCaptain(tx, userId);
      const trip = await lockOwned(tx, captain.id, tripId, expectedVersion);
      if (trip.status !== 'DRAFT') throw conflict('TRIP_NOT_EDITABLE', `A ${trip.status} trip cannot be edited this way (only schedule via reschedule, capacity/pricing via revisions)`);
      const [tm] = await masterData.findManyByIds(tx, 'transport-methods', [trip.transportMethodId]);
      const current = { ...draftInputOf(trip), transportMethodCode: tm.code };
      const merged = { ...current, ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)) };
      if ('vehicleId' in changes && changes.vehicleId === null) merged.vehicleId = null;
      const r = await resolveDraft(tx, captain, merged);
      const version = trip.version + 1;
      await repo.updateTrip(tx, trip.id, {
        transportMethodId: r.tm.id, vehicleId: r.vehicle?.id ?? null, originCityId: r.origin.id, destinationCityId: r.destination.id,
        departureAt: r.departureAt, arrivalAt: r.arrivalAt, version,
      });
      if (changes.services) {
        const keep = [];
        for (const s of r.services) {
          const existing = trip.services.find((ts) => ts.serviceId === s.service.id) ?? null;
          keep.push((await writeService(tx, trip, existing, s, userId, 'DRAFT_EDIT')).id);
        }
        await repo.deactivateOtherServices(tx, trip.id, keep);
      }
      await history(tx, trip, 'DRAFT', 'DRAFT', 'DRAFT_UPDATED', version, ctx);
      await audit.record(tx, { action: 'trip.draft_updated', resourceType: 'trip', resourceId: trip.id, metadata: { fields: Object.keys(changes).sort(), version } }, ctx);
      await bus.publish(tx, { type: TRIP_EVENTS.draftUpdated, aggregate: { type: 'trip', id: trip.id }, correlationId: ctx.correlationId, payload: { tripId: trip.id, captainId: captain.id, version } });
      return reload(tx, trip.id);
    },

    // ------------------------------------------ assessment / publication -----------------------------------------
    async assess(tx, userId, tripId, { expectedVersion, purpose, departureAt, arrivalAt }, ctx) {
      const captain = await requireCaptain(tx, userId);
      const plain = await ownedTrip(tx, captain.id, tripId);
      const svcIds = (await repo.findTrip(tx, tripId)).services.filter((s) => s.status === 'ACTIVE').map((s) => s.serviceId);
      await lockCaptainSide(tx, captain, plain, svcIds);
      const trip = await lockOwned(tx, captain.id, tripId, expectedVersion);
      let dep = trip.departureAt;
      let arr = trip.arrivalAt;
      if (purpose === 'PUBLICATION') {
        if (trip.status !== 'DRAFT') throw conflict('TRIP_NOT_DRAFT', `The trip is ${trip.status}`);
        if (departureAt || arrivalAt) throw invalid('departureAt', 'a publication assessment uses the saved schedule; edit the draft instead');
      } else {
        if (trip.status !== 'PUBLISHED') throw conflict('TRIP_NOT_PUBLISHED', 'Only a published trip can be rescheduled');
        if (!departureAt || !arrivalAt) throw invalid('departureAt', 'the new departureAt and arrivalAt are required');
        dep = new Date(departureAt);
        arr = new Date(arrivalAt);
        if (dep.getTime() === trip.departureAt.getTime() && arr.getTime() === trip.arrivalAt.getTime()) throw invalid('departureAt', 'the schedule is unchanged', 'SCHEDULE_UNCHANGED');
      }
      const result = await evaluate(tx, { captain, userId, trip, departureAt: dep, arrivalAt: arr, purpose });
      const previous = await repo.latestAssessment(tx, trip.id);
      const { blockers, ...rest } = result;
      const a = await repo.createAssessment(tx, {
        tripId: trip.id, captainId: captain.id, tripVersion: trip.version, purpose, departureAt: dep, arrivalAt: arr,
        blockers, provider: publicationPolicy.name, previousAssessmentId: previous?.id ?? null, evaluatedById: userId, ...rest,
      });
      await audit.record(tx, { action: 'trip.assessed', resourceType: 'trip', resourceId: trip.id, metadata: { assessmentId: a.id, purpose, publishable: a.publishable, isExempt: a.isExempt, reason: a.reason, blockers: blockers.map((b) => b.code) } }, ctx);
      await bus.publish(tx, { type: TRIP_EVENTS.assessed, aggregate: { type: 'trip', id: trip.id }, correlationId: ctx.correlationId, payload: { tripId: trip.id, assessmentId: a.id, purpose, tripVersion: trip.version, publishable: a.publishable } });
      return assessmentView(a);
    },

    async publish(tx, userId, tripId, { expectedVersion, assessmentId, acknowledgeCommission }, ctx) {
      const captain = await requireCaptain(tx, userId);
      const plain = await ownedTrip(tx, captain.id, tripId);
      const svcIds = (await repo.findTrip(tx, tripId)).services.filter((s) => s.status === 'ACTIVE').map((s) => s.serviceId);
      await lockCaptainSide(tx, captain, plain, svcIds);
      const trip = await lockOwned(tx, captain.id, tripId, expectedVersion);
      if (trip.status !== 'DRAFT') throw conflict('TRIP_NOT_DRAFT', `The trip is ${trip.status}`);
      const a = await assessmentFor(tx, trip, assessmentId, 'PUBLICATION');
      assertStillValid(a, await evaluate(tx, { captain, userId, trip, departureAt: trip.departureAt, arrivalAt: trip.arrivalAt, purpose: 'PUBLICATION' }));
      const ack = await acknowledge(tx, trip, a, userId, acknowledgeCommission);
      const version = trip.version + 1;
      await repo.updateTrip(tx, trip.id, { status: 'PUBLISHED', publishedAt: new Date(), version, currentAssessmentId: a.id });
      await history(tx, trip, 'DRAFT', 'PUBLISHED', 'PUBLISHED', version, ctx);
      const serviceCodes = trip.services.filter((s) => s.status === 'ACTIVE').map((s) => s.service.code);
      await audit.record(tx, { action: 'trip.published', resourceType: 'trip', resourceId: trip.id, metadata: { assessmentId: a.id, isExempt: a.isExempt, reason: a.reason, acknowledgementId: ack?.id ?? null, version } }, ctx);
      await bus.publish(tx, { type: TRIP_EVENTS.published, aggregate: { type: 'trip', id: trip.id }, correlationId: ctx.correlationId, payload: { tripId: trip.id, captainId: captain.id, version, assessmentId: a.id, departureAt: iso(trip.departureAt), arrivalAt: iso(trip.arrivalAt), commissionExempt: a.isExempt === true, serviceCodes } });
      return { trip: await reload(tx, trip.id), assessmentId: a.id, acknowledgementId: ack?.id ?? null };
    },

    async reschedule(tx, userId, tripId, { expectedVersion, assessmentId, acknowledgeCommission }, ctx) {
      const captain = await requireCaptain(tx, userId);
      const plain = await ownedTrip(tx, captain.id, tripId);
      const svcIds = (await repo.findTrip(tx, tripId)).services.filter((s) => s.status === 'ACTIVE').map((s) => s.serviceId);
      await lockCaptainSide(tx, captain, plain, svcIds);
      const trip = await lockOwned(tx, captain.id, tripId, expectedVersion);
      if (trip.status !== 'PUBLISHED') throw conflict('TRIP_NOT_PUBLISHED', 'Only a published trip can be rescheduled');
      // Rescheduling with allocated capacity would change confirmed booking terms (R-36): no policy yet -> refused.
      if (trip.services.some((s) => s.status === 'ACTIVE' && capacityState(s).allocated)) {
        throw conflict('RESCHEDULE_BLOCKED_BY_ALLOCATIONS', 'Trips with allocated capacity cannot be rescheduled until a policy is approved');
      }
      const a = await assessmentFor(tx, trip, assessmentId, 'RESCHEDULE');
      assertStillValid(a, await evaluate(tx, { captain, userId, trip, departureAt: a.departureAt, arrivalAt: a.arrivalAt, purpose: 'RESCHEDULE' }));
      const ack = await acknowledge(tx, trip, a, userId, acknowledgeCommission);
      const version = trip.version + 1;
      await repo.updateTrip(tx, trip.id, { departureAt: a.departureAt, arrivalAt: a.arrivalAt, version, currentAssessmentId: a.id });
      await history(tx, trip, 'PUBLISHED', 'PUBLISHED', 'RESCHEDULED', version, ctx);
      await audit.record(tx, { action: 'trip.rescheduled', resourceType: 'trip', resourceId: trip.id, metadata: { assessmentId: a.id, isExempt: a.isExempt, reason: a.reason, acknowledgementId: ack?.id ?? null, version } }, ctx);
      await bus.publish(tx, { type: TRIP_EVENTS.rescheduled, aggregate: { type: 'trip', id: trip.id }, correlationId: ctx.correlationId, payload: { tripId: trip.id, captainId: captain.id, version, assessmentId: a.id, departureAt: iso(a.departureAt), arrivalAt: iso(a.arrivalAt), commissionExempt: a.isExempt === true } });
      return { trip: await reload(tx, trip.id), assessmentId: a.id, acknowledgementId: ack?.id ?? null };
    },

    // --------------------------------------------- capacity / pricing --------------------------------------------
    /** New immutable price version (and optionally new capacity) for one service; baseline = remaining capacity. */
    async reviseOffer(tx, userId, tripId, serviceCode, { expectedVersion, capacity, pricing }, ctx) {
      const captain = await requireCaptain(tx, userId);
      const trip = await lockOwned(tx, captain.id, tripId, expectedVersion);
      if (!['DRAFT', 'PUBLISHED'].includes(trip.status)) throw conflict('TRIP_NOT_EDITABLE', `A ${trip.status} trip cannot be repriced`);
      const ts = trip.services.find((s) => s.status === 'ACTIVE' && s.service.code === serviceCode);
      if (!ts) throw new ApiError(404, 'This service is not offered on the trip', { code: 'SERVICE_NOT_ON_TRIP' });
      const kind = ts.capacityKind;
      const lockCap = kind === 'SEAT' ? repo.lockSeatCapacity : repo.lockCargoCapacity;
      await lockCap(tx, ts.id);
      if (capacity) {
        const next = normalizeCapacity(capacity, kind, 'capacity');
        const vehicle = trip.vehicleId ? await vehicles.findById(tx, trip.vehicleId) : null;
        checkVehicleCapacity(vehicle, kind, next, 'capacity');
        const n = kind === 'SEAT' ? await repo.resizeSeats(tx, ts.id, next.maxSeats) : await repo.resizeCargo(tx, ts.id, next.maxWeightKg, next.maxParcels);
        if (n !== 1) throw conflict('CAPACITY_BELOW_ALLOCATED', 'Capacity cannot be reduced below what is already allocated');
      }
      const fresh = (await repo.findTrip(tx, trip.id)).services.find((s) => s.id === ts.id);
      const remainingQty = capacityState(fresh).remainingQty;
      if (toUnits(remainingQty, 3) === 0n) throw conflict('NO_REMAINING_CAPACITY', 'There is no remaining capacity to price');
      const p = normalizePricing(pricing, env, 'pricing');
      const version = (await repo.lastPriceVersion(tx, ts.id)) + 1;
      await repo.createPriceVersion(tx, {
        tripServiceId: ts.id, version, pricingUnit: ts.pricingUnit, currency: p.currency, unitPrice: p.unitPrice,
        baselineFullPrice: p.fullCapacityPrice, baselineCapacityQty: remainingQty, reason: capacity ? 'CAPACITY_CHANGE' : 'REPRICE', createdById: userId,
      });
      await repo.updateTripService(tx, ts.id, { currentPriceVersion: version });
      const tripVersion = trip.version + 1;
      await repo.updateTrip(tx, trip.id, { version: tripVersion });
      await history(tx, trip, trip.status, trip.status, capacity ? 'CAPACITY_REVISED' : 'REPRICED', tripVersion, ctx);
      await audit.record(tx, { action: 'trip.offer_revised', resourceType: 'trip', resourceId: trip.id, metadata: { serviceCode, priceVersion: version, capacityChanged: Boolean(capacity), version: tripVersion } }, ctx);
      await bus.publish(tx, { type: TRIP_EVENTS.offerRevised, aggregate: { type: 'trip', id: trip.id }, correlationId: ctx.correlationId, payload: { tripId: trip.id, serviceCode, priceVersion: version, version: tripVersion, capacityChanged: Boolean(capacity) } });
      return reload(tx, trip.id);
    },

    // --------------------------------------------------- admin ---------------------------------------------------
    async adminList(db, f, page) {
      const where = {
        ...(f.status ? { status: f.status } : {}),
        ...(f.captainId ? { captainId: f.captainId } : {}),
        ...(f.originCityId ? { originCityId: f.originCityId } : {}),
        ...(f.destinationCityId ? { destinationCityId: f.destinationCityId } : {}),
        ...(f.reference ? { reference: { startsWith: f.reference.toUpperCase() } } : {}),
        ...(f.departureFrom || f.departureTo ? { departureAt: { ...(f.departureFrom ? { gte: new Date(f.departureFrom) } : {}), ...(f.departureTo ? { lte: new Date(f.departureTo) } : {}) } } : {}),
        ...(f.serviceCode ? { services: { some: { status: 'ACTIVE', service: { code: f.serviceCode } } } } : {}),
      };
      const { items, total } = await repo.listTrips(db, where, page);
      return { items: items.map((t) => tripView(t)), total };
    },
    async adminGet(db, tripId, { withAssessments }) {
      const trip = await repo.findTrip(db, tripId);
      if (!trip) throw ApiError.notFound('Trip not found');
      const captain = await users.getCaptainById(db, trip.captainId);
      return {
        ...tripView(trip, { priceHistory: true }),
        captain: { id: captain.id, userId: captain.userId, fullName: captain.fullName, verificationStatus: captain.verificationStatus },
        history: await repo.history(db, trip.id),
        ...(withAssessments ? { assessments: (await repo.assessments(db, trip.id)).map(assessmentView), acknowledgements: await repo.acknowledgements(db, trip.id) } : {}),
      };
    },
    async adminAssessments(db, tripId) {
      if (!(await repo.findTripPlain(db, tripId))) throw ApiError.notFound('Trip not found');
      return { assessments: (await repo.assessments(db, tripId)).map(assessmentView), acknowledgements: await repo.acknowledgements(db, tripId) };
    },
  };
}
