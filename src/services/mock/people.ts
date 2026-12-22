import { audit, getDb, mutate } from '@/mocks/db';
import type { CaptainsService, CustomersService, VerificationService } from '@/services/contracts';
import { ServiceError } from '@/services/contracts';
import { currentActor } from '@/mocks/db';
import {
  lookups, queryList, respond, toAuditRow, toCaptainRow, toCustomerRow, toPackageRow, toRatingRow, toReportRow, toRequestRow,
  toRideRow, toShipmentRow, toSubscriptionRow, toTripRow,
} from './core';

const byDateDesc = <T extends { createdAt: string }>(a: T, b: T) => b.createdAt.localeCompare(a.createdAt);

export const customersMock: CustomersService = {
  list: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.customers.map((c) => toCustomerRow(L, c));
      return queryList(rows, p, {
        searchFields: (r) => [r.name, r.id, r.phone, r.email, r.cityName],
        filters: { status: (r, v) => r.status === v, package: (r, v) => (v === 'has' ? r.packageStatus !== 'none' : v === 'none' ? r.packageStatus === 'none' : r.packageStatus === v), city: (r, v) => r.cityId === v },
        sorters: { name: (r) => r.name, joinedAt: (r) => r.joinedAt, bookingsCount: (r) => r.bookingsCount, lastActiveAt: (r) => r.lastActiveAt },
        defaultSort: { key: 'joinedAt', dir: 'desc' },
      });
    }),
  get: (id) =>
    respond(() => {
      const L = lookups();
      const c = L.customers.get(id);
      if (!c) throw new ServiceError('العميل غير موجود', 'not_found');
      return {
        customer: toCustomerRow(L, c),
        requests: L.d.requests.filter((r) => r.customerId === id).sort(byDateDesc).map((r) => toRequestRow(L, r)),
        shipments: L.d.shipments.filter((s) => s.customerId === id).sort(byDateDesc).map((s) => toShipmentRow(L, s)),
        rides: L.d.rides.filter((r) => r.customerId === id).sort(byDateDesc).map((r) => toRideRow(L, r)),
        packages: L.d.customerPackages.filter((p) => p.customerId === id).sort((a, b) => b.activatedAt.localeCompare(a.activatedAt)).map((p) => toPackageRow(L, p)),
        ratings: L.d.ratings.filter((r) => r.customerId === id).sort(byDateDesc).map((r) => toRatingRow(L, r)),
        reports: L.d.reports.filter((r) => r.links.some((l) => l.id === id) || r.reporter.id === id || r.links.some((l) => L.d.requests.some((q) => q.id === l.id && q.customerId === id))).map((r) => toReportRow(L, r)),
        activity: L.d.audit.filter((a) => a.entity.id === id).slice(0, 30).map((a) => toAuditRow(L, a)),
      };
    }),
  setStatus: (id, status, reason) =>
    respond(() =>
      mutate((d) => {
        const c = d.customers.find((x) => x.id === id);
        if (!c) throw new ServiceError('العميل غير موجود', 'not_found');
        c.status = status;
        c.suspendedReason = status === 'suspended' ? reason : undefined;
        audit(status === 'suspended' ? 'customer.suspend' : 'customer.reactivate', { kind: 'customer', id }, `${status === 'suspended' ? 'إيقاف' : 'إعادة تفعيل'} حساب العميل ${c.name}${reason ? ` — ${reason}` : ''}`);
      }),
    ),
};

export const captainsMock: CaptainsService = {
  list: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.captains.map((c) => toCaptainRow(L, c));
      return queryList(rows, p, {
        searchFields: (r) => [r.name, r.id, r.phone, r.email, r.cityName, r.vehicle?.plate],
        filters: {
          status: (r, v) => r.status === v,
          verification: (r, v) => r.verification.status === v,
          service: (r, v) => r.services.includes(v as never),
          transport: (r, v) => r.transportMethods.includes(v as never),
          subscription: (r, v) => r.subscriptionStatus === v,
          eligible: (r, v) => (v === 'yes' ? r.eligible : !r.eligible),
        },
        sorters: { name: (r) => r.name, joinedAt: (r) => r.joinedAt, rating: (r) => r.ratingAvg ?? 0, trips: (r) => r.tripsCount },
        defaultSort: { key: 'joinedAt', dir: 'desc' },
      });
    }),
  get: (id) =>
    respond(() => {
      const L = lookups();
      const c = L.captains.get(id);
      if (!c) throw new ServiceError('الكابتن غير موجود', 'not_found');
      return {
        captain: toCaptainRow(L, c),
        subscription: toSubscriptionRow(L, id),
        trips: L.d.trips.filter((t) => t.captainId === id).sort((a, b) => b.departAt.localeCompare(a.departAt)).map((t) => toTripRow(L, t)),
        requests: L.d.requests.filter((r) => r.captainId === id).sort(byDateDesc).map((r) => toRequestRow(L, r)),
        shipments: L.d.shipments.filter((s) => s.captainId === id).sort(byDateDesc).map((s) => toShipmentRow(L, s)),
        rides: L.d.rides.filter((r) => r.captainId === id).sort(byDateDesc).map((r) => toRideRow(L, r)),
        ratings: L.d.ratings.filter((r) => r.captainId === id).sort(byDateDesc).map((r) => toRatingRow(L, r)),
        reports: L.d.reports.filter((r) => r.reporter.id === id || r.links.some((l) => l.id === id || L.d.trips.some((t) => t.id === l.id && t.captainId === id))).map((r) => toReportRow(L, r)),
      };
    }),
  setStatus: (id, status, reason) =>
    respond(() =>
      mutate((d) => {
        const c = d.captains.find((x) => x.id === id);
        if (!c) throw new ServiceError('الكابتن غير موجود', 'not_found');
        c.status = status;
        c.suspendedReason = status === 'suspended' ? reason : undefined;
        audit(status === 'suspended' ? 'captain.suspend' : 'captain.reactivate', { kind: 'captain', id }, `${status === 'suspended' ? 'إيقاف' : 'إعادة تفعيل'} حساب الكابتن ${c.name}${reason ? ` — ${reason}` : ''}`);
      }),
    ),
};

export const verificationMock: VerificationService = {
  queue: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.captains.map((c) => toCaptainRow(L, c));
      return queryList(rows, p, {
        searchFields: (r) => [r.name, r.id, r.phone, r.verification.documentRef],
        filters: { verification: (r, v) => (v === 'pending' ? r.verification.status !== 'verified' : r.verification.status === v), document: (r, v) => r.verification.documentType === v },
        sorters: { submittedAt: (r) => r.verification.submittedAt, name: (r) => r.name },
        defaultSort: { key: 'submittedAt', dir: 'asc' },
      });
    }),
  decide: (captainId, decision, note, missingItems) =>
    respond(() =>
      mutate((d) => {
        const c = d.captains.find((x) => x.id === captainId);
        if (!c) throw new ServiceError('الكابتن غير موجود', 'not_found');
        const actor = currentActor();
        const actorName = d.admins.find((a) => a.id === actor)?.name ?? 'مدير النظام';
        const now = new Date().toISOString();
        const status = decision === 'approve' ? 'verified' : decision === 'request_completion' ? 'needs_completion' : 'under_review';
        if (decision === 'approve' && c.verification.status === 'verified') throw new ServiceError('الكابتن موثّق بالفعل', 'conflict');
        c.verification.status = status;
        c.verification.history.push({ id: `VE-${Date.now().toString(36)}`, at: now, status, actor: actorName, note: note || undefined });
        if (note) c.verification.notes.push(note);
        if (decision === 'approve') { c.verification.reviewedAt = now; c.verification.reviewerId = actor; c.verification.missingItems = undefined; }
        if (decision === 'request_completion') c.verification.missingItems = missingItems?.length ? missingItems : [note];
        const label = decision === 'approve' ? 'اعتماد هوية' : decision === 'request_completion' ? 'طلب استكمال بيانات' : 'بدء مراجعة هوية';
        audit(`verification.${decision}`, { kind: 'captain', id: captainId }, `${label} الكابتن ${c.name}${note ? ` — ${note}` : ''}`);
        getDb().adminNotifications.unshift({ id: `AN-${Date.now().toString(36)}`, title: label, body: `${c.name} · ${captainId}`, at: now, read: true, tone: decision === 'approve' ? 'success' : 'info', link: `/captains/${captainId}` });
      }),
    ),
  addNote: (captainId, note) =>
    respond(() =>
      mutate((d) => {
        const c = d.captains.find((x) => x.id === captainId)!;
        c.verification.notes.push(note);
        audit('verification.note', { kind: 'captain', id: captainId }, `ملاحظة تحقق: ${note}`);
      }),
    ),
};
