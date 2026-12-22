import { audit, currentActor, mutate } from '@/mocks/db';
import type { DeliveryIssuesService, NegotiationsService, RidesService, ShipmentsService, TrackingService, TripsService } from '@/services/contracts';
import { ServiceError } from '@/services/contracts';
import type { RequestStage } from '@/types/domain';
import { isTrackingEligible, tripCapacity } from '@/services/domain/rules';
import {
  lookups, queryList, respond, toCaptainRow, toIssueRow, toRatingRow, toReportRow, toRequestRow, toRideRow, toShipmentRow, toTripRow,
} from './core';

export const tripsMock: TripsService = {
  list: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.trips.map((t) => toTripRow(L, t));
      return queryList(rows, p, {
        searchFields: (r) => [r.id, r.captainName, r.origin.label, r.destination.label],
        filters: {
          status: (r, v) => r.status === v,
          type: (r, v) => r.type === v,
          transport: (r, v) => r.transport === v,
          kind: (r, v) => (v === 'domestic_private' ? r.type === 'domestic' && r.transport === 'private_vehicle' : v === 'domestic_public' ? r.transport === 'public_transport' : r.type === 'international'),
          captain: (r, v) => r.captainId === v,
          disrupted: (r, v) => (v === 'yes' ? !!r.disrupted : true),
        },
        sorters: { departAt: (r) => r.departAt, requests: (r) => r.requestsCount, id: (r) => r.id },
        defaultSort: { key: 'departAt', dir: 'desc' },
      });
    }),
  get: (id) =>
    respond(() => {
      const L = lookups();
      const t = L.trips.get(id);
      if (!t) throw new ServiceError('الرحلة غير موجودة', 'not_found');
      return {
        trip: toTripRow(L, t),
        captain: toCaptainRow(L, L.captains.get(t.captainId)!),
        requests: L.d.requests.filter((r) => r.tripId === id).map((r) => toRequestRow(L, r)),
        shipments: L.d.shipments.filter((s) => s.tripId === id).map((s) => toShipmentRow(L, s)),
        rides: L.d.rides.filter((r) => r.tripId === id).map((r) => toRideRow(L, r)),
        capacity: tripCapacity(t, L.d.requests, L.d.shipments, L.d.rides),
        categories: L.d.categories,
        reports: L.d.reports.filter((r) => r.links.some((l) => l.id === id)).map((r) => toReportRow(L, r)),
      };
    }),
};

const shipmentFilters = {
  service: (r: ReturnType<typeof toShipmentRow>, v: string) => r.service === v,
  status: (r: ReturnType<typeof toShipmentRow>, v: string) => (v === 'active' ? !['delivered', 'cancelled', 'pickup_failed', 'delivery_failed'].includes(r.status) : v === 'failed' ? ['pickup_failed', 'delivery_failed'].includes(r.status) : r.status === v),
  transport: (r: ReturnType<typeof toShipmentRow>, v: string) => (v === 'public_transport_train' ? r.publicTransportKind === 'train' : r.transport === v),
  tracking: (r: ReturnType<typeof toShipmentRow>, v: string) => (v === 'eligible' ? isTrackingEligible(r) : r.tracking.state === v),
  country: (r: ReturnType<typeof toShipmentRow>, v: string) => r.destinationCountry === v || r.originCountry === v,
  category: (r: ReturnType<typeof toShipmentRow>, v: string) => r.categoryId === v,
};

export const shipmentsMock: ShipmentsService = {
  list: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.shipments.map((s) => toShipmentRow(L, s));
      return queryList(rows, p, {
        searchFields: (r) => [r.id, r.tripId, r.customerName, r.captainName, r.route],
        filters: shipmentFilters,
        sorters: { createdAt: (r) => r.createdAt, weightKg: (r) => r.weightKg, agreedPrice: (r) => r.agreedPrice, id: (r) => r.id },
        defaultSort: { key: 'createdAt', dir: 'desc' },
      });
    }),
  get: (id) =>
    respond(() => {
      const L = lookups();
      const s = L.d.shipments.find((x) => x.id === id);
      if (!s) throw new ServiceError('الشحنة غير موجودة', 'not_found');
      const issue = L.d.deliveryIssues.find((i) => i.shipmentId === id);
      const rating = L.d.ratings.find((r) => r.bookingId === id);
      const req = L.d.requests.find((r) => r.id === id);
      return {
        shipment: toShipmentRow(L, s), trip: toTripRow(L, L.trips.get(s.tripId)!), request: req ? toRequestRow(L, req) : undefined,
        issue: issue ? toIssueRow(L, issue) : undefined, rating: rating ? toRatingRow(L, rating) : undefined,
        reports: L.d.reports.filter((r) => r.links.some((l) => l.id === id)).map((r) => toReportRow(L, r)),
        conversationId: L.d.conversations.find((c) => c.bookingId === id)?.id,
      };
    }),
  logReceiverAccess: (id) =>
    respond(() => mutate(() => audit('shipment.receiver.view', { kind: 'shipment', id }, `اطلاع على بيانات المستلم للشحنة ${id} (DEC-11)`)), [80, 160]),
};

export const ridesMock: RidesService = {
  list: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.rides.map((r) => toRideRow(L, r));
      return queryList(rows, p, {
        searchFields: (r) => [r.id, r.tripId, r.customerName, r.captainName, r.route, r.vehicleLabel],
        filters: { status: (r, v) => (v === 'active' ? ['confirmed', 'upcoming', 'ongoing'].includes(r.status) : r.status === v), passengers: (r, v) => String(r.passengers) === v },
        sorters: { departAt: (r) => r.departAt, agreedPrice: (r) => r.agreedPrice, createdAt: (r) => r.createdAt },
        defaultSort: { key: 'departAt', dir: 'desc' },
      });
    }),
  get: (id) =>
    respond(() => {
      const L = lookups();
      const r = L.d.rides.find((x) => x.id === id);
      if (!r) throw new ServiceError('التوصيلة غير موجودة', 'not_found');
      const req = L.d.requests.find((x) => x.id === id);
      const rating = L.d.ratings.find((x) => x.bookingId === id);
      return {
        ride: toRideRow(L, r), trip: toTripRow(L, L.trips.get(r.tripId)!), request: req ? toRequestRow(L, req) : undefined,
        reports: L.d.reports.filter((x) => x.links.some((l) => l.id === id)).map((x) => toReportRow(L, x)),
        rating: rating ? toRatingRow(L, rating) : undefined, conversationId: L.d.conversations.find((c) => c.bookingId === id)?.id,
      };
    }),
};

export const negotiationsMock: NegotiationsService = {
  list: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.requests.map((r) => toRequestRow(L, r));
      return queryList(rows, p, {
        searchFields: (r) => [r.id, r.tripId, r.customerName, r.captainName, r.route],
        filters: {
          stage: (r, v) => (v === 'open' ? ['new', 'negotiating', 'price_agreed', 'awaiting_final_confirmation'].includes(r.stage) : v === 'closed' ? ['rejected', 'cancelled_by_customer', 'confirmation_failed', 'insufficient_capacity'].includes(r.stage) : r.stage === v),
          service: (r, v) => r.service === v,
          awaiting: (r, v) => r.awaiting === v,
          countered: (r, v) => (v === 'yes' ? r.offers.some((o) => o.kind !== 'initial') : r.offers.length === 1),
        },
        sorters: { updatedAt: (r) => r.updatedAt, createdAt: (r) => r.createdAt, currentAmount: (r) => r.currentAmount },
        defaultSort: { key: 'updatedAt', dir: 'desc' },
      });
    }),
  get: (id) =>
    respond(() => {
      const L = lookups();
      const r = L.d.requests.find((x) => x.id === id);
      if (!r) throw new ServiceError('الطلب غير موجود', 'not_found');
      const t = L.trips.get(r.tripId)!;
      return {
        request: toRequestRow(L, r), trip: toTripRow(L, t), capacity: tripCapacity(t, L.d.requests, L.d.shipments, L.d.rides),
        reports: L.d.reports.filter((x) => x.links.some((l) => l.id === id)).map((x) => toReportRow(L, x)),
      };
    }),
  stageCounts: () =>
    respond(() => {
      const out = {} as Record<RequestStage, number>;
      lookups().d.requests.forEach((r) => (out[r.stage] = (out[r.stage] ?? 0) + 1));
      return out;
    }, [100, 250]),
};

export const trackingMock: TrackingService = {
  list: (p) =>
    respond(() => {
      const L = lookups();
      // FR-TRACK-008: tracking scope = shipments; includes recently ended for audit visibility (no positions after delivery).
      const rows = L.d.shipments
        .filter((s) => isTrackingEligible(s) || (s.tracking.state === 'ended' && s.tracking.endedAt && Date.now() - new Date(s.tracking.endedAt).getTime() < 3 * 86400000) || (['confirmed', 'awaiting_pickup', 'ready_for_pickup'].includes(s.status) && L.trips.get(s.tripId)?.status !== 'completed'))
        .map((s) => toShipmentRow(L, s));
      return queryList(rows, p, {
        searchFields: (r) => [r.id, r.tripId, r.captainName, r.route],
        filters: shipmentFilters,
        sorters: { lastReportedAt: (r) => r.tracking.lastReportedAt ?? '', id: (r) => r.id },
        defaultSort: { key: 'lastReportedAt', dir: 'desc' },
      });
    }),
};

export const deliveryIssuesMock: DeliveryIssuesService = {
  list: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.deliveryIssues.map((i) => toIssueRow(L, i));
      return queryList(rows, p, {
        searchFields: (r) => [r.id, r.shipmentId, r.shipment.customerName, r.shipment.captainName, r.linkedReportId],
        filters: { status: (r, v) => (v === 'unresolved' ? r.status !== 'resolved' : r.status === v), type: (r, v) => r.type === v, service: (r, v) => r.shipment.service === v },
        sorters: { createdAt: (r) => r.createdAt, attempts: (r) => r.attempts },
        defaultSort: { key: 'createdAt', dir: 'desc' },
      });
    }),
  setStatus: (id, status, note) =>
    respond(() =>
      mutate((d) => {
        const i = d.deliveryIssues.find((x) => x.id === id)!;
        // NFR-SEC-04: changing an issue never marks the shipment delivered — no delivery bypass exists.
        i.status = status;
        i.updatedAt = new Date().toISOString();
        if (note) i.reviewNotes.push({ id: `RN-${Date.now().toString(36)}`, at: i.updatedAt, by: currentActor(), text: note });
        audit('delivery_issue.status', { kind: 'shipment', id: i.shipmentId }, `تحديث مشكلة التسليم ${id} إلى ${status}`);
      }),
    ),
  addNote: (id, note) =>
    respond(() =>
      mutate((d) => {
        const i = d.deliveryIssues.find((x) => x.id === id)!;
        i.updatedAt = new Date().toISOString();
        i.reviewNotes.push({ id: `RN-${Date.now().toString(36)}`, at: i.updatedAt, by: currentActor(), text: note });
        audit('delivery_issue.note', { kind: 'shipment', id: i.shipmentId }, `ملاحظة على ${id}: ${note}`);
      }),
    ),
  requestReissue: (id, note) =>
    respond(() =>
      mutate((d) => {
        const i = d.deliveryIssues.find((x) => x.id === id)!;
        i.reissueRequested = true;
        i.status = i.status === 'open' ? 'under_review' : i.status;
        i.updatedAt = new Date().toISOString();
        i.reviewNotes.push({ id: `RN-${Date.now().toString(36)}`, at: i.updatedAt, by: currentActor(), text: `طلب إعادة إصدار الكود (مسجّل فقط — DEC-06): ${note}` });
        audit('delivery_issue.reissue_request', { kind: 'shipment', id: i.shipmentId }, `تسجيل طلب إعادة إصدار كود للشحنة ${i.shipmentId} — بانتظار سياسة DEC-06`);
      }),
    ),
  linkReport: (id) =>
    respond(() =>
      mutate((d) => {
        const i = d.deliveryIssues.find((x) => x.id === id)!;
        if (i.linkedReportId) return i.linkedReportId;
        const s = d.shipments.find((x) => x.id === i.shipmentId)!;
        const rid = `RP-${Math.max(...d.reports.map((r) => Number(r.id.split('-')[1]))) + 1}`;
        const at = new Date().toISOString();
        d.reports.unshift({ id: rid, category: 'delivery_verification', title: `مشكلة كود التسليم للشحنة ${s.id}`, description: `تم إنشاء البلاغ من مراجعة المشكلة ${id}.`, reporter: { role: 'system' }, links: [{ kind: 'shipment', id: s.id }, { kind: 'trip', id: s.tripId }], status: 'open', priority: 'high', notes: [], history: [{ id: `RH-${Date.now().toString(36)}`, at, label: 'تم إنشاء البلاغ من مشكلة تأكيد تسليم', actor: 'الإدارة', tone: 'info' }], createdAt: at, updatedAt: at });
        i.linkedReportId = rid;
        audit('delivery_issue.link_report', { kind: 'shipment', id: s.id }, `ربط ${id} بالبلاغ ${rid}`);
        return rid;
      }),
    ),
};
