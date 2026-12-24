import type { AdminActivity, ServiceType, ShipmentStatus } from '@/types/domain';
import { t } from '@/i18n';
import { SERVICES } from '@/types/domain';
import type { DashboardService, OverviewData } from '@/services/contracts';
import { isRideActive, isShipmentActive, isTrackingEligible, packageStatus, subscriptionStatus } from '@/services/domain/rules';
import { buckets, countIn, inRange, pctDelta, rangeBounds, stockAt, sumIn } from './analytics';
import { isOpenRequest, lookups, respond, toCaptainRow, toIssueRow, toReportRow, toRequestRow, toShipmentRow } from './core';

const serviceOf = (id: string, svc: ServiceType) => svc ?? (id.startsWith('RD') ? 'passenger_rides' : 'local_shipping');

export const dashboardMock: DashboardService = {
  overview: (range) =>
    respond(() => {
      const L = lookups();
      const { d } = L;
      const now = Date.now();
      const bs = buckets(range, now);
      const cur = rangeBounds(range, now);
      const prev = rangeBounds(range, now, 1);
      const flow = <T,>(items: T[], date: (x: T) => string | undefined) => {
        const c = items.filter((x) => inRange(date(x), cur)).length;
        const p = items.filter((x) => inRange(date(x), prev)).length;
        return { delta: pctDelta(c, p), spark: countIn(items, date, bs) };
      };
      const verified = d.captains.filter((c) => c.verification.status === 'verified');
      const pending = d.captains.filter((c) => c.verification.status !== 'verified');
      const subStatuses = d.subscriptions.map((s) => subscriptionStatus(s, now));
      const activePkgs = d.customerPackages.filter((p) => ['active', 'near_expiry'].includes(packageStatus(p, now)));
      const openReports = d.reports.filter((r) => ['open', 'in_review', 'awaiting_info'].includes(r.status));

      const kpis: OverviewData['kpis'] = {
        customers: { value: d.customers.length, ...flow(d.customers, (c) => c.joinedAt) },
        captains: { value: d.captains.length, ...flow(d.captains, (c) => c.joinedAt) },
        verifiedCaptains: { value: verified.length, ...flow(verified, (c) => c.verification.reviewedAt) },
        pendingVerification: { value: pending.length, ...flow(pending, (c) => c.verification.submittedAt) },
        activeShipments: { value: d.shipments.filter(isShipmentActive).length, ...flow(d.shipments, (s) => s.createdAt) },
        upcomingTrips: { value: d.trips.filter((t) => t.status === 'upcoming').length, ...flow(d.trips, (t) => t.createdAt) },
        ongoingTrips: { value: d.trips.filter((t) => t.status === 'ongoing').length, ...flow(d.trips, (t) => t.departAt) },
        activeRides: { value: d.rides.filter(isRideActive).length, ...flow(d.rides, (r) => r.createdAt) },
        activePackages: { value: activePkgs.length, ...flow(d.customerPackages, (p) => p.activatedAt) },
        activeSubscriptions: { value: subStatuses.filter((s) => s === 'active' || s === 'expiring').length, ...flow(d.subscriptions.flatMap((s) => s.history.filter((h) => h.action === 'activated' || h.action === 'renewed')), (h) => h.at) },
        openReports: { value: openReports.length, ...flow(d.reports, (r) => r.createdAt) },
        openNegotiations: { value: d.requests.filter(isOpenRequest).length, ...flow(d.requests, (r) => r.createdAt) },
      };

      const confirmed = d.requests.filter((r) => r.confirmedAt);
      const bookingsSeries = bs.map((b, i) => ({
        label: b.label,
        local_shipping: countIn(confirmed.filter((r) => r.service === 'local_shipping'), (r) => r.confirmedAt, [b])[0],
        international_shipping: countIn(confirmed.filter((r) => r.service === 'international_shipping'), (r) => r.confirmedAt, [b])[0],
        passenger_rides: countIn(confirmed.filter((r) => r.service === 'passenger_rides'), (r) => r.confirmedAt, [b])[0],
        requests: countIn(d.requests, (r) => r.createdAt, [b])[0],
        idx: i,
      }));
      const inCur = confirmed.filter((r) => inRange(r.confirmedAt, cur));
      const serviceSplit = SERVICES.map((s) => ({ service: s, value: inCur.filter((r) => serviceOf(r.id, r.service) === s).length }));

      const custStock = stockAt(d.customers, (c) => c.joinedAt, () => undefined, bs);
      const capStock = stockAt(d.captains, (c) => c.joinedAt, () => undefined, bs);
      const verStock = stockAt(verified, (c) => c.verification.reviewedAt, () => undefined, bs);
      const growthSeries = bs.map((b, i) => ({ label: b.label, customers: custStock[i], captains: capStock[i], verified: verStock[i] }));

      const done = (s: string) => ['delivered', 'completed'].includes(s);
      const failed = (s: string) => ['delivery_failed', 'pickup_failed', 'cancelled', 'failed'].includes(s);
      const finished = [
        ...d.shipments.map((s) => ({ service: s.service as ServiceType, status: s.status, at: s.deliveredAt ?? s.timeline[s.timeline.length - 1]?.at })),
        ...d.rides.map((r) => ({ service: 'passenger_rides' as ServiceType, status: r.status, at: r.completedAt ?? r.cancellation?.at ?? r.timeline[r.timeline.length - 1]?.at })),
      ].filter((x) => (done(x.status) || failed(x.status)) && inRange(x.at, { start: rangeBounds('90d', now).start, end: cur.end }));
      const completion = SERVICES.map((s) => {
        const items = finished.filter((x) => x.service === s);
        const c = items.filter((x) => done(x.status)).length;
        const f = items.filter((x) => failed(x.status)).length;
        return { service: s, completed: c, failed: f, rate: c + f ? Math.round((c / (c + f)) * 1000) / 10 : 0 };
      });

      const subEvents = d.subscriptions.flatMap((s) => s.history);
      const activeStock = bs.map((b) => d.subscriptions.filter((s) => s.history.some((h) => (h.action === 'activated' || h.action === 'renewed') && h.at <= b.end) && (!s.endAt || s.endAt > b.end || s.endAt > b.start)).length);
      const revenue = sumIn(subEvents.filter((h) => h.amount), (h) => h.at, (h) => h.amount ?? 0, bs);
      const renewals = countIn(subEvents.filter((h) => h.action === 'renewed'), (h) => h.at, bs);
      const activations = countIn(subEvents.filter((h) => h.action === 'activated'), (h) => h.at, bs);
      const subscriptionSeries = bs.map((b, i) => ({ label: b.label, active: activeStock[i], revenue: revenue[i], renewals: renewals[i], activations: activations[i] }));

      const recentRequests = [...d.requests].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 8).map((r) => toRequestRow(L, r));
      const verificationQueue = d.captains
        .filter((c) => c.verification.status === 'under_review' || c.verification.status === 'new_pending' || c.verification.status === 'needs_completion')
        .sort((a, b) => a.verification.submittedAt.localeCompare(b.verification.submittedAt)).slice(0, 6).map((c) => toCaptainRow(L, c, now));
      const prio = { critical: 0, high: 1, medium: 2, low: 3 } as const;
      const incidents = openReports.sort((a, b) => prio[a.priority] - prio[b.priority] || b.createdAt.localeCompare(a.createdAt)).slice(0, 6).map((r) => toReportRow(L, r));
      const deliveryIssues = d.deliveryIssues.filter((i) => i.status !== 'resolved').slice(0, 4).map((i) => toIssueRow(L, i));

      const activity: AdminActivity[] = [
        ...d.requests.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 10).map((r) => ({
          id: `a-${r.id}`, at: r.updatedAt, kind: (r.stage === 'confirmed' ? 'booking' : 'negotiation') as AdminActivity['kind'],
          text: r.stage === 'confirmed' ? `تأكيد الحجز ${r.id} بسعر ${r.agreedPrice} ج.م` : `${r.id}: ${r.offers[r.offers.length - 1].by === 'customer' ? 'عرض من العميل' : 'عرض من الكابتن'} ${r.offers[r.offers.length - 1].amount} ج.م`,
          link: `/negotiations/${r.id}`,
        })),
        ...d.shipments.flatMap((s) => s.timeline.slice(-1).map((e) => ({ id: `s-${e.id}`, at: e.at, kind: 'shipment' as const, text: `الشحنة ${s.id}: ${t.shipmentStatus[e.label as ShipmentStatus] ?? e.label}`, link: `/shipments/${s.id}` }))),
        ...d.captains.flatMap((c) => c.verification.history.slice(-1).map((e) => ({ id: `v-${e.id}`, at: e.at, kind: 'verification' as const, text: `التحقق — ${c.name}: ${t.verificationStatus[e.status]}`, link: `/captains/${c.id}` }))),
        ...d.reports.map((r) => ({ id: `r-${r.id}`, at: r.createdAt, kind: 'report' as const, text: `بلاغ ${r.id}: ${r.title}`, link: `/reports/${r.id}` })),
        ...d.customerPackages.map((p) => ({ id: `p-${p.id}`, at: p.activatedAt, kind: 'package' as const, text: `تفعيل ${L.templates.get(p.templateId)?.name} للعميل ${L.customers.get(p.customerId)?.name}`, link: `/packages` })),
      ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 14);

      const trackingSample = d.shipments.filter(isTrackingEligible).map((s) => toShipmentRow(L, s)).sort((a, b) => (b.tracking.lastReportedAt ?? '').localeCompare(a.tracking.lastReportedAt ?? '')).slice(0, 8);
      const today = new Date(now);
      today.setHours(0, 0, 0, 0);
      const t0 = today.toISOString();
      return {
        range, generatedAt: new Date(now).toISOString(), kpis, bookingsSeries, serviceSplit, growthSeries, completion, subscriptionSeries,
        recentRequests, verificationQueue, incidents, deliveryIssues, activity, trackingSample,
        todayHighlights: {
          departuresToday: d.trips.filter((t) => t.departAt >= t0 && t.departAt <= new Date(today.getTime() + 86400000).toISOString()).length,
          deliveriesToday: d.shipments.filter((s) => (s.deliveredAt ?? '') >= t0).length,
          newRequestsToday: d.requests.filter((r) => r.createdAt >= t0).length,
          trackingActive: d.shipments.filter((s) => s.tracking.state === 'updating').length,
        },
      } satisfies OverviewData;
    }, [350, 700]),
};
