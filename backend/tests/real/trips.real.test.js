// REAL MySQL (*_test, official migrations + Phase 04 proposal) + REAL Valkey: trips, capacity, versioned pricing,
// publication assessment, commission acknowledgement, rescheduling, terms. Synthetic fixtures only. The financial
// publication policy is the deterministic TEST-ONLY adapter (the production adapter is 'disabled').
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { blockedAny, buildRealApi, cleanTables } from './helpers.js';
import { V1, bearer, idemKey, signUp, seed, adminToken } from './flows.js';
import { createTestPublicationPolicy } from '../../src/modules/trips/publication-policy.js';
import { createValkeyRateLimitStore } from '../../src/infrastructure/valkey/rate-limit.store.js';

const DAY = 86_400_000;
const at = (days, hours = 0) => new Date(Date.now() + days * DAY + hours * 3_600_000);
const isoAt = (days, hours = 0) => at(days, hours).toISOString();
const facts = (over = {}) => ({ boundaryBasis: 'DEPARTURE', commissionPolicyVersion: 3, debtPolicyVersion: 2, debtBlocked: false, subscription: null, ...over });
const subscription = (validUntil, over = {}) => ({ ref: 'sub-test-1', validFrom: new Date(Date.now() - DAY), validUntil, eligible: true, ...over });

describe('Trips, capacity, pricing, publication (real MySQL + real Valkey)', { skip: blockedAny }, () => {
  let t;
  let policy;
  let geo;
  before(async () => {
    policy = createTestPublicationPolicy(null);
    t = await buildRealApi({}, { publicationPolicy: policy });
  });
  beforeEach(async () => {
    await cleanTables(t.prisma);
    await seed(t);
    policy.set(facts());
    const eg = await t.prisma.country.create({ data: { isoCode: 'EG', nameAr: 'مصر', nameEn: 'Egypt' } });
    const sa = await t.prisma.country.create({ data: { isoCode: 'SA', nameAr: 'السعودية', nameEn: 'Saudi Arabia' } });
    const city = (countryId, code) => t.prisma.city.create({ data: { countryId, code, nameAr: code } });
    geo = { eg, sa, cairo: await city(eg.id, 'CAI'), alex: await city(eg.id, 'ALX'), riyadh: await city(sa.id, 'RUH') };
    await t.prisma.vehicleType.create({ data: { code: 'SEDAN', nameAr: 'سيدان' } });
    // Test-only requirement policies: CAPTAIN needs an accepted NATIONAL_ID, VEHICLE needs nothing.
    const owner = await t.prisma.user.create({ data: {} });
    const nid = await t.prisma.documentType.findUnique({ where: { code: 'NATIONAL_ID' } });
    await t.prisma.documentRequirementPolicy.create({ data: { subject: 'CAPTAIN', version: 1, status: 'ACTIVE', activeKey: 'CAPTAIN', createdById: owner.id, requirements: { create: [{ documentTypeId: nid.id, groupCode: 'IDENTITY', isRequired: true }] } } });
    await t.prisma.documentRequirementPolicy.create({ data: { subject: 'VEHICLE', version: 1, status: 'ACTIVE', activeKey: 'VEHICLE', createdById: owner.id } });
  });
  after(() => t.close());

  const k = (token, key = idemKey()) => ({ ...bearer(token), 'Idempotency-Key': key });
  const post = (token, path, body, key) => request(t.app).post(`${V1}${path}`).set(k(token, key)).send(body);
  const patch = (token, path, body) => request(t.app).patch(`${V1}${path}`).set(k(token)).send(body);
  const put = (token, path, body) => request(t.app).put(`${V1}${path}`).set(k(token)).send(body);
  const get = (token, path) => request(t.app).get(`${V1}${path}`).set(bearer(token));

  async function acceptedDoc(captainId, userId, { slot, expiresOn = null }) {
    const type = await t.prisma.documentType.findUnique({ where: { code: 'NATIONAL_ID' } });
    const doc = await t.prisma.document.create({ data: { captainId, subject: 'CAPTAIN', subjectRef: captainId, documentTypeId: type.id, slot } });
    return t.prisma.documentVersion.create({ data: { documentId: doc.id, versionNo: 1, currentKey: doc.id, reviewStatus: 'ACCEPTED', storageKey: randomBytes(32).toString('hex'), sha256: 'a'.repeat(64), sizeBytes: 100, mimeType: 'image/jpeg', fileExtension: 'jpg', encKeyId: 'k1', uploadedById: userId, expiresOn } });
  }

  /** A fully eligible captain: verified profile and vehicle, selections, compatibility, accepted documents. */
  async function eligibleCaptain({ services = ['PASSENGER_RIDE', 'LOCAL_SHIPPING'], tms = ['PRIVATE_VEHICLE'], seats = 4, cargoKg = '50.000' } = {}) {
    const c = await signUp(t, { app: 'captain', fullName: 'Synthetic Captain' });
    const token = c.accessToken;
    assert.equal((await put(token, '/captain/services', { codes: services })).status, 200);
    assert.equal((await put(token, '/captain/transport-methods', { codes: tms })).status, 200);
    const profile = await t.prisma.captainProfile.findUnique({ where: { userId: c.user.id } });
    for (const tmCode of tms) {
      const tm = await t.prisma.transportMethod.findUnique({ where: { code: tmCode } });
      for (const sCode of services) {
        const s = await t.prisma.service.findUnique({ where: { code: sCode } });
        if (sCode === 'PASSENGER_RIDE' && !tm.requiresVehicle) continue;
        await t.prisma.transportMethodService.upsert({ where: { transportMethodId_serviceId: { transportMethodId: tm.id, serviceId: s.id } }, create: { transportMethodId: tm.id, serviceId: s.id }, update: { isActive: true } });
      }
    }
    const vt = await t.prisma.vehicleType.findUnique({ where: { code: 'SEDAN' } });
    const vehicle = await t.prisma.vehicle.create({ data: { captainId: profile.id, vehicleTypeId: vt.id, plateNumber: 'ABC 123', plateNormalized: `ABC${randomBytes(3).toString('hex')}`, model: 'Synthetic', seats, cargoCapacityKg: cargoKg, verificationStatus: 'VERIFIED' } });
    for (const slot of ['FRONT', 'BACK']) await acceptedDoc(profile.id, c.user.id, { slot });
    await t.prisma.captainProfile.update({ where: { id: profile.id }, data: { verificationStatus: 'VERIFIED' } });
    return { token, userId: c.user.id, captainId: profile.id, vehicleId: vehicle.id };
  }

  const ride = (seats = 3, pricing = { unitPrice: '100', fullCapacityPrice: '300.00' }) => ({ serviceCode: 'PASSENGER_RIDE', capacity: { seats }, pricing });
  const local = (maxWeightKg = '10.000', maxParcels = 2, pricing = { unitPrice: '15.5', fullCapacityPrice: '150.00' }) => ({ serviceCode: 'LOCAL_SHIPPING', capacity: { maxWeightKg, maxParcels }, pricing });
  const draftBody = (c, over = {}) => ({
    originCityId: geo.cairo.id, destinationCityId: geo.alex.id, departureAt: isoAt(5), arrivalAt: isoAt(5, 4),
    transportMethodCode: 'PRIVATE_VEHICLE', vehicleId: c.vehicleId, services: [ride(), local()], ...over,
  });
  async function draft(c, over) {
    const r = await post(c.token, '/captain/trips', draftBody(c, over));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.data;
  }
  async function assess(c, trip, body = {}) {
    const r = await post(c.token, `/captain/trips/${trip.id}/assessments`, { expectedVersion: trip.version, ...body });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.data;
  }
  const publish = (c, trip, a, extra = {}, key) => post(c.token, `/captain/trips/${trip.id}/publish`, { expectedVersion: trip.version, assessmentId: a.id, ...extra }, key);
  async function published(c, over, { ack = true } = {}) {
    const d = await draft(c, over);
    const a = await assess(c, d);
    const p = await publish(c, d, a, ack ? { acknowledgeCommission: true } : {});
    assert.equal(p.status, 200, JSON.stringify(p.body));
    return p.body.data.trip;
  }
  const svc = (trip, code) => trip.services.find((s) => s.serviceCode === code);
  const codes = (blockers) => blockers.map((b) => b.code);

  // -------------------------------------------------- drafts --------------------------------------------------
  test('draft creation: ownership, UTC storage, structural validation with stable codes', async () => {
    const c = await eligibleCaptain();
    const local2 = new Date(at(6)).toISOString().replace('Z', '+02:00');
    const d = await draft(c, { departureAt: local2.replace(/\.\d+/, '.000'), arrivalAt: isoAt(6, 5) });
    assert.equal(d.status, 'DRAFT');
    assert.equal(d.version, 1);
    assert.match(d.reference, /^TR-[0-9A-Z]{8}$/);
    assert.equal(new Date(d.departureAt).getTime(), new Date(local2.replace(/\.\d+/, '.000')).getTime(), 'offset converted to UTC');
    assert.deepEqual(svc(d, 'PASSENGER_RIDE').capacity, { maxSeats: 3, allocatedSeats: 0, remainingSeats: 3 });
    assert.equal(svc(d, 'PASSENGER_RIDE').price.remainingFullPrice, '300.00');
    assert.equal(svc(d, 'LOCAL_SHIPPING').capacity.maxWeightKg, '10.000');
    assert.equal(svc(d, 'LOCAL_SHIPPING').price.unitPrice, '15.5000');
    assert.equal(svc(d, 'LOCAL_SHIPPING').pricingUnit, 'KG');
    assert.equal(svc(d, 'PASSENGER_RIDE').price.currency, 'EGP', 'configurable default currency');

    const bad = async (over, status, code) => {
      const r = await post(c.token, '/captain/trips', draftBody(c, over));
      assert.equal(r.status, status, `${code}: ${JSON.stringify(r.body)}`);
      if (code) assert.equal(r.body.error.code, code);
    };
    await bad({ destinationCityId: geo.cairo.id }, 422, 'ROUTE_INVALID');
    await bad({ arrivalAt: isoAt(4) }, 422, 'SCHEDULE_INVALID');
    await bad({ departureAt: isoAt(-1), arrivalAt: isoAt(-1, 2) }, 422, 'SCHEDULE_IN_PAST');
    await bad({ departureAt: '2027-01-01T10:00:00' }, 422, 'VALIDATION_ERROR'); // no offset
    await bad({ services: [{ serviceCode: 'INTERNATIONAL_SHIPPING', capacity: { maxWeightKg: '5', maxParcels: 1 }, pricing: { unitPrice: '1' } }] }, 422, 'ROUTE_SCOPE_MISMATCH');
    await bad({ destinationCityId: geo.riyadh.id, services: [local()] }, 422, 'ROUTE_SCOPE_MISMATCH');
    await bad({ services: [local(), { serviceCode: 'INTERNATIONAL_SHIPPING', capacity: { maxWeightKg: '5', maxParcels: 1 }, pricing: { unitPrice: '1' } }] }, 422, 'CAPACITY_SHARING_UNRESOLVED');
    await bad({ services: [ride(5)] }, 422, 'CAPACITY_EXCEEDS_VEHICLE');
    await bad({ services: [local('50.001')] }, 422, 'CAPACITY_EXCEEDS_VEHICLE');
    await bad({ services: [{ serviceCode: 'LOCAL_SHIPPING', capacity: { maxWeightKg: '5' }, pricing: { unitPrice: '1' } }] }, 422, 'CARGO_LIMITS_REQUIRED');
    await bad({ services: [{ serviceCode: 'PASSENGER_RIDE', capacity: { seats: 2, maxParcels: 1 }, pricing: { unitPrice: '1' } }] }, 422, 'CAPACITY_KIND_MISMATCH');
    await bad({ services: [ride(2, { unitPrice: 120.5 })] }, 422, 'VALIDATION_ERROR'); // floats refused
    await bad({ services: [ride(2, { fullCapacityPrice: '10.001' })] }, 422, 'VALIDATION_ERROR');
    await bad({ services: [ride(2, {})] }, 422, 'PRICING_MISSING');
    await bad({ services: [ride(2, { unitPrice: '0' })] }, 422, 'VALIDATION_ERROR');
    await bad({ services: [ride(2, { unitPrice: '10', currency: 'USD' })] }, 422, 'CURRENCY_NOT_SUPPORTED');
    await bad({ transportMethodCode: 'PUBLIC_TRANSPORT', vehicleId: undefined, services: [ride(2)] }, 422, 'RIDES_REQUIRE_VEHICLE');
    await bad({ transportMethodCode: 'PUBLIC_TRANSPORT', services: [local()] }, 422, 'VEHICLE_NOT_APPLICABLE');
    await bad({ vehicleId: undefined }, 422, 'VEHICLE_REQUIRED');

    const other = await eligibleCaptain();
    await bad({ vehicleId: other.vehicleId }, 404);
    assert.equal((await get(other.token, `/captain/trips/${d.id}`)).status, 404, 'no cross-account access');
    assert.equal((await patch(other.token, `/captain/trips/${d.id}`, { expectedVersion: 1, arrivalAt: isoAt(6, 7) })).status, 404);
    assert.equal((await post(other.token, `/captain/trips/${d.id}/assessments`, { expectedVersion: 1 })).status, 404);
    const cust = await signUp(t, { app: 'customer' });
    assert.equal((await get(cust.accessToken, '/captain/trips')).body.error.code, 'WRONG_APP');
    const mine = await get(c.token, '/captain/trips?status=DRAFT');
    assert.equal(mine.body.meta.total, 1);
    assert.equal((await get(other.token, '/captain/trips')).body.meta.total, 0);
  });

  test('draft edits: optimistic versions, concurrent updates (one winner), immutable price history', async () => {
    const c = await eligibleCaptain();
    const d = await draft(c);
    const e1 = await patch(c.token, `/captain/trips/${d.id}`, { expectedVersion: 1, services: [ride(2, { fullCapacityPrice: '250.00' })] });
    assert.equal(e1.status, 200, JSON.stringify(e1.body));
    assert.equal(e1.body.data.version, 2);
    assert.deepEqual(e1.body.data.services.map((s) => s.serviceCode), ['PASSENGER_RIDE'], 'local shipping removed');
    const stale = await patch(c.token, `/captain/trips/${d.id}`, { expectedVersion: 1, arrivalAt: isoAt(5, 6) });
    assert.equal(stale.body.error.code, 'STALE_VERSION');
    const [a, b] = await Promise.all([
      patch(c.token, `/captain/trips/${d.id}`, { expectedVersion: 2, arrivalAt: isoAt(5, 6) }),
      patch(c.token, `/captain/trips/${d.id}`, { expectedVersion: 2, arrivalAt: isoAt(5, 7) }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409], 'exactly one concurrent edit wins');
    const detail = (await get(c.token, `/captain/trips/${d.id}`)).body.data;
    const history = svc(detail, 'PASSENGER_RIDE').priceHistory;
    assert.deepEqual(history.map((h) => [h.version, h.reason, h.baselineFullPrice, h.baselineCapacityQty]), [[1, 'INITIAL', '300.00', '3.000'], [2, 'DRAFT_EDIT', '250.00', '2.000']]);
    const removed = await t.prisma.tripService.findFirst({ where: { tripId: d.id, service: { code: 'LOCAL_SHIPPING' } } });
    assert.equal(removed.status, 'REMOVED', 'kept for history, not deleted');
    // re-adding a service continues its version sequence
    const e3 = await patch(c.token, `/captain/trips/${d.id}`, { expectedVersion: 3, services: [ride(2, { fullCapacityPrice: '250.00' }), local()] });
    assert.equal(e3.status, 200, JSON.stringify(e3.body));
    const versions = await t.prisma.tripServicePriceVersion.findMany({ where: { tripServiceId: removed.id }, orderBy: { version: 'asc' } });
    assert.deepEqual(versions.map((v) => v.version), [1, 2]);
  });

  // -------------------------------------------- publication blockers --------------------------------------------
  test('publication fails closed without a financial provider (production default); drafts stay editable', async () => {
    const c = await eligibleCaptain();
    const d = await draft(c);
    policy.set(null);
    const a = await assess(c, d);
    assert.equal(a.publishable, false);
    assert.deepEqual(codes(a.blockers), ['FINANCIAL_POLICY_UNAVAILABLE']);
    assert.equal(a.commission.financialAvailable, false);
    assert.equal(a.commission.isExempt, null, 'no assumed exemption');
    assert.equal(a.commission.requiresAcknowledgement, false);
    const p = await publish(c, d, a, { acknowledgeCommission: true });
    assert.equal(p.body.error.code, 'PUBLICATION_BLOCKED');
    assert.equal((await patch(c.token, `/captain/trips/${d.id}`, { expectedVersion: 1, arrivalAt: isoAt(5, 8) })).status, 200, 'draft management continues');

    const plain = await buildRealApi(); // default adapter: disabled
    try {
      assert.equal(plain.s.publicationPolicy.name, 'disabled');
      const c2 = await signUp(plain, { app: 'captain' });
      const res = await request(plain.app).post(`${V1}/captain/trips/${d.id}/assessments`).set(k(c2.accessToken)).send({ expectedVersion: 2 });
      assert.equal(res.status, 404, 'still owner-scoped');
    } finally {
      await plain.close();
    }
  });

  test('eligibility blockers (re-evaluated live): policies, verification, services, compatibility, vehicle, documents, master data', async () => {
    const c = await eligibleCaptain();
    const d = await draft(c);
    const blockersNow = async () => codes((await assess(c, d)).blockers);
    assert.deepEqual(await blockersNow(), [], 'fully eligible');

    await t.prisma.captainProfile.update({ where: { id: c.captainId }, data: { verificationStatus: 'NEEDS_COMPLETION' } });
    assert.ok((await blockersNow()).includes('CAPTAIN_NOT_VERIFIED'));
    await t.prisma.captainProfile.update({ where: { id: c.captainId }, data: { verificationStatus: 'VERIFIED' } });

    await t.prisma.vehicle.update({ where: { id: c.vehicleId }, data: { verificationStatus: 'NEW' } });
    const vb = (await assess(c, d)).blockers.find((b) => b.code === 'VEHICLE_NOT_VERIFIED');
    assert.deepEqual(vb.services.sort(), ['LOCAL_SHIPPING', 'PASSENGER_RIDE'], 'reasons carry the services they block');
    await t.prisma.vehicle.update({ where: { id: c.vehicleId }, data: { verificationStatus: 'VERIFIED' } });

    await t.prisma.documentVersion.updateMany({ where: { document: { captainId: c.captainId } }, data: { expiresOn: new Date(Date.now() - DAY) } });
    assert.ok((await blockersNow()).includes('DOCUMENT_EXPIRED'), 'expired captain documents block publication');
    await t.prisma.documentVersion.updateMany({ where: { document: { captainId: c.captainId } }, data: { expiresOn: null } });

    await t.prisma.documentRequirementPolicy.updateMany({ where: { subject: 'CAPTAIN' }, data: { status: 'RETIRED', activeKey: null } });
    assert.ok((await blockersNow()).includes('DOCUMENT_POLICY_MISSING'), 'missing mandatory policy fails closed');
    await t.prisma.documentRequirementPolicy.updateMany({ where: { subject: 'CAPTAIN' }, data: { status: 'ACTIVE', activeKey: 'CAPTAIN' } });

    await t.prisma.transportMethodService.updateMany({ data: { isActive: false } });
    assert.ok((await blockersNow()).includes('COMPATIBILITY_NOT_CONFIGURED'));
    await t.prisma.transportMethodService.updateMany({ data: { isActive: true } });

    await t.prisma.service.update({ where: { code: 'LOCAL_SHIPPING' }, data: { isActive: false } });
    assert.ok((await blockersNow()).includes('SERVICE_INACTIVE'));
    await t.prisma.service.update({ where: { code: 'LOCAL_SHIPPING' }, data: { isActive: true } });

    await t.prisma.city.update({ where: { id: geo.alex.id }, data: { isActive: false } });
    assert.ok((await blockersNow()).includes('CITY_INACTIVE'));
    await t.prisma.city.update({ where: { id: geo.alex.id }, data: { isActive: true } });

    await t.prisma.user.update({ where: { id: c.userId }, data: { status: 'SUSPENDED' } });
    const suspended = await post(c.token, `/captain/trips/${d.id}/assessments`, { expectedVersion: d.version });
    assert.ok([401, 403].includes(suspended.status), 'suspended accounts cannot act');
    await t.prisma.user.update({ where: { id: c.userId }, data: { status: 'ACTIVE' } });

    policy.set(facts({ debtBlocked: true }));
    assert.deepEqual(await blockersNow(), ['DEBT_LIMIT_REACHED'], 'R-16/R-37: debt blocks new publication regardless of subscription');
    policy.set(facts({ debtBlocked: true, subscription: subscription(at(30)) }));
    assert.deepEqual(await blockersNow(), ['DEBT_LIMIT_REACHED']);
  });

  // ---------------------------------------- publication and acknowledgement ----------------------------------------
  test('exempt publication: covered schedule, no acknowledgement, assessment persisted (R-30, R-33)', async () => {
    const c = await eligibleCaptain();
    policy.set(facts({ subscription: subscription(at(30)) }));
    const d = await draft(c);
    const a = await assess(c, d);
    assert.deepEqual([a.publishable, a.commission.isExempt, a.commission.reason, a.commission.requiresAcknowledgement], [true, true, 'SUBSCRIPTION_COVERS', false]);
    assert.deepEqual([a.commission.subscriptionRef, a.commission.boundaryBasis, a.commission.commissionPolicyVersion, a.commission.debtPolicyVersion], ['sub-test-1', 'DEPARTURE', 3, 2]);
    const p = await publish(c, d, a);
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.deepEqual([p.body.data.trip.status, p.body.data.trip.version, p.body.data.trip.currentAssessmentId, p.body.data.acknowledgementId], ['PUBLISHED', 2, a.id, null]);
    assert.equal(await t.prisma.tripCommissionAcknowledgement.count(), 0);
    const hist = await t.prisma.tripStatusHistory.findMany({ where: { tripId: d.id }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(hist.map((h) => h.event), ['CREATED', 'PUBLISHED']);
    const ev = await t.prisma.outboxEvent.findFirst({ where: { eventType: 'trip.published' } });
    assert.equal(ev.payload.commissionExempt, true);
    const allPayloads = JSON.stringify(await t.prisma.outboxEvent.findMany({ where: { eventType: { startsWith: 'trip.' } } }));
    assert.ok(!allPayloads.includes('Synthetic Captain') && !allPayloads.includes('+20'), 'no personal data in trip events');
    assert.ok(await t.prisma.auditLog.findFirst({ where: { action: 'trip.published', resourceId: d.id } }));
    // R-34: later changes to the subscription do not touch a published exempt trip (no automatic reassessment)
    policy.set(facts());
    const after = (await get(c.token, `/captain/trips/${d.id}`)).body.data;
    assert.deepEqual([after.status, after.currentAssessment.id, after.currentAssessment.commission.isExempt], ['PUBLISHED', a.id, true]);
  });

  test('commission-bearing publication needs explicit acknowledgement bound to the assessment; replay and reuse', async () => {
    const c = await eligibleCaptain();
    policy.set(facts({ subscription: subscription(at(2)) })); // expires before departure (R-31)
    const sa = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const terms = await post(sa.token, '/admin/terms', { kind: 'COMMISSION', contentRef: 'legal/commission/v1 (synthetic test reference)' });
    assert.equal(terms.status, 201, JSON.stringify(terms.body));
    assert.equal((await post(sa.token, `/admin/terms/${terms.body.data.id}/activate`, {})).status, 200);

    const d = await draft(c);
    const a = await assess(c, d);
    assert.deepEqual([a.publishable, a.commission.isExempt, a.commission.reason, a.commission.requiresAcknowledgement], [true, false, 'SUBSCRIPTION_NOT_COVERING_SCHEDULE', true]);
    assert.equal((await publish(c, d, a)).body.error.code, 'COMMISSION_ACKNOWLEDGEMENT_REQUIRED');
    assert.equal((await publish(c, d, a, { acknowledgeCommission: false })).body.error.code, 'COMMISSION_ACKNOWLEDGEMENT_REQUIRED');
    const key = idemKey();
    const ok = await publish(c, d, a, { acknowledgeCommission: true }, key);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const replay = await publish(c, d, a, { acknowledgeCommission: true }, key);
    assert.equal(replay.status, 200);
    assert.equal(replay.headers['idempotency-replayed'], 'true');
    assert.deepEqual(replay.body.data, ok.body.data);
    const acks = await t.prisma.tripCommissionAcknowledgement.findMany();
    assert.equal(acks.length, 1, 'one acknowledgement');
    assert.deepEqual([acks[0].assessmentId, acks[0].tripVersion, acks[0].captainUserId, acks[0].termsDocumentId], [a.id, 1, c.userId, terms.body.data.id]);
    const reuse = await publish(c, { ...d, version: 2 }, a, { acknowledgeCommission: true });
    assert.equal(reuse.body.error.code, 'TRIP_NOT_DRAFT', 'an acknowledgement or assessment cannot be reused');
    // the database refuses a second acknowledgement for the same assessment
    await assert.rejects(t.prisma.tripCommissionAcknowledgement.create({ data: { assessmentId: a.id, tripId: d.id, tripVersion: 1, captainUserId: c.userId } }));
  });

  test('DEC-B1 boundary basis is a policy input; only the latest assessment can be used', async () => {
    const c = await eligibleCaptain();
    const d = await draft(c, { departureAt: isoAt(5), arrivalAt: isoAt(6) });
    policy.set(facts({ boundaryBasis: 'DEPARTURE', subscription: subscription(at(5, 12)) })); // expires mid-trip
    const byDeparture = await assess(c, d);
    assert.equal(byDeparture.commission.isExempt, true);
    policy.set(facts({ boundaryBasis: 'ARRIVAL', subscription: subscription(at(5, 12)) }));
    const byArrival = await assess(c, d);
    assert.deepEqual([byArrival.commission.isExempt, byArrival.commission.boundaryBasis, byArrival.previousAssessmentId], [false, 'ARRIVAL', byDeparture.id]);
    assert.equal(new Date(byArrival.commission.boundaryAt).getTime(), new Date(d.arrivalAt).getTime());
    assert.equal((await publish(c, d, byDeparture)).body.error.code, 'ASSESSMENT_SUPERSEDED');
    assert.equal((await publish(c, d, byArrival, { acknowledgeCommission: true })).status, 200);
  });

  test('stale assessments: trip edits, eligibility, provider and policy-version changes between assessment and publication', async () => {
    const c = await eligibleCaptain();
    policy.set(facts({ subscription: subscription(at(30)) }));
    const d = await draft(c);
    const a1 = await assess(c, d);
    const edited = (await patch(c.token, `/captain/trips/${d.id}`, { expectedVersion: 1, arrivalAt: isoAt(5, 6) })).body.data;
    const s1 = await publish(c, edited, a1);
    assert.equal(s1.body.error.code, 'ASSESSMENT_STALE', 'material edit invalidates the assessment');

    const a2 = await assess(c, edited);
    policy.set(facts()); // subscription gone between assessment and publication
    const s2 = await publish(c, edited, a2);
    assert.equal(s2.body.error.code, 'ASSESSMENT_STALE');
    assert.ok(s2.body.error.details[0].changed.includes('isExempt'));

    policy.set(facts({ subscription: subscription(at(30)) }));
    const a3 = await assess(c, edited);
    policy.set(facts({ subscription: subscription(at(30)), commissionPolicyVersion: 4 }));
    assert.deepEqual((await publish(c, edited, a3)).body.error.details[0].changed, ['commissionPolicyVersion']);

    policy.set(facts({ subscription: subscription(at(30)) }));
    const a4 = await assess(c, edited);
    await t.prisma.vehicle.update({ where: { id: c.vehicleId }, data: { verificationStatus: 'NEEDS_COMPLETION' } });
    const s4 = await publish(c, edited, a4);
    assert.equal(s4.body.error.code, 'ASSESSMENT_STALE', 'eligibility re-checked inside the publication transaction');
    assert.ok(s4.body.error.details.some((x) => x.code === 'VEHICLE_NOT_VERIFIED'));
    assert.equal((await t.prisma.trip.findUnique({ where: { id: d.id } })).status, 'DRAFT');
  });

  test('concurrent publication of one trip: exactly one wins', async () => {
    const c = await eligibleCaptain();
    policy.set(facts({ subscription: subscription(at(30)) }));
    const d = await draft(c);
    const a = await assess(c, d);
    const results = await Promise.all([publish(c, d, a), publish(c, d, a), publish(c, d, a)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
    assert.equal(await t.prisma.tripStatusHistory.count({ where: { tripId: d.id, event: 'PUBLISHED' } }), 1);
    assert.equal(await t.prisma.outboxEvent.count({ where: { eventType: 'trip.published' } }), 1);
  });

  // ------------------------------------------------ rescheduling ------------------------------------------------
  test('rescheduling: reassessment and new acknowledgement beyond the subscription (R-35); debt does not block it (R-16)', async () => {
    const c = await eligibleCaptain();
    policy.set(facts({ subscription: subscription(at(10)) }));
    const trip = await published(c, undefined, { ack: false });
    const first = await t.prisma.tripCommissionAssessment.findUnique({ where: { id: trip.currentAssessmentId } });
    assert.equal(first.isExempt, true);

    assert.equal((await post(c.token, `/captain/trips/${trip.id}/assessments`, { expectedVersion: trip.version, purpose: 'RESCHEDULE', departureAt: new Date(trip.departureAt).toISOString(), arrivalAt: new Date(trip.arrivalAt).toISOString() })).body.error.code, 'SCHEDULE_UNCHANGED');
    // within the subscription: still exempt, no acknowledgement
    const inside = await assess(c, trip, { purpose: 'RESCHEDULE', departureAt: isoAt(7), arrivalAt: isoAt(7, 3) });
    assert.deepEqual([inside.commission.isExempt, inside.commission.requiresAcknowledgement], [true, false]);
    const r1 = await post(c.token, `/captain/trips/${trip.id}/reschedule`, { expectedVersion: trip.version, assessmentId: inside.id });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    const t2 = r1.body.data.trip;
    assert.equal(t2.version, trip.version + 1);
    assert.equal(new Date(t2.departureAt).getTime(), new Date(inside.departureAt).getTime(), 'schedule applied from the assessment');

    // beyond the subscription: commission applies, new explicit acknowledgement required; debt recorded, not blocking
    policy.set(facts({ subscription: subscription(at(10)), debtBlocked: true }));
    const beyond = await assess(c, t2, { purpose: 'RESCHEDULE', departureAt: isoAt(20), arrivalAt: isoAt(20, 3) });
    assert.deepEqual([beyond.publishable, beyond.commission.isExempt, beyond.commission.reason, beyond.commission.requiresAcknowledgement, beyond.commission.debtBlocked], [true, false, 'SUBSCRIPTION_NOT_COVERING_SCHEDULE', true, true]);
    assert.equal((await post(c.token, `/captain/trips/${trip.id}/reschedule`, { expectedVersion: t2.version, assessmentId: beyond.id })).body.error.code, 'COMMISSION_ACKNOWLEDGEMENT_REQUIRED');
    const r2 = await post(c.token, `/captain/trips/${trip.id}/reschedule`, { expectedVersion: t2.version, assessmentId: beyond.id, acknowledgeCommission: true });
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
    assert.equal(r2.body.data.trip.currentAssessmentId, beyond.id);
    assert.ok(r2.body.data.acknowledgementId);
    // the original exempt assessment is untouched (immutable)
    assert.deepEqual(await t.prisma.tripCommissionAssessment.findUnique({ where: { id: first.id } }), first);
    assert.deepEqual((await t.prisma.tripStatusHistory.findMany({ where: { tripId: trip.id }, orderBy: { createdAt: 'asc' } })).map((h) => h.event), ['CREATED', 'PUBLISHED', 'RESCHEDULED', 'RESCHEDULED']);
    // drafts cannot be rescheduled; publication assessments cannot be used to reschedule
    const d = await draft(c);
    assert.equal((await post(c.token, `/captain/trips/${d.id}/assessments`, { expectedVersion: 1, purpose: 'RESCHEDULE', departureAt: isoAt(9), arrivalAt: isoAt(9, 1) })).body.error.code, 'TRIP_NOT_PUBLISHED');
  });

  // ---------------------------------------------- capacity and pricing ----------------------------------------------
  test('separate seat and cargo capacity; concurrent allocations never overbook; weight and parcel limits are exact', async () => {
    const c = await eligibleCaptain();
    policy.set(facts({ subscription: subscription(at(30)) }));
    const d = await draft(c);
    const rideSvc = await t.prisma.tripService.findFirst({ where: { tripId: d.id, service: { code: 'PASSENGER_RIDE' } } });
    const cargoSvc = await t.prisma.tripService.findFirst({ where: { tripId: d.id, service: { code: 'LOCAL_SHIPPING' } } });
    const cap = t.s.capacity;
    const inTx = (fn) => t.prisma.$transaction(fn, { isolationLevel: 'ReadCommitted' });
    await assert.rejects(inTx((tx) => cap.allocateSeats(tx, { tripServiceId: rideSvc.id, seats: 1 })), (e) => e.code === 'INSUFFICIENT_CAPACITY', 'drafts take no allocations');
    const a = await assess(c, d);
    assert.equal((await publish(c, d, a)).status, 200);

    const seatResults = await Promise.allSettled(Array.from({ length: 6 }, () => inTx((tx) => cap.allocateSeats(tx, { tripServiceId: rideSvc.id, seats: 1 }))));
    assert.equal(seatResults.filter((r) => r.status === 'fulfilled').length, 3, 'exactly max_seats allocations succeed');
    assert.ok(seatResults.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'INSUFFICIENT_CAPACITY'));
    const seats = await t.prisma.tripSeatCapacity.findUnique({ where: { tripServiceId: rideSvc.id } });
    assert.deepEqual([seats.maxSeats, seats.allocatedSeats], [3, 3]);
    const cargoUntouched = await t.prisma.tripCargoCapacity.findUnique({ where: { tripServiceId: cargoSvc.id } });
    assert.deepEqual([cargoUntouched.allocatedWeightKg.toFixed(3), cargoUntouched.allocatedParcels], ['0.000', 0], 'seats and cargo are independent');

    const cargo = await Promise.allSettled(Array.from({ length: 4 }, () => inTx((tx) => cap.allocateCargo(tx, { tripServiceId: cargoSvc.id, weightKg: '3.333', parcels: 1 }))));
    assert.equal(cargo.filter((r) => r.status === 'fulfilled').length, 2, 'the parcel limit (2) binds before weight');
    let row = await t.prisma.tripCargoCapacity.findUnique({ where: { tripServiceId: cargoSvc.id } });
    assert.deepEqual([row.allocatedWeightKg.toFixed(3), row.allocatedParcels], ['6.666', 2]);
    await assert.rejects(inTx((tx) => cap.allocateCargo(tx, { tripServiceId: cargoSvc.id, weightKg: '0.001', parcels: 1 })), (e) => e.code === 'INSUFFICIENT_CAPACITY');
    await assert.rejects(inTx((tx) => cap.allocateCargo(tx, { tripServiceId: cargoSvc.id, weightKg: 0.5, parcels: 1 })), (e) => e.code === 'VALIDATION_ERROR', 'float weights refused');
    await assert.rejects(inTx((tx) => cap.allocateSeats(tx, { tripServiceId: rideSvc.id, seats: 0 })), (e) => e.code === 'VALIDATION_ERROR');
    // the database itself refuses an overbooked or negative row
    await assert.rejects(t.prisma.$executeRawUnsafe('UPDATE trip_seat_capacity SET allocated_seats = max_seats + 1 WHERE trip_service_id = ?', rideSvc.id));
    await assert.rejects(t.prisma.$executeRawUnsafe('UPDATE trip_cargo_capacity SET allocated_weight_kg = -0.001 WHERE trip_service_id = ?', cargoSvc.id));
    row = await t.prisma.tripCargoCapacity.findUnique({ where: { tripServiceId: cargoSvc.id } });
    assert.equal(row.allocatedWeightKg.toFixed(3), '6.666');
  });

  test('proportional remaining price, repricing from the remaining baseline, capacity reduction and zero capacity', async () => {
    const c = await eligibleCaptain();
    policy.set(facts({ subscription: subscription(at(30)) }));
    const trip = await published(c);
    const rideSvc = await t.prisma.tripService.findFirst({ where: { tripId: trip.id, service: { code: 'PASSENGER_RIDE' } } });
    const cargoSvc = await t.prisma.tripService.findFirst({ where: { tripId: trip.id, service: { code: 'LOCAL_SHIPPING' } } });
    const inTx = (fn) => t.prisma.$transaction(fn, { isolationLevel: 'ReadCommitted' });
    const view = async () => (await get(c.token, `/captain/trips/${trip.id}`)).body.data;
    const v1 = await t.prisma.tripServicePriceVersion.findFirst({ where: { tripServiceId: rideSvc.id, version: 1 } });

    await inTx((tx) => t.s.capacity.allocateSeats(tx, { tripServiceId: rideSvc.id, seats: 1 }));
    let v = await view();
    assert.equal(svc(v, 'PASSENGER_RIDE').price.remainingFullPrice, '200.00', 'R-43 worked example: 300 x 2/3');
    await inTx((tx) => t.s.capacity.allocateCargo(tx, { tripServiceId: cargoSvc.id, weightKg: '2.500', parcels: 1 }));
    v = await view();
    assert.equal(svc(v, 'LOCAL_SHIPPING').price.remainingFullPrice, '112.50', '150 x 7.5/10');
    assert.equal(svc(v, 'LOCAL_SHIPPING').capacity.remainingWeightKg, '7.500');

    // reprice the remaining capacity: new immutable version, baseline = remaining (2 seats)
    const rp = await post(c.token, `/captain/trips/${trip.id}/services/PASSENGER_RIDE/revisions`, { expectedVersion: v.version, pricing: { fullCapacityPrice: '150.00', unitPrice: '80' } });
    assert.equal(rp.status, 201, JSON.stringify(rp.body));
    const ridePrice = svc(rp.body.data, 'PASSENGER_RIDE').price;
    assert.deepEqual([ridePrice.version, ridePrice.reason, ridePrice.baselineCapacityQty, ridePrice.baselineFullPrice, ridePrice.remainingFullPrice], [2, 'REPRICE', '2.000', '150.00', '150.00']);
    await inTx((tx) => t.s.capacity.allocateSeats(tx, { tripServiceId: rideSvc.id, seats: 1 }));
    assert.equal(svc(await view(), 'PASSENGER_RIDE').price.remainingFullPrice, '75.00');
    assert.deepEqual(await t.prisma.tripServicePriceVersion.findFirst({ where: { tripServiceId: rideSvc.id, version: 1 } }), v1, 'historical version unchanged (R-44)');

    // concurrent repricing: one winner
    const cur = await view();
    const [x, y] = await Promise.all([
      post(c.token, `/captain/trips/${trip.id}/services/LOCAL_SHIPPING/revisions`, { expectedVersion: cur.version, pricing: { unitPrice: '14' } }),
      post(c.token, `/captain/trips/${trip.id}/services/LOCAL_SHIPPING/revisions`, { expectedVersion: cur.version, pricing: { unitPrice: '13' } }),
    ]);
    assert.deepEqual([x.status, y.status].sort(), [201, 409]);

    // capacity can never drop below allocations (2 seats allocated)
    const now = await view();
    const below = await post(c.token, `/captain/trips/${trip.id}/services/PASSENGER_RIDE/revisions`, { expectedVersion: now.version, capacity: { seats: 1 }, pricing: { unitPrice: '80' } });
    assert.equal(below.body.error.code, 'CAPACITY_BELOW_ALLOCATED');
    const tooBig = await post(c.token, `/captain/trips/${trip.id}/services/PASSENGER_RIDE/revisions`, { expectedVersion: now.version, capacity: { seats: 5 }, pricing: { unitPrice: '80' } });
    assert.equal(tooBig.body.error.code, 'CAPACITY_EXCEEDS_VEHICLE');
    const grow = await post(c.token, `/captain/trips/${trip.id}/services/PASSENGER_RIDE/revisions`, { expectedVersion: now.version, capacity: { seats: 4 }, pricing: { fullCapacityPrice: '200.00' } });
    assert.equal(grow.status, 201, JSON.stringify(grow.body));
    const grown = svc(grow.body.data, 'PASSENGER_RIDE');
    assert.deepEqual([grown.capacity.remainingSeats, grown.price.reason, grown.price.baselineCapacityQty, grown.price.unitPrice], [2, 'CAPACITY_CHANGE', '2.000', null]);

    // zero remaining capacity: no division by zero, no new price version
    await inTx((tx) => t.s.capacity.allocateSeats(tx, { tripServiceId: rideSvc.id, seats: 2 }));
    const full = await view();
    assert.equal(svc(full, 'PASSENGER_RIDE').price.remainingFullPrice, '0.00');
    assert.equal((await post(c.token, `/captain/trips/${trip.id}/services/PASSENGER_RIDE/revisions`, { expectedVersion: full.version, pricing: { unitPrice: '1' } })).body.error.code, 'NO_REMAINING_CAPACITY');
    // allocated capacity blocks rescheduling until a policy exists (R-36)
    const ra = await post(c.token, `/captain/trips/${trip.id}/assessments`, { expectedVersion: full.version, purpose: 'RESCHEDULE', departureAt: isoAt(8), arrivalAt: isoAt(8, 2) });
    assert.equal(ra.status, 201);
    assert.equal((await post(c.token, `/captain/trips/${trip.id}/reschedule`, { expectedVersion: full.version, assessmentId: ra.body.data.id })).body.error.code, 'RESCHEDULE_BLOCKED_BY_ALLOCATIONS');
    // published trips cannot be edited as drafts
    assert.equal((await patch(c.token, `/captain/trips/${trip.id}`, { expectedVersion: full.version, arrivalAt: isoAt(9) })).body.error.code, 'TRIP_NOT_EDITABLE');
  });

  // ---------------------------------------------- admin, RBAC, terms ----------------------------------------------
  test('admin inspection: filters, search, pagination, narrow assessment permission, no captain contact data', async () => {
    const c = await eligibleCaptain();
    policy.set(facts({ subscription: subscription(at(30)) }));
    const pub = await published(c);
    await draft(c, { services: [ride(2)] });
    const sa = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const ops = await adminToken(t, { roles: ['OPERATIONS_MANAGER'] });
    const subs = await adminToken(t, { roles: ['SUBSCRIPTION_MANAGER'] });

    const all = await get(ops.token, '/admin/trips?page=1&pageSize=1');
    assert.equal(all.status, 200);
    assert.deepEqual([all.body.meta.total, all.body.data.length, all.body.meta.totalPages], [2, 1, 2]);
    assert.equal((await get(ops.token, '/admin/trips?status=PUBLISHED')).body.meta.total, 1);
    assert.equal((await get(ops.token, '/admin/trips?serviceCode=LOCAL_SHIPPING')).body.meta.total, 1);
    assert.equal((await get(ops.token, `/admin/trips?reference=${pub.reference.slice(0, 6).toLowerCase()}`)).body.meta.total >= 1, true);
    assert.equal((await get(ops.token, `/admin/trips?captainId=${c.captainId}&originCityId=${geo.cairo.id}`)).body.meta.total, 2);
    assert.equal((await get(ops.token, `/admin/trips?departureFrom=${encodeURIComponent(isoAt(30))}`)).body.meta.total, 0);

    const opsDetail = (await get(ops.token, `/admin/trips/${pub.id}`)).body.data;
    assert.equal(opsDetail.captain.fullName, 'Synthetic Captain');
    assert.equal(opsDetail.assessments, undefined, 'financial assessments hidden without trips.assessments.view');
    assert.ok(!JSON.stringify(opsDetail).includes('+20'), 'no phone numbers');
    assert.equal((await get(ops.token, `/admin/trips/${pub.id}/assessments`)).body.error.code, 'FORBIDDEN');
    const saDetail = (await get(sa.token, `/admin/trips/${pub.id}`)).body.data;
    assert.equal(saDetail.assessments.length, 1);
    assert.equal((await get(sa.token, `/admin/trips/${pub.id}/assessments`)).body.data.acknowledgements.length, 0);
    assert.equal((await get(subs.token, '/admin/trips')).body.error.code, 'FORBIDDEN');
    assert.equal((await get(sa.token, '/captain/trips')).body.error.code, 'WRONG_APP', 'admins cannot use captain trip endpoints (no bypass)');
    assert.equal((await post(sa.token, `/admin/trips/${pub.id}/publish`, {})).status, 404, 'no admin publication route');
    const roles = await t.prisma.role.findMany({ include: { permissions: { include: { permission: true } } } });
    const holders = (perm) => roles.filter((r) => r.permissions.some((p) => p.permission.code === perm)).map((r) => r.code);
    assert.deepEqual(holders('trips.assessments.view'), ['SUPER_ADMIN']);
    assert.deepEqual(holders('terms.manage'), ['SUPER_ADMIN']);
  });

  test('terms: versioned metadata, explicit immutable acceptance, app/kind isolation; nothing seeded (DEC-B10)', async () => {
    assert.equal(await t.prisma.termsDocument.count(), 0, 'no legal content seeded');
    const c = await signUp(t, { app: 'captain' });
    const cust = await signUp(t, { app: 'customer' });
    const sa = await adminToken(t, { roles: ['SUPER_ADMIN'] });
    const ops = await adminToken(t, { roles: ['OPERATIONS_MANAGER'] });
    assert.equal((await get(c.accessToken, '/terms/current?kind=CAPTAIN')).body.error.code, 'TERMS_NOT_AVAILABLE');
    assert.equal((await get(cust.accessToken, '/terms/current?kind=CAPTAIN')).body.error.code, 'TERMS_KIND_NOT_ALLOWED');
    assert.equal((await post(ops.token, '/admin/terms', { kind: 'CAPTAIN', contentRef: 'legal/captain/v1' })).body.error.code, 'FORBIDDEN');

    const v1 = (await post(sa.token, '/admin/terms', { kind: 'CAPTAIN', contentRef: 'legal/captain/v1', contentSha256: 'b'.repeat(64) })).body.data;
    assert.deepEqual([v1.version, v1.status], [1, 'DRAFT']);
    assert.equal((await post(c.accessToken, `/terms/${v1.id}/accept`, {})).body.error.code, 'TERMS_NOT_ACTIVE');
    assert.equal((await post(sa.token, `/admin/terms/${v1.id}/activate`, {})).status, 200);
    assert.equal((await post(sa.token, `/admin/terms/${v1.id}/activate`, {})).body.error.code, 'TERMS_NOT_DRAFT');
    assert.equal((await get(c.accessToken, '/terms/current?kind=CAPTAIN')).body.data.id, v1.id);
    const acc = await post(c.accessToken, `/terms/${v1.id}/accept`, {});
    assert.equal(acc.status, 201, JSON.stringify(acc.body));
    const again = await post(c.accessToken, `/terms/${v1.id}/accept`, {});
    assert.deepEqual([again.status, again.body.data.created, again.body.data.id], [200, false, acc.body.data.id]);
    assert.equal((await post(cust.accessToken, `/terms/${v1.id}/accept`, {})).body.error.code, 'TERMS_KIND_NOT_ALLOWED');
    assert.equal((await post(sa.token, `/terms/${v1.id}/accept`, {})).body.error.code, 'WRONG_APP');

    const v2 = (await post(sa.token, '/admin/terms', { kind: 'CAPTAIN', contentRef: 'legal/captain/v2' })).body.data;
    await post(sa.token, `/admin/terms/${v2.id}/activate`, {});
    const docs = await t.prisma.termsDocument.findMany({ orderBy: { version: 'asc' } });
    assert.deepEqual(docs.map((d) => [d.version, d.status]), [[1, 'RETIRED'], [2, 'ACTIVE']]);
    assert.equal((await post(c.accessToken, `/terms/${v1.id}/accept`, {})).body.error.code, 'TERMS_NOT_ACTIVE');
    const mine = (await get(c.accessToken, '/terms/acceptances')).body.data;
    assert.deepEqual(mine.map((m) => [m.version, m.appType]), [[1, 'CAPTAIN']], 'acceptance of v1 kept; v2 not assumed');
    await assert.rejects(t.prisma.userTermsAcceptance.create({ data: { userId: c.user.id, termsDocumentId: v1.id, appType: 'CAPTAIN' } }), 'one acceptance per user and version');
    await assert.rejects(t.prisma.termsDocument.update({ where: { id: v1.id }, data: { status: 'ACTIVE' } }), 'CHECK: only one coherent ACTIVE state');
  });

  // ------------------------------------------ atomicity, rollback, outage ------------------------------------------
  test('a failed publication rolls back completely (no status, acknowledgement, history, audit or event)', async () => {
    const c = await eligibleCaptain();
    policy.set(facts());
    const d = await draft(c);
    const a = await assess(c, d);
    const original = t.s.audit.record;
    t.s.audit.record = async (db, entry, ctx) => {
      if (entry.action === 'trip.published') throw new Error('injected failure');
      return original.call(t.s.audit, db, entry, ctx);
    };
    try {
      const r = await publish(c, d, a, { acknowledgeCommission: true });
      assert.equal(r.status, 500);
    } finally {
      t.s.audit.record = original;
    }
    assert.equal((await t.prisma.trip.findUnique({ where: { id: d.id } })).status, 'DRAFT');
    assert.equal(await t.prisma.tripCommissionAcknowledgement.count(), 0);
    assert.equal(await t.prisma.tripStatusHistory.count({ where: { event: 'PUBLISHED' } }), 0);
    assert.equal(await t.prisma.outboxEvent.count({ where: { eventType: 'trip.published' } }), 0);
    const ok = await publish(c, d, a, { acknowledgeCommission: true });
    assert.equal(ok.status, 200, 'the same assessment works after the failure');
  });

  test('Valkey outage: trip mutations fail closed (503) and recover', async () => {
    const failing = { kind: 'valkey', hit: async () => { throw Object.assign(new Error('connection refused'), { code: 'ECONNREFUSED' }); } };
    const down = await buildRealApi({ RATE_LIMIT_FAIL_MODE: 'closed' }, { storeOverride: failing, publicationPolicy: policy });
    try {
      const r = await request(down.app).post(`${V1}/captain/trips`).set({ 'Idempotency-Key': idemKey(), Authorization: 'Bearer x' }).send({});
      assert.equal(r.status, 503);
      assert.equal(r.body.error.code, 'RATE_LIMIT_UNAVAILABLE');
    } finally {
      await down.close();
    }
    const up = await buildRealApi({ RATE_LIMIT_FAIL_MODE: 'closed' }, { storeOverride: createValkeyRateLimitStore(() => t.valkey.ready('cache')), publicationPolicy: policy });
    try {
      const c = await signUp(up, { app: 'captain' });
      assert.equal((await request(up.app).get(`${V1}/captain/trips`).set(bearer(c.accessToken))).status, 200);
    } finally {
      await up.close();
    }
  });
});
