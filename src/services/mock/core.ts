import { getDb } from '@/mocks/db';
import type { Database } from '@/mocks/schema';
import type {
  BookingRequest, Captain, Customer, CustomerPackage, DeliveryIssue, Rating, Report, RideBooking, Shipment, Trip,
} from '@/types/domain';
import {
  packageStatus, publishingEligibility, remainingUsage, subscriptionStatus, tripCapacity, OPEN_REQUEST_STAGES,
  isShipmentActive, isRideActive,
} from '@/services/domain/rules';
import type {
  CaptainRow, CustomerRow, DeliveryIssueRow, ListParams, PackageRow, Paged, RatingRow, ReportRow, RequestRow, RideRow,
  ShipmentRow, SubscriptionRow, TripRow, AuditRow,
} from '@/services/contracts';
import { ServiceError } from '@/services/contracts';

/* ---------------- transport simulation ---------------- */
const ERROR_FLAG = 'khodny-simulate-errors';
export const simulateErrorsEnabled = () => typeof window !== 'undefined' && window.localStorage.getItem(ERROR_FLAG) === '1';
export const setSimulateErrors = (on: boolean) => window.localStorage.setItem(ERROR_FLAG, on ? '1' : '0');

/** Wrap a mock call: async latency, optional failure simulation, and deep clone (no shared references). */
export async function respond<T>(fn: () => T, latency: [number, number] = [180, 520]): Promise<T> {
  const ms = latency[0] + Math.random() * (latency[1] - latency[0]);
  await new Promise((r) => setTimeout(r, ms));
  if (simulateErrorsEnabled() && Math.random() < 0.35) throw new ServiceError('تعذّر الاتصال بالخادم التجريبي (محاكاة خطأ شبكة).');
  return structuredClone(fn());
}

/* ---------------- generic list querying ---------------- */
export function queryList<T>(
  items: T[],
  p: ListParams,
  cfg: { searchFields: (row: T) => (string | undefined)[]; filters?: Record<string, (row: T, value: string) => boolean>; sorters?: Record<string, (row: T) => string | number>; defaultSort?: { key: string; dir: 'asc' | 'desc' } },
): Paged<T> {
  let rows = items;
  const q = p.search?.trim().toLowerCase();
  if (q) rows = rows.filter((r) => cfg.searchFields(r).some((f) => f?.toLowerCase().includes(q)));
  for (const [key, value] of Object.entries(p.filters ?? {})) {
    if (!value || value === 'all') continue;
    const fn = cfg.filters?.[key];
    if (fn) rows = rows.filter((r) => fn(r, value));
  }
  const sort = p.sort ?? cfg.defaultSort;
  if (sort) {
    const get = cfg.sorters?.[sort.key] ?? ((r: T) => String((r as Record<string, unknown>)[sort.key] ?? ''));
    rows = [...rows].sort((a, b) => {
      const va = get(a), vb = get(b);
      const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'ar');
      return sort.dir === 'asc' ? c : -c;
    });
  }
  const pageSize = p.pageSize ?? 10;
  const page = Math.max(1, p.page ?? 1);
  const total = rows.length;
  return { items: pageSize >= 10000 ? rows : rows.slice((page - 1) * pageSize, page * pageSize), total, page, pageSize };
}

/* ---------------- lookups & enrichment ---------------- */
export function lookups(d: Database = getDb()) {
  const map = <T extends { id: string }>(arr: T[]) => new Map(arr.map((x) => [x.id, x]));
  return {
    d,
    customers: map(d.customers),
    captains: map(d.captains),
    trips: map(d.trips),
    cities: map(d.cities),
    categories: map(d.categories),
    templates: map(d.packageTemplates),
    plans: map(d.plans),
    admins: map(d.admins),
    subs: new Map(d.subscriptions.map((s) => [s.captainId, s])),
    countries: map(d.countries),
  };
}
export type Lookups = ReturnType<typeof lookups>;

export const routeLabel = (t: Trip) => `${t.origin.label} ← ${t.destination.label}`;
export const nameOf = (L: Lookups, id?: string) => (id ? L.customers.get(id)?.name ?? L.captains.get(id)?.name ?? L.admins.get(id)?.name ?? (id === 'SYSTEM' ? 'النظام' : id) : '—');

export function toTripRow(L: Lookups, t: Trip): TripRow {
  const reqs = L.d.requests.filter((r) => r.tripId === t.id);
  const cap = tripCapacity(t, L.d.requests, L.d.shipments, L.d.rides);
  return {
    ...t, captainName: L.captains.get(t.captainId)?.name ?? '—', requestsCount: reqs.length,
    confirmedCount: reqs.filter((r) => r.stage === 'confirmed').length,
    seatsLeft: t.passengers ? cap.seats.remaining : null, weightLeft: t.shipping ? cap.weight.remaining : null,
  };
}

export function toShipmentRow(L: Lookups, s: Shipment): ShipmentRow {
  const t = L.trips.get(s.tripId)!;
  return {
    ...s, customerName: L.customers.get(s.customerId)?.name ?? '—', captainName: L.captains.get(s.captainId)?.name ?? '—',
    route: routeLabel(t), transport: t.transport, publicTransportKind: t.publicTransportKind,
    categoryName: L.categories.get(s.categoryId)?.name ?? s.categoryId,
    originCountry: L.countries.get(t.origin.countryId)?.name ?? '', destinationCountry: L.countries.get(t.destination.countryId)?.name ?? '', tripStatus: t.status,
  };
}

export function toRideRow(L: Lookups, r: RideBooking): RideRow {
  const t = L.trips.get(r.tripId)!;
  const v = L.captains.get(r.captainId)?.vehicle;
  return {
    ...r, customerName: L.customers.get(r.customerId)?.name ?? '—', captainName: L.captains.get(r.captainId)?.name ?? '—',
    route: routeLabel(t), departAt: t.departAt, vehicleLabel: v ? `${v.model} · ${v.color}` : '—',
  };
}

export function toRequestRow(L: Lookups, r: BookingRequest): RequestRow {
  const t = L.trips.get(r.tripId)!;
  const current = [...r.offers].reverse().find((o) => o.status === 'current' || o.status === 'accepted') ?? r.offers[r.offers.length - 1];
  return {
    ...r, customerName: L.customers.get(r.customerId)?.name ?? '—', captainName: L.captains.get(r.captainId)?.name ?? '—',
    route: routeLabel(t), departAt: t.departAt, currentAmount: r.agreedPrice ?? current.amount, initialAmount: r.offers[0].amount, offersCount: r.offers.length,
  };
}

export function toCaptainRow(L: Lookups, c: Captain, now = Date.now()): CaptainRow {
  const sub = L.subs.get(c.id);
  const elig = publishingEligibility(c, sub, now);
  const ratings = L.d.ratings.filter((r) => r.captainId === c.id && r.flag?.status !== 'hidden');
  const trips = L.d.trips.filter((t) => t.captainId === c.id);
  return {
    ...c, cityName: L.cities.get(c.cityId)?.name ?? '—', subscriptionStatus: subscriptionStatus(sub, now), eligible: elig.eligible,
    eligibilityReasons: elig.reasons, ratingAvg: ratings.length ? +(ratings.reduce((s, r) => s + r.score, 0) / ratings.length).toFixed(1) : null,
    ratingsCount: ratings.length, tripsCount: trips.length, activeTrips: trips.filter((t) => t.status === 'upcoming' || t.status === 'ongoing').length,
  };
}

export function toCustomerRow(L: Lookups, c: Customer, now = Date.now()): CustomerRow {
  const reqs = L.d.requests.filter((r) => r.customerId === c.id);
  const pkgs = L.d.customerPackages.filter((p) => p.customerId === c.id).sort((a, b) => b.activatedAt.localeCompare(a.activatedAt));
  const s = L.d.settings.packages;
  const active = L.d.shipments.filter((x) => x.customerId === c.id && isShipmentActive(x)).length + L.d.rides.filter((x) => x.customerId === c.id && isRideActive(x)).length;
  return {
    ...c, cityName: L.cities.get(c.cityId)?.name ?? '—', bookingsCount: reqs.length, activeBookings: active,
    packageStatus: pkgs[0] ? packageStatus(pkgs[0], now, s.nearExpiryDays, s.nearExhaustionPercent) : 'none',
    ratingsGiven: L.d.ratings.filter((r) => r.customerId === c.id).length,
    openReports: L.d.reports.filter((r) => r.links.some((l) => l.id === c.id) && (r.status === 'open' || r.status === 'in_review')).length,
  };
}

export function toPackageRow(L: Lookups, p: CustomerPackage, now = Date.now()): PackageRow {
  const s = L.d.settings.packages;
  return {
    ...p, customerName: L.customers.get(p.customerId)?.name ?? '—', templateName: L.templates.get(p.templateId)?.name ?? '—',
    status: packageStatus(p, now, s.nearExpiryDays, s.nearExhaustionPercent), remaining: remainingUsage(p), activatedByName: nameOf(L, p.activatedBy),
  };
}

export function toSubscriptionRow(L: Lookups, captainId: string, now = Date.now()): SubscriptionRow {
  const sub = L.subs.get(captainId)!;
  const c = L.captains.get(captainId)!;
  const status = subscriptionStatus(sub, now, L.d.settings.subscriptions.expiryReminderDays);
  return {
    ...sub, captainName: c.name, captainVerified: c.verification.status === 'verified', planName: sub.planId ? L.plans.get(sub.planId)?.name ?? '—' : '—',
    status, eligible: publishingEligibility(c, sub, now).eligible,
    daysLeft: sub.endAt ? Math.ceil((new Date(sub.endAt).getTime() - now) / 86400000) : null,
  };
}

export function toReportRow(L: Lookups, r: Report): ReportRow {
  return { ...r, assigneeName: r.assigneeId ? L.admins.get(r.assigneeId)?.name : undefined, reporterName: r.reporter.role === 'system' ? 'النظام' : nameOf(L, r.reporter.id) };
}

export function toIssueRow(L: Lookups, i: DeliveryIssue): DeliveryIssueRow {
  const s = L.d.shipments.find((x) => x.id === i.shipmentId)!;
  return { ...i, shipment: toShipmentRow(L, s) };
}

export const toRatingRow = (L: Lookups, r: Rating): RatingRow => ({ ...r, customerName: L.customers.get(r.customerId)?.name ?? '—', captainName: L.captains.get(r.captainId)?.name ?? '—' });
export const toAuditRow = (L: Lookups, a: AuditRow | Database['audit'][number]): AuditRow => ({ ...a, actorName: nameOf(L, a.actorId) });

export const isOpenRequest = (r: BookingRequest) => OPEN_REQUEST_STAGES.includes(r.stage);
