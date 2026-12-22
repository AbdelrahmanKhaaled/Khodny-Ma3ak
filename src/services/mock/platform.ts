import { audit, getDb, mutate, resetDb } from '@/mocks/db';
import type {
  AdminsService, AnalyticsData, AnalyticsService, DemoService, MasterCollection, MasterData, MasterDataService, SearchResult,
  SearchService, SettingsService,
} from '@/services/contracts';
import { ServiceError } from '@/services/contracts';
import { packageStatus, subscriptionStatus } from '@/services/domain/rules';
import { SERVICES } from '@/types/domain';
import { t } from '@/i18n';
import { fmtMoney, fmtNumber, fmtPercent } from '@/utils/format';
import { buckets, countIn, inRange, rangeBounds, stockAt, sumIn } from './analytics';
import { lookups, queryList, respond, routeLabel, toAuditRow } from './core';

export const masterDataMock: MasterDataService = {
  all: () =>
    respond(() => {
      const d = getDb();
      return { countries: d.countries, governorates: d.governorates, cities: d.cities, transportMethods: d.transportMethods, vehicleTypes: d.vehicleTypes, categories: d.categories, banners: d.banners } satisfies MasterData;
    }),
  upsert: (collection, item) =>
    respond(() =>
      mutate((d) => {
        const arr = d[collection === 'categories' ? 'categories' : collection] as { id: string }[];
        const idx = arr.findIndex((x) => x.id === item.id);
        if (idx >= 0) arr[idx] = item;
        else arr.push(item);
        audit('masterdata.upsert', { kind: collection, id: item.id }, `${idx >= 0 ? 'تعديل' : 'إضافة'} عنصر في ${collection}: ${(item as { name?: string; title?: string }).name ?? (item as { title?: string }).title ?? item.id}`);
      }),
    ),
  toggle: (collection, id) =>
    respond(() =>
      mutate((d) => {
        const it = (d[collection] as { id: string; active: boolean }[]).find((x) => x.id === id);
        if (!it) throw new ServiceError('العنصر غير موجود', 'not_found');
        it.active = !it.active;
        audit('masterdata.toggle', { kind: collection, id }, `${it.active ? 'تفعيل' : 'تعطيل'} ${id} في ${collection}`);
      }),
    ),
  remove: (collection: MasterCollection, id) =>
    respond(() =>
      mutate((d) => {
        const inUse = collection === 'cities' ? d.trips.some((t) => t.origin.cityId === id || t.destination.cityId === id) || d.customers.some((c) => c.cityId === id)
          : collection === 'categories' ? d.shipments.some((s) => s.categoryId === id) : collection === 'countries' ? d.cities.some((c) => c.countryId === id) : false;
        if (inUse) throw new ServiceError('لا يمكن الحذف لأن العنصر مستخدم في بيانات قائمة — يمكنك تعطيله بدلًا من ذلك.', 'conflict');
        (d as unknown as Record<string, { id: string }[]>)[collection] = (d[collection] as { id: string }[]).filter((x) => x.id !== id);
        audit('masterdata.remove', { kind: collection, id }, `حذف ${id} من ${collection}`);
      }),
    ),
};

export const analyticsMock: AnalyticsService = {
  section: (section, range) =>
    respond((): AnalyticsData => {
      const L = lookups();
      const { d } = L;
      const now = Date.now();
      const bs = buckets(range, now);
      const cur = rangeBounds(range, now);
      const S = (key: string, label: string) => ({ key, label });
      const pts = (cols: Record<string, number[]>) => bs.map((b, i) => ({ label: b.label, ...Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, v[i]])) }));
      switch (section) {
        case 'customers': {
          const joined = countIn(d.customers, (c) => c.joinedAt, bs);
          const active = bs.map((b) => new Set(d.requests.filter((r) => r.createdAt >= b.start && r.createdAt <= b.end).map((r) => r.customerId)).size);
          const byCity = Object.entries(d.customers.reduce<Record<string, number>>((m, c) => ((m[L.cities.get(c.cityId)?.name ?? '—'] = (m[L.cities.get(c.cityId)?.name ?? '—'] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).slice(0, 8);
          return {
            section, range, series: pts({ joined, active }), seriesKeys: [S('joined', 'عملاء جدد'), S('active', 'عملاء أصحاب طلبات')],
            summary: [
              { label: 'إجمالي العملاء', value: fmtNumber(d.customers.length) },
              { label: 'عملاء جدد في الفترة', value: fmtNumber(joined.reduce((a, b) => a + b, 0)) },
              { label: 'حسابات موقوفة', value: fmtNumber(d.customers.filter((c) => c.status === 'suspended').length) },
              { label: 'متوسط الطلبات لكل عميل', value: (d.requests.length / d.customers.length).toFixed(1) },
            ],
            breakdown: byCity.map(([label, value]) => ({ label, value })),
            table: { columns: ['الفترة', 'عملاء جدد', 'عملاء أصحاب طلبات'], rows: bs.map((b, i) => [b.label, joined[i], active[i]]) },
          };
        }
        case 'captains':
        case 'verification': {
          const submitted = countIn(d.captains, (c) => c.verification.submittedAt, bs);
          const approved = countIn(d.captains.flatMap((c) => c.verification.history.filter((h) => h.status === 'verified')), (h) => h.at, bs);
          const completion = countIn(d.captains.flatMap((c) => c.verification.history.filter((h) => h.status === 'needs_completion')), (h) => h.at, bs);
          const reviewed = d.captains.filter((c) => c.verification.reviewedAt);
          const avgH = reviewed.length ? reviewed.reduce((s, c) => s + (new Date(c.verification.reviewedAt!).getTime() - new Date(c.verification.submittedAt).getTime()) / 3600000, 0) / reviewed.length : 0;
          const byStatus = (['verified', 'under_review', 'needs_completion', 'new_pending'] as const).map((s) => ({ label: t.verificationStatus[s], value: d.captains.filter((c) => c.verification.status === s).length }));
          const byService = SERVICES.map((s) => ({ label: t.services[s], value: d.captains.filter((c) => c.services.includes(s)).length }));
          return {
            section, range, series: pts({ submitted, approved, completion }),
            seriesKeys: [S('submitted', 'طلبات تحقق مقدّمة'), S('approved', 'تم التوثيق'), S('completion', 'طلب استكمال')],
            summary: [
              { label: 'إجمالي الكباتن', value: fmtNumber(d.captains.length) },
              { label: 'موثّقون', value: fmtNumber(byStatus[0].value) },
              { label: 'بانتظار التحقق', value: fmtNumber(d.captains.length - byStatus[0].value) },
              { label: 'متوسط زمن المراجعة', value: `${avgH.toFixed(1)} ساعة`, hint: 'من الرفع حتى الاعتماد' },
            ],
            breakdown: section === 'verification' ? byStatus : byService,
            table: { columns: ['الفترة', 'مقدّمة', 'موثّقة', 'طلب استكمال'], rows: bs.map((b, i) => [b.label, submitted[i], approved[i], completion[i]]) },
          };
        }
        case 'shipments': {
          const local = countIn(d.shipments.filter((s) => s.service === 'local_shipping'), (s) => s.createdAt, bs);
          const intl = countIn(d.shipments.filter((s) => s.service === 'international_shipping'), (s) => s.createdAt, bs);
          const delivered = countIn(d.shipments, (s) => s.deliveredAt, bs);
          const inR = d.shipments.filter((s) => inRange(s.createdAt, cur));
          const weight = inR.reduce((s, x) => s + x.weightKg, 0);
          const byTransport = (['private_vehicle', 'public_transport', 'flight'] as const).map((tm) => ({ label: t.transport[tm], value: inR.filter((s) => L.trips.get(s.tripId)?.transport === tm).length }));
          const doneN = d.shipments.filter((s) => s.status === 'delivered').length;
          const failN = d.shipments.filter((s) => s.status === 'delivery_failed' || s.status === 'pickup_failed').length;
          return {
            section, range, series: pts({ local, intl, delivered }), seriesKeys: [S('local', 'شحن محلي'), S('intl', 'شحن دولي'), S('delivered', 'تم التسليم')],
            summary: [
              { label: 'شحنات في الفترة', value: fmtNumber(inR.length) },
              { label: 'إجمالي الوزن المنقول', value: `${fmtNumber(Math.round(weight))} كجم` },
              { label: 'نسبة التسليم الناجح', value: fmtPercent(doneN + failN ? (doneN / (doneN + failN)) * 100 : 0, 1) },
              { label: 'متوسط السعر المتفق عليه', value: fmtMoney(Math.round(inR.reduce((s, x) => s + x.agreedPrice, 0) / Math.max(1, inR.length))), hint: 'معلومة فقط — لا دفع داخل التطبيق' },
            ],
            breakdown: byTransport,
            table: { columns: ['الفترة', 'محلي', 'دولي', 'تم التسليم'], rows: bs.map((b, i) => [b.label, local[i], intl[i], delivered[i]]) },
          };
        }
        case 'rides': {
          const booked = countIn(d.rides, (r) => r.createdAt, bs);
          const seats = sumIn(d.rides, (r) => r.createdAt, (r) => r.passengers, bs);
          const completed = countIn(d.rides, (r) => r.completedAt, bs);
          const inR = d.rides.filter((r) => inRange(r.createdAt, cur));
          return {
            section, range, series: pts({ booked, seats, completed }), seriesKeys: [S('booked', 'حجوزات'), S('seats', 'مقاعد'), S('completed', 'مكتملة')],
            summary: [
              { label: 'حجوزات توصيلة', value: fmtNumber(inR.length) },
              { label: 'مقاعد محجوزة', value: fmtNumber(inR.reduce((s, r) => s + r.passengers, 0)) },
              { label: 'نسبة الإلغاء', value: fmtPercent(d.rides.length ? (d.rides.filter((r) => r.status === 'cancelled').length / d.rides.length) * 100 : 0, 1) },
              { label: 'متوسط سعر الحجز', value: fmtMoney(Math.round(inR.reduce((s, r) => s + r.agreedPrice, 0) / Math.max(1, inR.length))) },
            ],
            breakdown: (['confirmed', 'upcoming', 'ongoing', 'completed', 'cancelled', 'failed'] as const).map((s) => ({ label: t.rideStatus[s], value: d.rides.filter((r) => r.status === s).length })),
            table: { columns: ['الفترة', 'حجوزات', 'مقاعد', 'مكتملة'], rows: bs.map((b, i) => [b.label, booked[i], seats[i], completed[i]]) },
          };
        }
        case 'trips': {
          const dom = countIn(d.trips.filter((x) => x.type === 'domestic' && x.transport === 'private_vehicle'), (x) => x.departAt, bs);
          const pub = countIn(d.trips.filter((x) => x.transport === 'public_transport'), (x) => x.departAt, bs);
          const intl = countIn(d.trips.filter((x) => x.type === 'international'), (x) => x.departAt, bs);
          const routes = Object.entries(d.trips.reduce<Record<string, number>>((m, x) => ((m[routeLabel(x)] = (m[routeLabel(x)] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).slice(0, 8);
          return {
            section, range, series: pts({ dom, pub, intl }), seriesKeys: [S('dom', 'داخلية بسيارة'), S('pub', 'مواصلات عامة'), S('intl', 'دولية')],
            summary: (['upcoming', 'ongoing', 'completed', 'cancelled'] as const).map((s) => ({ label: `رحلات ${t.tripStatus[s]}`, value: fmtNumber(d.trips.filter((x) => x.status === s).length) })),
            breakdown: routes.map(([label, value]) => ({ label, value })),
            table: { columns: ['الفترة', 'داخلية بسيارة', 'مواصلات عامة', 'دولية'], rows: bs.map((b, i) => [b.label, dom[i], pub[i], intl[i]]) },
          };
        }
        case 'subscriptions': {
          const events = d.subscriptions.flatMap((s) => s.history);
          const act = countIn(events.filter((h) => h.action === 'activated'), (h) => h.at, bs);
          const ren = countIn(events.filter((h) => h.action === 'renewed'), (h) => h.at, bs);
          const rev = sumIn(events.filter((h) => h.amount), (h) => h.at, (h) => h.amount ?? 0, bs);
          const st = d.subscriptions.map((s) => subscriptionStatus(s, now));
          return {
            section, range, series: pts({ act, ren, rev }), seriesKeys: [S('act', 'تفعيل'), S('ren', 'تجديد'), S('rev', 'إيراد توضيحي (ج.م)')],
            summary: [
              { label: 'اشتراكات فعّالة', value: fmtNumber(st.filter((s) => s === 'active' || s === 'expiring').length) },
              { label: 'تنتهي خلال 7 أيام', value: fmtNumber(st.filter((s) => s === 'expiring').length) },
              { label: 'إيراد توضيحي للفترة', value: fmtMoney(rev.reduce((a, b) => a + b, 0)), hint: 'أسعار وهمية — بانتظار DEC-02' },
              { label: 'منتهية', value: fmtNumber(st.filter((s) => s === 'expired').length) },
            ],
            breakdown: (['active', 'expiring', 'expired', 'not_activated', 'suspended'] as const).map((s) => ({ label: t.subscriptionStatus[s], value: st.filter((x) => x === s).length })),
            table: { columns: ['الفترة', 'تفعيل', 'تجديد', 'إيراد توضيحي'], rows: bs.map((b, i) => [b.label, act[i], ren[i], rev[i]]) },
          };
        }
        case 'packages': {
          const activations = countIn(d.customerPackages, (p) => p.activatedAt, bs);
          const activeStock = stockAt(d.customerPackages, (p) => p.activatedAt, (p) => (p.deactivatedAt && p.deactivatedAt < p.expiresAt ? p.deactivatedAt : p.expiresAt), bs);
          const limited = d.customerPackages.filter((p) => p.usageLimit !== null);
          const util = limited.length ? (limited.reduce((s, p) => s + p.used / (p.usageLimit ?? 1), 0) / limited.length) * 100 : 0;
          return {
            section, range, series: pts({ activations, activeStock }), seriesKeys: [S('activations', 'تفعيلات جديدة'), S('activeStock', 'باقات سارية')],
            summary: [
              { label: 'باقات سارية', value: fmtNumber(d.customerPackages.filter((p) => ['active', 'near_expiry'].includes(packageStatus(p))).length) },
              { label: 'متوسط الاستهلاك', value: fmtPercent(util, 1), hint: 'للباقات محدودة الاستخدام' },
              { label: 'باقات خلص رصيدها', value: fmtNumber(d.customerPackages.filter((p) => packageStatus(p) === 'exhausted').length) },
              { label: 'باقات منتهية', value: fmtNumber(d.customerPackages.filter((p) => packageStatus(p) === 'expired').length) },
            ],
            breakdown: d.packageTemplates.map((tp) => ({ label: tp.name, value: d.customerPackages.filter((p) => p.templateId === tp.id).length })),
            table: { columns: ['الفترة', 'تفعيلات', 'سارية'], rows: bs.map((b, i) => [b.label, activations[i], activeStock[i]]) },
          };
        }
        case 'incidents': {
          const created = countIn(d.reports, (r) => r.createdAt, bs);
          const resolved = countIn(d.reports.flatMap((r) => r.history.filter((h) => h.label === 'تم حل البلاغ' || h.label.includes('تم الحل'))), (h) => h.at, bs);
          const issues = countIn(d.deliveryIssues, (i) => i.createdAt, bs);
          return {
            section, range, series: pts({ created, resolved, issues }), seriesKeys: [S('created', 'بلاغات جديدة'), S('resolved', 'بلاغات محلولة'), S('issues', 'مشكلات كود التسليم')],
            summary: [
              { label: 'بلاغات مفتوحة', value: fmtNumber(d.reports.filter((r) => ['open', 'in_review', 'awaiting_info'].includes(r.status)).length) },
              { label: 'بلاغات حرجة', value: fmtNumber(d.reports.filter((r) => r.priority === 'critical' && r.status !== 'closed').length) },
              { label: 'مشكلات تسليم غير محلولة', value: fmtNumber(d.deliveryIssues.filter((i) => i.status !== 'resolved').length) },
              { label: 'رحلات متعطلة', value: fmtNumber(d.trips.filter((x) => x.disrupted).length) },
            ],
            breakdown: Object.entries(t.reportCategory).map(([k, label]) => ({ label, value: d.reports.filter((r) => r.category === k).length })).filter((x) => x.value > 0),
            table: { columns: ['الفترة', 'جديدة', 'محلولة', 'مشكلات كود'], rows: bs.map((b, i) => [b.label, created[i], resolved[i], issues[i]]) },
          };
        }
      }
    }, [300, 650]),
};

export const adminsMock: AdminsService = {
  list: (p) =>
    respond(() => {
      const { d } = lookups();
      const rows = d.admins.map((a) => ({ ...a, roleName: d.roles.find((r) => r.id === a.roleId)?.name ?? a.roleId }));
      return queryList(rows, p, {
        searchFields: (r) => [r.name, r.email, r.id, r.roleName],
        filters: { role: (r, v) => r.roleId === v, status: (r, v) => r.status === v },
        sorters: { name: (r) => r.name, lastLoginAt: (r) => r.lastLoginAt ?? '' },
        defaultSort: { key: 'name', dir: 'asc' },
      });
    }),
  save: (a) =>
    respond(() =>
      mutate((d) => {
        const ex = d.admins.find((x) => x.id === a.id);
        if (d.admins.some((x) => x.email.toLowerCase() === a.email.toLowerCase() && x.id !== a.id)) throw new ServiceError('البريد مستخدم لمدير آخر', 'conflict');
        if (ex) Object.assign(ex, a);
        else d.admins.push({ ...a, createdAt: new Date().toISOString() });
        audit(ex ? 'admin.update' : 'admin.create', { kind: 'admin', id: a.id }, `${ex ? 'تعديل' : 'إضافة'} المدير ${a.name}`);
      }),
    ),
  setStatus: (id, status) =>
    respond(() =>
      mutate((d) => {
        if (id === 'AD-01' && status === 'disabled') throw new ServiceError('لا يمكن تعطيل حساب المدير العام التجريبي', 'forbidden');
        const a = d.admins.find((x) => x.id === id)!;
        a.status = status;
        audit('admin.status', { kind: 'admin', id }, `${status === 'active' ? 'تفعيل' : 'تعطيل'} المدير ${a.name}`);
      }),
    ),
  roles: () => respond(() => { const { d } = lookups(); return d.roles.map((r) => ({ ...r, members: d.admins.filter((a) => a.roleId === r.id).length })); }),
  saveRole: (r) =>
    respond(() =>
      mutate((d) => {
        const ex = d.roles.find((x) => x.id === r.id);
        if (ex) Object.assign(ex, r);
        else d.roles.push(r);
        audit('role.save', { kind: 'role', id: r.id }, `${ex ? 'تعديل' : 'إنشاء'} الدور ${r.name}`);
      }),
    ),
  setPermission: (roleId, permission, enabled) =>
    respond(() =>
      mutate((d) => {
        const r = d.roles.find((x) => x.id === roleId)!;
        if (r.id === 'super_admin') throw new ServiceError('صلاحيات المدير العام ثابتة', 'forbidden');
        r.permissions = enabled ? [...new Set([...r.permissions, permission])] : r.permissions.filter((p) => p !== permission);
        audit('role.permission', { kind: 'role', id: roleId }, `${enabled ? 'منح' : 'سحب'} صلاحية ${permission} للدور ${r.name}`);
      }),
    ),
  audit: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.audit.map((a) => toAuditRow(L, a));
      return queryList(rows, p, {
        searchFields: (r) => [r.summary, r.action, r.actorName, r.entity.id],
        filters: { actor: (r, v) => r.actorId === v, kind: (r, v) => r.entity.kind === v, action: (r, v) => r.action.startsWith(v) },
        sorters: { at: (r) => r.at },
        defaultSort: { key: 'at', dir: 'desc' },
      });
    }),
};

export const settingsMock: SettingsService = {
  get: () => respond(() => getDb().settings),
  update: (section, value) =>
    respond(() =>
      mutate((d) => {
        d.settings[section] = value;
        audit('settings.update', { kind: 'settings', id: section }, `تحديث إعدادات ${section}`);
      }),
    ),
};

export const searchMock: SearchService = {
  search: (q) =>
    respond(() => {
      const L = lookups();
      const s = q.trim().toLowerCase();
      if (s.length < 2) return [];
      const hit = (...f: (string | undefined)[]) => f.some((x) => x?.toLowerCase().includes(s));
      const out: SearchResult[] = [];
      L.d.customers.filter((c) => hit(c.name, c.id, c.phone, c.email)).slice(0, 5).forEach((c) => out.push({ kind: 'customer', id: c.id, title: c.name, subtitle: `عميل · ${c.id}`, href: `/customers/${c.id}` }));
      L.d.captains.filter((c) => hit(c.name, c.id, c.phone, c.vehicle?.plate)).slice(0, 5).forEach((c) => out.push({ kind: 'captain', id: c.id, title: c.name, subtitle: `كابتن · ${c.id} · ${t.verificationStatus[c.verification.status]}`, href: `/captains/${c.id}` }));
      L.d.trips.filter((x) => hit(x.id, x.origin.label, x.destination.label)).slice(0, 5).forEach((x) => out.push({ kind: 'trip', id: x.id, title: `رحلة ${x.id}`, subtitle: `${routeLabel(x)} · ${t.tripStatus[x.status]}`, href: `/trips/${x.id}` }));
      L.d.shipments.filter((x) => hit(x.id)).slice(0, 5).forEach((x) => out.push({ kind: 'shipment', id: x.id, title: `شحنة ${x.id}`, subtitle: `${t.services[x.service]} · ${t.shipmentStatus[x.status]}`, href: `/shipments/${x.id}` }));
      L.d.rides.filter((x) => hit(x.id)).slice(0, 5).forEach((x) => out.push({ kind: 'ride', id: x.id, title: `توصيلة ${x.id}`, subtitle: t.rideStatus[x.status], href: `/rides/${x.id}` }));
      L.d.requests.filter((x) => hit(x.id) && x.stage !== 'confirmed').slice(0, 4).forEach((x) => out.push({ kind: 'request', id: x.id, title: `طلب ${x.id}`, subtitle: t.requestStage[x.stage], href: `/negotiations/${x.id}` }));
      L.d.reports.filter((x) => hit(x.id, x.title)).slice(0, 4).forEach((x) => out.push({ kind: 'report', id: x.id, title: `${x.id} · ${x.title}`, subtitle: t.reportStatus[x.status], href: `/reports/${x.id}` }));
      return out;
    }, [80, 200]),
};

export const demoMock: DemoService = {
  reset: () => respond(() => resetDb(), [400, 700]),
};
