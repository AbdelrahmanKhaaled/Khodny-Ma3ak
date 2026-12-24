import { audit, currentActor, mutate } from '@/mocks/db';
import type { NotificationsService, RatingsService, ReportsService, SupportService } from '@/services/contracts';
import { ServiceError } from '@/services/contracts';
import { packageStatus } from '@/services/domain/rules';
import { SERVICES, type Audience } from '@/types/domain';
import { t } from '@/i18n';
import { lookups, nameOf, queryList, respond, routeLabel, toRatingRow, toReportRow, type Lookups } from './core';

const nowIso = () => new Date().toISOString();
const rid = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

function linkInfo(L: Lookups, kind: string, id: string) {
  const d = L.d;
  if (kind === 'shipment') { const s = d.shipments.find((x) => x.id === id); return s && { title: `شحنة ${id}`, subtitle: `${t.shipmentStatus[s.status]} · ${routeLabel(L.trips.get(s.tripId)!)}`, href: `/shipments/${id}` }; }
  if (kind === 'ride') { const r = d.rides.find((x) => x.id === id); return r && { title: `توصيلة ${id}`, subtitle: `${t.rideStatus[r.status]} · ${r.passengers} راكب`, href: `/rides/${id}` }; }
  if (kind === 'trip') { const tr = L.trips.get(id); return tr && { title: `رحلة ${id}`, subtitle: `${t.tripStatus[tr.status]} · ${routeLabel(tr)}`, href: `/trips/${id}` }; }
  if (kind === 'customer') { const c = L.customers.get(id); return c && { title: c.name, subtitle: `عميل · ${id}`, href: `/customers/${id}` }; }
  if (kind === 'captain') { const c = L.captains.get(id); return c && { title: c.name, subtitle: `كابتن · ${id}`, href: `/captains/${id}` }; }
  if (kind === 'request') return { title: `طلب ${id}`, subtitle: 'طلب / تفاوض', href: `/negotiations/${id}` };
  if (kind === 'rating') return { title: `تقييم ${id}`, subtitle: 'تقييم', href: `/ratings?q=${id}` };
  return undefined;
}

export const reportsMock: ReportsService = {
  list: (p) =>
    respond(() => {
      const L = lookups();
      const prio = { critical: 4, high: 3, medium: 2, low: 1 } as const;
      const rows = L.d.reports.map((r) => toReportRow(L, r));
      return queryList(rows, p, {
        searchFields: (r) => [r.id, r.title, r.reporterName, ...r.links.map((l) => l.id)],
        filters: {
          status: (r, v) => (v === 'active' ? ['open', 'in_review', 'awaiting_info'].includes(r.status) : r.status === v),
          category: (r, v) => r.category === v, priority: (r, v) => r.priority === v,
          assignee: (r, v) => (v === 'unassigned' ? !r.assigneeId : v === 'me' ? r.assigneeId === currentActor() : r.assigneeId === v),
          link: (r, v) => r.links.some((l) => l.id === v),
        },
        sorters: { createdAt: (r) => r.createdAt, priority: (r) => prio[r.priority], updatedAt: (r) => r.updatedAt },
        defaultSort: { key: 'createdAt', dir: 'desc' },
      });
    }),
  get: (id) =>
    respond(() => {
      const L = lookups();
      const r = L.d.reports.find((x) => x.id === id);
      if (!r) throw new ServiceError('البلاغ غير موجود', 'not_found');
      const linked = r.links.map((l) => ({ kind: l.kind, id: l.id, ...(linkInfo(L, l.kind, l.id) ?? { title: l.id, subtitle: '', href: '#' }) }));
      return { report: toReportRow(L, r), linked, conversationId: L.d.conversations.find((c) => c.linkedReportId === id)?.id, issueId: L.d.deliveryIssues.find((i) => i.linkedReportId === id)?.id };
    }),
  assign: (id, adminId) =>
    respond(() =>
      mutate((d) => {
        const r = d.reports.find((x) => x.id === id)!;
        r.assigneeId = adminId;
        r.updatedAt = nowIso();
        const name = d.admins.find((a) => a.id === adminId)?.name ?? adminId;
        r.history.push({ id: rid('RH'), at: r.updatedAt, label: `تم الإسناد إلى ${name}`, actor: nameOf(lookups(d), currentActor()), tone: 'info' });
        if (r.status === 'open') r.status = 'in_review';
        audit('report.assign', { kind: 'report', id }, `إسناد البلاغ ${id} إلى ${name}`);
      }),
    ),
  addNote: (id, text) =>
    respond(() =>
      mutate((d) => {
        const r = d.reports.find((x) => x.id === id)!;
        r.updatedAt = nowIso();
        r.notes.push({ id: rid('RN'), at: r.updatedAt, by: currentActor(), text });
        audit('report.note', { kind: 'report', id }, `ملاحظة داخلية على ${id}`);
      }),
    ),
  setStatus: (id, status, resolution) =>
    respond(() =>
      mutate((d) => {
        const r = d.reports.find((x) => x.id === id)!;
        if ((status === 'resolved' || status === 'closed') && !resolution && !r.resolution) throw new ServiceError('أضف ملخص الحل قبل الإغلاق', 'validation');
        r.status = status;
        r.updatedAt = nowIso();
        if (resolution) r.resolution = resolution;
        r.history.push({ id: rid('RH'), at: r.updatedAt, label: `تغيير الحالة إلى «${t.reportStatus[status]}»`, actor: nameOf(lookups(d), currentActor()), tone: status === 'resolved' ? 'success' : status === 'awaiting_info' ? 'warning' : 'info', note: resolution });
        audit('report.status', { kind: 'report', id }, `تغيير حالة ${id} إلى ${t.reportStatus[status]}`);
      }),
    ),
  setPriority: (id, priority) =>
    respond(() =>
      mutate((d) => {
        const r = d.reports.find((x) => x.id === id)!;
        r.priority = priority;
        r.updatedAt = nowIso();
        r.history.push({ id: rid('RH'), at: r.updatedAt, label: `تغيير الأولوية إلى «${t.priority[priority]}»`, actor: nameOf(lookups(d), currentActor()), tone: 'default' });
        audit('report.priority', { kind: 'report', id }, `أولوية ${id}: ${t.priority[priority]}`);
      }),
    ),
  create: (input) =>
    respond(() =>
      mutate((d) => {
        const id = `RP-${Math.max(400, ...d.reports.map((r) => Number(r.id.split('-')[1]))) + 1}`;
        const at = nowIso();
        d.reports.unshift({ ...input, id, reporter: { role: 'system' }, status: 'open', notes: [], history: [{ id: rid('RH'), at, label: 'تم إنشاء البلاغ من لوحة الإدارة', actor: nameOf(lookups(d), currentActor()), tone: 'info' }], createdAt: at, updatedAt: at });
        audit('report.create', { kind: 'report', id }, `إنشاء بلاغ ${id}: ${input.title}`);
        return id;
      }),
    ),
};

export const ratingsMock: RatingsService = {
  list: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.ratings.map((r) => toRatingRow(L, r));
      return queryList(rows, p, {
        searchFields: (r) => [r.id, r.bookingId, r.customerName, r.captainName, r.comment],
        filters: { score: (r, v) => String(r.score) === v, service: (r, v) => r.service === v, flagged: (r, v) => (v === 'flagged' ? !!r.flag : v === 'pending' ? r.flag?.status === 'pending' : !r.flag), captain: (r, v) => r.captainId === v },
        sorters: { createdAt: (r) => r.createdAt, score: (r) => r.score },
        defaultSort: { key: 'createdAt', dir: 'desc' },
      });
    }),
  moderate: (id, decision) =>
    respond(() =>
      mutate((d) => {
        const r = d.ratings.find((x) => x.id === id)!;
        if (!r.flag) r.flag = { reason: 'مراجعة إدارية', by: 'system', status: decision, at: nowIso() };
        r.flag.status = decision;
        audit('rating.moderate', { kind: 'rating', id }, `${decision === 'hidden' ? 'إخفاء' : 'إبقاء'} التقييم ${id}`);
      }),
    ),
  summary: () =>
    respond(() => {
      const { d } = lookups();
      const visible = d.ratings.filter((r) => r.flag?.status !== 'hidden');
      const avg = (arr: typeof visible) => (arr.length ? +(arr.reduce((s, r) => s + r.score, 0) / arr.length).toFixed(2) : 0);
      return {
        avg: avg(visible), count: visible.length,
        distribution: [5, 4, 3, 2, 1].map((s) => ({ score: s, count: visible.filter((r) => r.score === s).length })),
        flagged: d.ratings.filter((r) => r.flag?.status === 'pending').length,
        byService: SERVICES.map((s) => { const arr = visible.filter((r) => r.service === s); return { service: s, avg: avg(arr), count: arr.length }; }),
      };
    }, [120, 300]),
};

function audienceIds(d: ReturnType<typeof lookups>['d'], a: Audience, ids?: string[]) {
  if (a === 'all_customers') return d.customers.filter((c) => c.status === 'active').length;
  if (a === 'all_captains') return d.captains.filter((c) => c.status === 'active').length;
  if (a === 'unverified_captains') return d.captains.filter((c) => c.verification.status !== 'verified').length;
  if (a === 'customers_with_package') return new Set(d.customerPackages.filter((p) => ['active', 'near_expiry'].includes(packageStatus(p))).map((p) => p.customerId)).size;
  return ids?.length ?? 0;
}

export const notificationsMock: NotificationsService = {
  campaigns: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.campaigns.map((c) => ({ ...c, createdByName: nameOf(L, c.createdBy) }));
      return queryList(rows, p, {
        searchFields: (r) => [r.id, r.title, r.body],
        filters: { status: (r, v) => r.status === v, audience: (r, v) => r.audience === v },
        sorters: { createdAt: (r) => r.createdAt, recipientsCount: (r) => r.recipientsCount },
        defaultSort: { key: 'createdAt', dir: 'desc' },
      });
    }),
  templates: () => respond(() => lookups().d.templates),
  saveTemplate: (tpl) =>
    respond(() =>
      mutate((d) => {
        const ex = d.templates.find((x) => x.id === tpl.id);
        if (ex) Object.assign(ex, tpl, { updatedAt: nowIso() });
        else d.templates.unshift({ ...tpl, updatedAt: nowIso() });
        audit('notification_template.save', { kind: 'template', id: tpl.id }, `حفظ قالب الإشعار ${tpl.name}`);
      }),
    ),
  deleteTemplate: (id) =>
    respond(() =>
      mutate((d) => {
        d.templates = d.templates.filter((x) => x.id !== id);
        audit('notification_template.delete', { kind: 'template', id }, `حذف قالب الإشعار ${id}`);
      }),
    ),
  audienceSize: (a, ids) => respond(() => audienceIds(lookups().d, a, ids), [80, 180]),
  send: (input) =>
    respond(() =>
      mutate((d) => {
        const id = `NC-${Math.max(400, ...d.campaigns.map((c) => Number(c.id.split('-')[1]))) + 1}`;
        const c = {
          id, title: input.title, body: input.body, audience: input.audience, recipientIds: input.recipientIds, recipientsCount: audienceIds(d, input.audience, input.recipientIds),
          status: (input.scheduleAt ? 'scheduled' : 'sent') as 'scheduled' | 'sent', channel: 'in_app' as const, sentAt: input.scheduleAt ? undefined : nowIso(), scheduledFor: input.scheduleAt,
          createdBy: currentActor(), createdAt: nowIso(), readRate: input.scheduleAt ? undefined : 0,
        };
        d.campaigns.unshift(c);
        audit('notification.send', { kind: 'campaign', id }, `${input.scheduleAt ? 'جدولة' : 'إرسال تجريبي'} إشعار «${input.title}» إلى ${c.recipientsCount} مستلم`);
        return c;
      }),
    ),
  inbox: () => respond(() => lookups().d.adminNotifications, [80, 200]),
  markRead: (id) => respond(() => mutate((d) => { const n = d.adminNotifications.find((x) => x.id === id); if (n) n.read = true; }), [40, 90]),
  markAllRead: () => respond(() => mutate((d) => d.adminNotifications.forEach((n) => (n.read = true))), [60, 120]),
};

export const supportMock: SupportService = {
  list: (p, canRead) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.conversations.map(({ messages, ...c }) => {
        const allowed = canRead && !!c.linkedReportId;
        return { ...c, customerName: L.customers.get(c.customerId)?.name ?? '—', captainName: L.captains.get(c.captainId)?.name ?? '—', messagesCount: messages.length, canReadContent: allowed, lastPreview: allowed ? messages[messages.length - 1]?.text : undefined };
      });
      return queryList(rows, p, {
        searchFields: (r) => [r.id, r.bookingId, r.customerName, r.captainName, r.linkedReportId],
        filters: { linked: (r, v) => (v === 'linked' ? !!r.linkedReportId : !r.linkedReportId), state: (r, v) => (v === 'read_only' ? r.readOnly : !r.readOnly), service: (r, v) => r.service === v },
        sorters: { lastMessageAt: (r) => r.lastMessageAt },
        defaultSort: { key: 'lastMessageAt', dir: 'desc' },
      });
    }),
  get: (id, canRead) =>
    respond(() => {
      const L = lookups();
      const c = L.d.conversations.find((x) => x.id === id);
      if (!c) throw new ServiceError('المحادثة غير موجودة', 'not_found');
      const allowed = canRead && !!c.linkedReportId;
      if (allowed) mutate(() => audit('support.conversation.read', { kind: 'conversation', id }, `اطلاع على محادثة ${c.bookingId} المرتبطة بالبلاغ ${c.linkedReportId}`));
      const { messages, ...rest } = c;
      const report = c.linkedReportId ? L.d.reports.find((r) => r.id === c.linkedReportId) : undefined;
      return {
        conversation: { ...rest, customerName: L.customers.get(c.customerId)?.name ?? '—', captainName: L.captains.get(c.captainId)?.name ?? '—', messagesCount: messages.length, canReadContent: allowed },
        messages: allowed ? messages : null, report: report ? toReportRow(L, report) : undefined,
      };
    }),
};
