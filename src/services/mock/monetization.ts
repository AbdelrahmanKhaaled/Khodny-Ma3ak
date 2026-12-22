import { audit, currentActor, mutate } from '@/mocks/db';
import type { PackagesService, SubscriptionsService } from '@/services/contracts';
import { ServiceError } from '@/services/contracts';
import { packageStatus, subscriptionStatus } from '@/services/domain/rules';
import { buckets, sumIn } from './analytics';
import { lookups, queryList, respond, toPackageRow, toSubscriptionRow } from './core';

const DAY = 86400000;

export const packagesMock: PackagesService = {
  templates: () =>
    respond(() => {
      const { d } = lookups();
      return d.packageTemplates.map((t) => {
        const acts = d.customerPackages.filter((p) => p.templateId === t.id);
        return { ...t, totalActivations: acts.length, activeCount: acts.filter((p) => ['active', 'near_expiry'].includes(packageStatus(p))).length };
      });
    }),
  saveTemplate: (t) =>
    respond(() =>
      mutate((d) => {
        const existing = d.packageTemplates.find((x) => x.id === t.id);
        if (existing) Object.assign(existing, t);
        else d.packageTemplates.push({ ...t, createdAt: new Date().toISOString() });
        audit(existing ? 'package_template.update' : 'package_template.create', { kind: 'package_template', id: t.id }, `${existing ? 'تعديل' : 'إنشاء'} قالب الباقة ${t.name}`);
      }),
    ),
  activations: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.customerPackages.map((x) => toPackageRow(L, x));
      return queryList(rows, p, {
        searchFields: (r) => [r.id, r.customerName, r.customerId, r.templateName],
        filters: { status: (r, v) => r.status === v, template: (r, v) => r.templateId === v, customer: (r, v) => r.customerId === v },
        sorters: { activatedAt: (r) => r.activatedAt, expiresAt: (r) => r.expiresAt, used: (r) => r.used },
        defaultSort: { key: 'activatedAt', dir: 'desc' },
      });
    }),
  activate: (input) =>
    respond(() =>
      mutate((d) => {
        const cust = d.customers.find((c) => c.id === input.customerId);
        const tpl = d.packageTemplates.find((t) => t.id === input.templateId);
        if (!cust || !tpl) throw new ServiceError('بيانات غير صالحة', 'validation');
        if (cust.status !== 'active') throw new ServiceError('لا يمكن تفعيل باقة لحساب موقوف', 'conflict');
        const hasActive = d.customerPackages.some((p) => p.customerId === cust.id && ['active', 'near_expiry'].includes(packageStatus(p)));
        if (hasActive) throw new ServiceError('العميل لديه باقة فعّالة بالفعل. ألغِ تفعيلها أولًا أو مدّد صلاحيتها.', 'conflict');
        const start = new Date(input.startDate).getTime();
        const nextId = Math.max(7000, ...d.customerPackages.map((p) => Number(p.id.split('-')[1]))) + 1;
        const pkg = { id: `PA-${nextId}`, customerId: cust.id, templateId: tpl.id, usageLimit: input.usageLimit, used: 0, activatedAt: new Date(start).toISOString(), expiresAt: new Date(start + input.validityDays * DAY).toISOString(), activatedBy: currentActor(), note: input.note };
        d.customerPackages.unshift(pkg);
        audit('package.activate', { kind: 'customer', id: cust.id }, `تفعيل ${tpl.name} للعميل ${cust.name} (${input.usageLimit ?? 'غير محدود'} استخدام / ${input.validityDays} يوم)`);
        return toPackageRow(lookups(d), pkg);
      }),
    ),
  deactivate: (id, reason) =>
    respond(() =>
      mutate((d) => {
        const p = d.customerPackages.find((x) => x.id === id)!;
        p.deactivatedAt = new Date().toISOString();
        p.note = reason;
        audit('package.deactivate', { kind: 'customer', id: p.customerId }, `إلغاء تفعيل الباقة ${id} — ${reason}`);
      }),
    ),
  extend: (id, extraDays) =>
    respond(() =>
      mutate((d) => {
        const p = d.customerPackages.find((x) => x.id === id)!;
        const base = Math.max(Date.now(), new Date(p.expiresAt).getTime());
        p.expiresAt = new Date(base + extraDays * DAY).toISOString();
        audit('package.extend', { kind: 'customer', id: p.customerId }, `تمديد الباقة ${id} لمدة ${extraDays} يوم`);
      }),
    ),
};

export const subscriptionsMock: SubscriptionsService = {
  list: (p) =>
    respond(() => {
      const L = lookups();
      const rows = L.d.captains.map((c) => toSubscriptionRow(L, c.id));
      return queryList(rows, p, {
        searchFields: (r) => [r.captainName, r.captainId, r.id, r.planName],
        filters: { status: (r, v) => r.status === v, plan: (r, v) => r.planId === v, eligible: (r, v) => (v === 'yes' ? r.eligible : !r.eligible), captain: (r, v) => r.captainId === v },
        sorters: { endAt: (r) => r.endAt ?? '', captainName: (r) => r.captainName, daysLeft: (r) => r.daysLeft ?? -9999 },
        defaultSort: { key: 'endAt', dir: 'asc' },
      });
    }),
  plans: () =>
    respond(() => {
      const { d } = lookups();
      return d.plans.map((p) => ({ ...p, subscribers: d.subscriptions.filter((s) => s.planId === p.id && ['active', 'expiring'].includes(subscriptionStatus(s))).length }));
    }),
  savePlan: (plan) =>
    respond(() =>
      mutate((d) => {
        const ex = d.plans.find((x) => x.id === plan.id);
        if (ex) Object.assign(ex, plan);
        else d.plans.push(plan);
        audit('plan.save', { kind: 'plan', id: plan.id }, `${ex ? 'تعديل' : 'إضافة'} خطة ${plan.name} (سعر توضيحي)`);
      }),
    ),
  activate: (captainId, planId) =>
    respond(() =>
      mutate((d) => {
        const sub = d.subscriptions.find((s) => s.captainId === captainId)!;
        const plan = d.plans.find((p) => p.id === planId)!;
        const cap = d.captains.find((c) => c.id === captainId)!;
        const status = subscriptionStatus(sub);
        if (status === 'active' || status === 'expiring') throw new ServiceError('الاشتراك فعّال بالفعل — استخدم التجديد', 'conflict');
        const now = Date.now();
        sub.planId = planId;
        sub.startAt = new Date(now).toISOString();
        sub.endAt = new Date(now + plan.durationDays * DAY).toISOString();
        sub.suspended = false;
        sub.history.push({ id: `SE-${now.toString(36)}`, at: sub.startAt, action: 'activated', by: currentActor(), planId, amount: plan.illustrativePrice });
        audit('subscription.activate', { kind: 'captain', id: captainId }, `تفعيل يدوي (مقترح — DEC-02) لـ ${plan.name} للكابتن ${cap.name}`);
      }),
    ),
  renew: (captainId) =>
    respond(() =>
      mutate((d) => {
        const sub = d.subscriptions.find((s) => s.captainId === captainId)!;
        if (!sub.planId) throw new ServiceError('لا توجد خطة لتجديدها', 'validation');
        const plan = d.plans.find((p) => p.id === sub.planId)!;
        const base = Math.max(Date.now(), new Date(sub.endAt ?? Date.now()).getTime());
        sub.endAt = new Date(base + plan.durationDays * DAY).toISOString();
        const at = new Date().toISOString();
        sub.history.push({ id: `SE-${Date.now().toString(36)}`, at, action: 'renewed', by: currentActor(), planId: plan.id, amount: plan.illustrativePrice });
        audit('subscription.renew', { kind: 'captain', id: captainId }, `تجديد ${plan.name} حتى ${sub.endAt.slice(0, 10)}`);
      }),
    ),
  setSuspended: (captainId, suspended) =>
    respond(() =>
      mutate((d) => {
        const sub = d.subscriptions.find((s) => s.captainId === captainId)!;
        sub.suspended = suspended;
        sub.history.push({ id: `SE-${Date.now().toString(36)}`, at: new Date().toISOString(), action: suspended ? 'suspended' : 'resumed', by: currentActor(), planId: sub.planId ?? '' });
        audit(suspended ? 'subscription.suspend' : 'subscription.resume', { kind: 'captain', id: captainId }, `${suspended ? 'إيقاف' : 'استئناف'} اشتراك الكابتن ${captainId}`);
      }),
    ),
  revenue: (range) =>
    respond(() => {
      const { d } = lookups();
      const bs = buckets(range);
      const events = d.subscriptions.flatMap((s) => s.history.filter((h) => h.amount));
      const values = sumIn(events, (h) => h.at, (h) => h.amount ?? 0, bs);
      const start = bs[0].start;
      const inR = events.filter((h) => h.at >= start);
      return {
        series: bs.map((b, i) => ({ label: b.label, revenue: values[i] })),
        total: inR.reduce((s, h) => s + (h.amount ?? 0), 0),
        byPlan: d.plans.map((p) => ({ label: p.name, value: inR.filter((h) => h.planId === p.id).reduce((s, h) => s + (h.amount ?? 0), 0) })),
      };
    }),
};
