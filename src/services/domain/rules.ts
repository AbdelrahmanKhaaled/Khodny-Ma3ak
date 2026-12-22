/** Pure business rules derived from the SRS. No UI, no storage. */
import type {
  BookingRequest, Captain, CaptainSubscription, CustomerPackage, CustomerPackageStatus, RequestStage, RideBooking,
  RideStatus, Shipment, ShipmentStatus, SubscriptionStatus, Trip,
} from '@/types/domain';

const DAY = 86400000;
const ts = (iso?: string) => (iso ? new Date(iso).getTime() : 0);

/** SRS §8.7 — package lifecycle. */
export function packageStatus(p: CustomerPackage, now = Date.now(), nearExpiryDays = 5, nearExhaustPct = 80): CustomerPackageStatus {
  if (p.deactivatedAt) return 'deactivated';
  if (ts(p.expiresAt) < now) return 'expired';
  if (p.usageLimit !== null && p.used >= p.usageLimit) return 'exhausted';
  if (ts(p.expiresAt) - now < nearExpiryDays * DAY) return 'near_expiry';
  if (p.usageLimit !== null && (p.used / p.usageLimit) * 100 >= nearExhaustPct) return 'near_expiry';
  return 'active';
}
export const remainingUsage = (p: CustomerPackage) => (p.usageLimit === null ? null : Math.max(0, p.usageLimit - p.used));

/** FR-SUB-001 — subscription status (activation policy itself is pending DEC-02). */
export function subscriptionStatus(s: CaptainSubscription | undefined, now = Date.now(), expiringDays = 7): SubscriptionStatus {
  if (!s || !s.endAt) return 'not_activated';
  if (s.suspended) return 'suspended';
  if (ts(s.endAt) < now) return 'expired';
  if (ts(s.endAt) - now < expiringDays * DAY) return 'expiring';
  return 'active';
}

/** BR-023 / §8.6 — publishing eligibility = verified + subscribed (+ account active). */
export function publishingEligibility(c: Captain, s: CaptainSubscription | undefined, now = Date.now()) {
  const sub = subscriptionStatus(s, now);
  const verified = c.verification.status === 'verified';
  const subscribed = sub === 'active' || sub === 'expiring';
  const active = c.status === 'active';
  const reasons: string[] = [];
  if (!verified) reasons.push('الهوية غير موثّقة');
  if (!subscribed) reasons.push('لا يوجد اشتراك فعّال');
  if (!active) reasons.push('الحساب موقوف');
  return { eligible: verified && subscribed && active, verified, subscribed, active, reasons };
}

export const OPEN_REQUEST_STAGES: RequestStage[] = ['new', 'negotiating', 'price_agreed', 'awaiting_final_confirmation'];
export const TERMINAL_REQUEST_STAGES: RequestStage[] = ['rejected', 'cancelled_by_customer', 'confirmation_failed', 'insufficient_capacity'];

/** §8.3 main path (12 stages incl. terminal). */
export const SHIPMENT_MAIN_PATH: ShipmentStatus[] = [
  'confirmed', 'awaiting_pickup', 'ready_for_pickup', 'picked_up', 'in_transit', 'arrived',
  'awaiting_delivery_confirmation', 'verifying', 'delivered',
];
export const SHIPMENT_TERMINAL_FAIL: ShipmentStatus[] = ['pickup_failed', 'delivery_failed', 'cancelled'];
export const SHIPMENT_IN_EXECUTION: ShipmentStatus[] = ['picked_up', 'in_transit', 'arrived', 'awaiting_delivery_confirmation', 'verifying'];
export const SHIPMENT_ACTIVE: ShipmentStatus[] = ['confirmed', 'awaiting_pickup', 'ready_for_pickup', ...SHIPMENT_IN_EXECUTION];

export const isShipmentActive = (s: Shipment) => SHIPMENT_ACTIVE.includes(s.status);
/** FR-TRACK-008 — tracking only for shipments in their execution window. */
export const isTrackingEligible = (s: Shipment) => SHIPMENT_IN_EXECUTION.includes(s.status);

export const RIDE_MAIN_PATH: RideStatus[] = ['confirmed', 'upcoming', 'ongoing', 'completed'];
export const isRideActive = (r: RideBooking) => ['confirmed', 'upcoming', 'ongoing'].includes(r.status);

/** FR-NEG-009 / C2 "Capacity Summary": total, confirmed, requested, remaining. */
export function tripCapacity(trip: Trip, requests: BookingRequest[], shipments: Shipment[], rides: RideBooking[]) {
  const onTrip = requests.filter((r) => r.tripId === trip.id);
  const liveShipments = shipments.filter((s) => s.tripId === trip.id && s.status !== 'cancelled' && s.status !== 'pickup_failed');
  const liveRides = rides.filter((r) => r.tripId === trip.id && r.status !== 'cancelled');
  const pending = onTrip.filter((r) => OPEN_REQUEST_STAGES.includes(r.stage));
  const seatsTotal = trip.passengers?.seats ?? 0;
  const seatsConfirmed = liveRides.reduce((s, r) => s + r.passengers, 0);
  const seatsRequested = pending.reduce((s, r) => s + (r.seatsRequested ?? 0), 0);
  const weightTotal = trip.shipping?.maxWeightKg ?? 0;
  const weightConfirmed = liveShipments.reduce((s, x) => s + x.weightKg, 0);
  const weightRequested = pending.reduce((s, r) => s + (r.shipment?.weightKg ?? 0), 0);
  const piecesTotal = trip.shipping?.maxPieces ?? 0;
  const piecesConfirmed = liveShipments.reduce((s, x) => s + x.pieces, 0);
  return {
    seats: { total: seatsTotal, confirmed: seatsConfirmed, requested: seatsRequested, remaining: Math.max(0, seatsTotal - seatsConfirmed) },
    weight: { total: weightTotal, confirmed: +weightConfirmed.toFixed(1), requested: +weightRequested.toFixed(1), remaining: Math.max(0, +(weightTotal - weightConfirmed).toFixed(1)) },
    pieces: { total: piecesTotal, confirmed: piecesConfirmed, remaining: Math.max(0, piecesTotal - piecesConfirmed) },
    counts: {
      confirmed: onTrip.filter((r) => r.stage === 'confirmed').length,
      negotiating: onTrip.filter((r) => r.stage === 'negotiating' || r.stage === 'price_agreed' || r.stage === 'awaiting_final_confirmation').length,
      new: onTrip.filter((r) => r.stage === 'new').length,
    },
  };
}

/** The agreed price is always the last accepted offer (AC-01). */
export function agreedFromOffers(r: BookingRequest): number | undefined {
  const accepted = [...r.offers].reverse().find((o) => o.status === 'accepted');
  return accepted?.amount;
}

/** Trip services offered — rides only when passengers config exists (never for public transport). */
export function tripServices(t: Trip) {
  const s: ('local_shipping' | 'international_shipping' | 'passenger_rides')[] = [];
  if (t.shipping) s.push(t.type === 'international' ? 'international_shipping' : 'local_shipping');
  if (t.passengers && t.transport === 'private_vehicle') s.push('passenger_rides');
  return s;
}
