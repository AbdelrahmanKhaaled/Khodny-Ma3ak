import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, IconButton, MenuItem, TextField, Tooltip } from '@mui/material';
import { BadgeCheck, RefreshCcw, PauseCircle, PlayCircle, Zap, Pencil, Info } from 'lucide-react';
import { services } from '@/services';
import type { DateRangeKey, SubscriptionRow } from '@/services/contracts';
import type { SubscriptionPlan } from '@/types/domain';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { useAction } from '@/hooks/useAction';
import { useCan } from '@/store/authStore';
import { Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { ConfirmDialog, FormDialog } from '@/components/ui/Overlays';
import { DataTable, type Column } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, PillTabs, RangeToggle, optionsFrom } from '@/components/data/Filters';
import { Badge, PendingDecisionBadge, ProposedBadge, StatusBadge } from '@/components/ui/Badge';
import { Ltr, Money, PersonCell } from '@/components/ui/Text';
import { BarsChart } from '@/components/charts/Charts';
import { CardSkeleton } from '@/components/feedback/States';
import { fmtDate, fmtMoney } from '@/utils/format';
import { t } from '@/i18n';

type Act = { kind: 'activate' | 'renew' | 'suspend' | 'resume'; row: SubscriptionRow } | null;

function PlanDialog({ plan, onClose }: { plan: SubscriptionPlan | null; onClose: () => void }) {
  const [form, setForm] = useState<SubscriptionPlan | null>(plan);
  const save = useAction((p: SubscriptionPlan) => services.subscriptions.savePlan(p), { success: 'تم حفظ الخطة (سعر توضيحي)', onSuccess: onClose });
  const valid = !!form && form.name.trim().length >= 3 && form.durationDays >= 1 && form.illustrativePrice >= 0;
  return (
    <FormDialog error={save.error}
      open={!!plan}
      onClose={onClose}
      title="تعديل خطة الاشتراك"
      subtitle="الأسعار توضيحية — التسعير ومزوّد الدفع وآلية التفعيل قرارات معلّقة (DEC-02)."
      onSubmit={() => { if (form && valid) save.mutate(form); }}
      actions={<><Button onClick={onClose}>{t.common.cancel}</Button><Button type="submit" variant="contained" disabled={!valid || save.isPending}>{t.common.save}</Button></>}
    >
      {form && (
        <>
          <TextField label="اسم الخطة" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={form.name.trim().length < 3} helperText={form.name.trim().length < 3 ? '3 أحرف على الأقل' : ' '} />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField type="number" label="المدة (يوم)" value={form.durationDays} onChange={(e) => setForm({ ...form, durationDays: Number(e.target.value) })} />
            <TextField type="number" label="السعر التوضيحي (ج.م)" value={form.illustrativePrice} onChange={(e) => setForm({ ...form, illustrativePrice: Number(e.target.value) })} />
          </div>
          <TextField label="الوصف" multiline minRows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </>
      )}
    </FormDialog>
  );
}

export default function SubscriptionsPage() {
  const can = useCan();
  const manage = can('subscriptions.manage');
  const [range, setRange] = useState<DateRangeKey>('12m');
  const q = useListQuery(['status', 'plan', 'eligible', 'captain'], { pageSize: 10 });
  const list = usePaged('subscriptions', q.params, services.subscriptions.list);
  const all = usePaged('subscriptions-all', { pageSize: 100000 }, services.subscriptions.list);
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => services.subscriptions.plans() });
  const revenue = useQuery({ queryKey: ['revenue', range], queryFn: () => services.subscriptions.revenue(range), placeholderData: (p) => p });
  const [act, setAct] = useState<Act>(null);
  const [planId, setPlanId] = useState('PL-M');
  const [editPlan, setEditPlan] = useState<SubscriptionPlan | null>(null);
  const counts = (all.data?.items ?? []).reduce<Record<string, number>>((a, s) => ({ ...a, [s.status]: (a[s.status] ?? 0) + 1 }), {});

  const run = useAction(async (a: NonNullable<Act> & { planId?: string }) => {
    if (a.kind === 'activate') return services.subscriptions.activate(a.row.captainId, a.planId!);
    if (a.kind === 'renew') return services.subscriptions.renew(a.row.captainId);
    return services.subscriptions.setSuspended(a.row.captainId, a.kind === 'suspend');
  }, { success: (_, a) => ({ activate: 'تم تفعيل الاشتراك (إجراء إداري مقترح)', renew: 'تم تجديد الاشتراك', suspend: 'تم إيقاف الاشتراك', resume: 'تم استئناف الاشتراك' })[a.kind], onSuccess: () => setAct(null) });

  const columns: Column<SubscriptionRow>[] = [
    { key: 'captain', header: 'الكابتن', sortKey: 'captainName', primary: true, render: (r) => <PersonCell name={r.captainName} sub={<Ltr>{r.captainId}</Ltr>} to={`/captains/${r.captainId}`} /> },
    { key: 'verified', header: 'التحقق', hideBelow: 'xl', render: (r) => (r.captainVerified ? <Badge tone="success" dot>موثّق</Badge> : <Badge tone="outline" dot>غير موثّق</Badge>) },
    { key: 'plan', header: 'الخطة', render: (r) => r.planName || <span className="text-ink-2">—</span> },
    { key: 'endAt', header: 'ينتهي', sortKey: 'endAt', render: (r) => <div className="text-sm"><p>{fmtDate(r.endAt)}</p>{r.daysLeft !== null && r.daysLeft >= 0 && <p className="text-xs text-ink-2">متبقي {r.daysLeft} يوم</p>}</div> },
    { key: 'eligible', header: 'مؤهل للنشر', hideBelow: 'lg', render: (r) => (r.eligible ? <span className="text-xs font-bold text-success-text">نعم</span> : <span className="text-xs font-bold text-error-text">لا</span>) },
    { key: 'status', header: 'الحالة', render: (r) => <StatusBadge kind="subscriptionStatus" value={r.status} /> },
    ...(manage ? [{
      key: 'actions', header: t.common.actions, align: 'end' as const, render: (r: SubscriptionRow) => (
        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {['not_activated', 'expired'].includes(r.status) && <Tooltip title="تفعيل يدوي (مقترح)"><IconButton size="small" aria-label={`تفعيل اشتراك ${r.captainName}`} onClick={() => { setPlanId(r.planId ?? 'PL-M'); setAct({ kind: 'activate', row: r }); }}><Zap className="size-4" /></IconButton></Tooltip>}
          {['active', 'expiring'].includes(r.status) && <Tooltip title="تجديد"><IconButton size="small" aria-label={`تجديد اشتراك ${r.captainName}`} onClick={() => setAct({ kind: 'renew', row: r })}><RefreshCcw className="size-4" /></IconButton></Tooltip>}
          {['active', 'expiring'].includes(r.status) && <Tooltip title="إيقاف"><IconButton size="small" aria-label={`إيقاف اشتراك ${r.captainName}`} sx={{ color: 'error.main' }} onClick={() => setAct({ kind: 'suspend', row: r })}><PauseCircle className="size-4" /></IconButton></Tooltip>}
          {r.status === 'suspended' && <Tooltip title="استئناف"><IconButton size="small" aria-label={`استئناف اشتراك ${r.captainName}`} onClick={() => setAct({ kind: 'resume', row: r })}><PlayCircle className="size-4" /></IconButton></Tooltip>}
        </div>
      ),
    }] : []),
  ];

  return (
    <Page>
      <PageHeader
        title={t.nav.subscriptions}
        icon={<BadgeCheck className="size-5" />}
        description="مصدر الإيراد الوحيد للمنصة: اشتراك الكابتن شرط لنشر الرحلات واستقبال الطلبات. لا عمولات على النقل ولا دفع للنقل داخل التطبيق."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.subscriptions }]}
        badges={<PendingDecisionBadge dec="DEC-02" />}
      />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        {(Object.keys(t.subscriptionStatus) as (keyof typeof t.subscriptionStatus)[]).map((k) => (
          <button key={k} type="button" onClick={() => q.setFilter('status', q.filters.status === k ? undefined : k)} className={`kh-card p-4 text-start hover:border-line-strong ${q.filters.status === k ? 'border-action ring-1 ring-action' : ''}`}>
            <StatusBadge kind="subscriptionStatus" value={k} />
            <p className="tabular mt-3 text-2xl font-extrabold text-ink">{counts[k] ?? 0}</p>
          </button>
        ))}
      </div>

      <div className="mb-5 grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Section title="إيرادات الاشتراكات (توضيحية)" subtitle={revenue.data ? `الإجمالي ${fmtMoney(revenue.data.total)} — مبالغ توضيحية لا تمثل تحصيلًا فعليًا` : undefined} actions={<RangeToggle value={range} onChange={setRange} />}>
          {revenue.data ? <BarsChart data={revenue.data.series} series={[{ key: 'revenue', label: 'الإيراد التوضيحي' }]} fmt={fmtMoney} height={240} ariaLabel="إيرادات الاشتراكات عبر الزمن" /> : <CardSkeleton height={240} />}
        </Section>
        <Section title="خطط الاشتراك" subtitle="أسعار توضيحية">
          <ul className="flex flex-col gap-3">
            {(plans.data ?? []).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
                <div className="min-w-0">
                  <p className="font-bold text-ink">{p.name} <span className="text-xs font-normal text-ink-2">· {p.durationDays} يوم</span></p>
                  <p className="truncate text-xs text-ink-2">{p.subscribers} مشترك فعّال · {p.description}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Money value={p.illustrativePrice} />
                  {manage && <IconButton size="small" aria-label={`تعديل ${p.name}`} onClick={() => setEditPlan(p)}><Pencil className="size-4" /></IconButton>}
                </div>
              </li>
            ))}
          </ul>
          {revenue.data && <p className="mt-3 text-xs text-ink-2">حسب الخطة في الفترة: {revenue.data.byPlan.map((b) => `${b.label} ${fmtMoney(b.value)}`).join(' · ')}</p>}
        </Section>
      </div>

      <div className="mb-4"><PillTabs ariaLabel="الأهلية" value={q.filters.eligible ?? 'all'} onChange={(v) => q.setFilter('eligible', v)} items={[{ value: 'all', label: 'كل الكباتن' }, { value: 'yes', label: 'مؤهلون للنشر' }, { value: 'no', label: 'غير مؤهلين' }]} /></div>
      <div className="kh-card overflow-hidden">
        <FilterBar q={q} searchPlaceholder="اسم الكابتن أو المعرّف…" actions={<ExportButton filename="captain-subscriptions" list={services.subscriptions.list} params={q.params} columns={[
          { header: 'الكابتن', value: (r) => r.captainName }, { header: 'المعرّف', value: (r) => r.captainId }, { header: 'الخطة', value: (r) => r.planName }, { header: 'البداية', value: (r) => r.startAt ?? '' },
          { header: 'النهاية', value: (r) => r.endAt ?? '' }, { header: 'الحالة', value: (r) => t.subscriptionStatus[r.status] }, { header: 'مؤهل للنشر', value: (r) => (r.eligible ? 'نعم' : 'لا') },
        ]} />}>
          <FilterSelect label="الحالة" value={q.filters.status} onChange={(v) => q.setFilter('status', v)} options={optionsFrom(t.subscriptionStatus)} minWidth={140} />
          <FilterSelect label="الخطة" value={q.filters.plan} onChange={(v) => q.setFilter('plan', v)} options={(plans.data ?? []).map((p) => ({ value: p.id, label: p.name }))} minWidth={130} />
          {q.filters.captain && <Badge tone="info">الكابتن <Ltr>{q.filters.captain}</Ltr></Badge>}
        </FilterBar>
        <DataTable caption="اشتراكات الكباتن" columns={columns} rows={list.data?.items} rowKey={(r) => r.captainId} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} onPageSize={q.setPageSize} sort={q.sort} onSort={q.setSort} />
      </div>

      <ConfirmDialog
        open={!!act}
        tone={act?.kind === 'suspend' ? 'error' : 'primary'}
        title={act ? `${{ activate: 'تفعيل اشتراك', renew: 'تجديد اشتراك', suspend: 'إيقاف اشتراك', resume: 'استئناف اشتراك' }[act.kind]} ${act.row.captainName}` : ''}
        body={act?.kind === 'activate'
          ? <span className="flex flex-col gap-2"><span className="flex items-center gap-2"><ProposedBadge />تفعيل يدوي من الإدارة.</span>آلية التفعيل الفعلية (دفع/تحصيل) لم تُحسم بعد (DEC-02). لا يتم تحصيل أي مبلغ هنا.</span>
          : act?.kind === 'renew' ? `يُمدَّد الاشتراك بمدة خطة ${act.row.planName} من تاريخ الانتهاء الحالي.`
          : act?.kind === 'suspend' ? 'لن يتمكن الكابتن من نشر رحلات جديدة حتى الاستئناف. الحجوزات المؤكدة لا تتأثر تلقائيًا.' : 'يعود الكابتن مؤهلًا للنشر إذا كان موثّقًا والاشتراك ساريًا.'}
        confirmLabel={t.common.confirm}
        loading={run.isPending} error={run.error}
        onClose={() => setAct(null)}
        onConfirm={() => { if (act) run.mutate({ ...act, planId }); }}
      >
        {act?.kind === 'activate' && (
          <TextField select fullWidth label="الخطة" value={planId} onChange={(e) => setPlanId(e.target.value)} sx={{ mt: 2 }}>
            {(plans.data ?? []).filter((p) => p.active).map((p) => <MenuItem key={p.id} value={p.id}>{p.name} · {fmtMoney(p.illustrativePrice)} (توضيحي)</MenuItem>)}
          </TextField>
        )}
        {act?.kind === 'activate' && !act.row.captainVerified && <div className="mt-3"><Notice tone="warning" icon={<Info className="size-5" />}>الكابتن غير موثّق — لن يصبح مؤهلًا للنشر حتى اعتماد هويته.</Notice></div>}
      </ConfirmDialog>
      <PlanDialog key={editPlan?.id ?? "none"} plan={editPlan} onClose={() => setEditPlan(null)} />
    </Page>
  );
}
