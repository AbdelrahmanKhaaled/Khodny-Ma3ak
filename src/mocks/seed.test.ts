import { describe, expect, it } from 'vitest';
import { createSeed } from './seed';
import { packageStatus, publishingEligibility, subscriptionStatus, tripCapacity, agreedFromOffers } from '@/services/domain/rules';

const db = createSeed(Date.UTC(2026, 11, 13, 10, 0));
const NOW = Date.UTC(2026, 11, 13, 10, 0);

describe('seed integrity & SRS business rules', () => {
  it('is deterministic', () => {
    const again = createSeed(Date.UTC(2026, 11, 13, 10, 0));
    expect(again.requests.map((r) => r.id)).toEqual(db.requests.map((r) => r.id));
  });

  it('contains the SRS mock identifiers with their documented states', () => {
    const trip = db.trips.find((t) => t.id === 'TR-2041')!;
    expect(trip.status).toBe('ongoing');
    expect(db.shipments.find((s) => s.id === 'KM-10245')!.status).toBe('delivered');
    expect(db.shipments.find((s) => s.id === 'KM-10252')!.status).toBe('in_transit');
    expect(db.requests.find((r) => r.id === 'KM-10245')!.agreedPrice).toBe(56);
    expect(db.requests.find((r) => r.id === 'RD-3104')!.agreedPrice).toBe(55);
    expect(db.requests.find((r) => r.id === 'RD-3115')!.stage).toBe('insufficient_capacity');
    expect(db.rides.find((r) => r.id === 'RD-3109')!.agreedPrice).toBe(60);
    expect(db.trips.find((t) => t.id === 'TR-2063')!.transport).toBe('public_transport');
    for (const id of ['TR-2057', 'KM-10260', 'KM-20455', 'KM-20318']) {
      expect([...db.trips, ...db.requests].some((x) => x.id === id)).toBe(true);
    }
  });

  it('trip status stays independent of booking statuses (BR-011, DEC-08)', () => {
    const shipments = db.shipments.filter((s) => s.tripId === 'TR-2041');
    expect(shipments.some((s) => s.status === 'delivered')).toBe(true);
    expect(db.trips.find((t) => t.id === 'TR-2041')!.status).toBe('ongoing');
  });

  it('public transport & international trips never offer passenger seats (BR-006/007)', () => {
    db.trips.filter((t) => t.transport !== 'private_vehicle' || t.type === 'international').forEach((t) => expect(t.passengers).toBeUndefined());
  });

  it('captains have vehicle data only when they provide passenger rides (BR-009)', () => {
    db.captains.forEach((c) => expect(!!c.vehicle).toBe(c.services.includes('passenger_rides')));
  });

  it('rides carry no receiver or delivery-code data (BR-014)', () => {
    db.rides.forEach((r) => {
      expect(r).not.toHaveProperty('receiver');
      expect(r).not.toHaveProperty('deliveryAttempts');
    });
  });

  it('no delivery code is ever stored (NFR-SEC-04)', () => {
    const json = JSON.stringify(db.shipments);
    expect(json).not.toMatch(/"code"|otp|deliveryCode/i);
  });

  it('delivered shipments always end with a successful verification (BR-012)', () => {
    db.shipments.filter((s) => s.status === 'delivered').forEach((s) => expect(s.deliveryAttempts.at(-1)?.result).toBe('success'));
  });

  it('tracking ends after delivery with no retained positions (FR-TRACK-007)', () => {
    db.shipments.filter((s) => s.status === 'delivered').forEach((s) => {
      expect(s.tracking.state).toBe('ended');
      expect(s.tracking.reportedPoints).toHaveLength(0);
    });
  });

  it('agreed price equals the last accepted offer (AC-01)', () => {
    db.requests.filter((r) => r.agreedPrice !== undefined).forEach((r) => expect(r.agreedPrice).toBe(agreedFromOffers(r)));
  });

  it('confirmed bookings never exceed trip seat capacity (FR-NEG-009)', () => {
    db.trips.filter((t) => t.passengers).forEach((t) => {
      const cap = tripCapacity(t, db.requests, db.shipments, db.rides);
      expect(cap.seats.confirmed).toBeLessThanOrEqual(cap.seats.total);
    });
  });

  it('only verified captains publish trips (BR-023)', () => {
    db.trips.forEach((t) => expect(db.captains.find((c) => c.id === t.captainId)!.verification.status).toBe('verified'));
  });

  it('packages have no price fields and are admin-activated (BR-019/020)', () => {
    db.customerPackages.forEach((p) => {
      expect(p).not.toHaveProperty('price');
      expect(p.activatedBy).toMatch(/^AD-/);
    });
  });
});

describe('domain rules', () => {
  it('derives package statuses', () => {
    const base = { id: 'x', customerId: 'c', templateId: 't', activatedBy: 'AD-01', activatedAt: new Date(NOW - 86400000).toISOString() };
    expect(packageStatus({ ...base, usageLimit: 10, used: 2, expiresAt: new Date(NOW + 20 * 86400000).toISOString() }, NOW)).toBe('active');
    expect(packageStatus({ ...base, usageLimit: 10, used: 10, expiresAt: new Date(NOW + 20 * 86400000).toISOString() }, NOW)).toBe('exhausted');
    expect(packageStatus({ ...base, usageLimit: 10, used: 1, expiresAt: new Date(NOW - 1000).toISOString() }, NOW)).toBe('expired');
    expect(packageStatus({ ...base, usageLimit: null, used: 1, expiresAt: new Date(NOW + 2 * 86400000).toISOString() }, NOW)).toBe('near_expiry');
  });

  it('derives subscription status and eligibility', () => {
    expect(subscriptionStatus(undefined, NOW)).toBe('not_activated');
    const cap = db.captains.find((c) => c.verification.status !== 'verified')!;
    expect(publishingEligibility(cap, undefined, NOW).eligible).toBe(false);
  });
});
