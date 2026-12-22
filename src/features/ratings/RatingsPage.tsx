import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@mui/material';
import { Star, EyeOff, Check, Flag } from 'lucide-react';
import { services } from '@/services';
import type { RatingRow } from '@/services/contracts';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { useAction } from '@/hooks/useAction';
import { useCan } from '@/store/authStore';
import { useUiStore } from '@/store/uiStore';
import { serviceColors } from '@/theme/tokens';
import { Page, PageHeader, Section } from '@/components/ui/Layout';
import { ConfirmDialog } from '@/components/ui/Overlays';
import { DataTable, type Column } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, PillTabs, optionsFrom } from '@/components/data/Filters';
import { Badge, ProposedBadge, ServiceBadge } from '@/components/ui/Badge';
import { CardSkeleton } from '@/components/feedback/States';
import { ratingColumns, Stars } from '@/features/shared/columns';
import { fmtDecimal, fmtNumber, fmtRelative } from '@/utils/format';
import { t } from '@/i18n';

export default function RatingsPage() {
  const can = useCan();
  const mode = useUiStore((s) => s.mode);
  const q = useListQuery(['score', 'service', 'flagged', 'captain']);
  const list = usePaged('ratings', q.params, services.ratings.list);
  const sum = useQuery({ queryKey: ['ratings-summary'], queryFn: () => services.ratings.summary() });
  const [mod, setMod] = useState<{ r: RatingRow; d: 'kept' | 'hidden' } | null>(null);
  const moderate = useAction((a: { id: string; d: 'kept' | 'hidden' }) => services.ratings.moderate(a.id, a.d), { success: (_, a) => (a.d === 'hidden' ? 'تم إخفاء التقييم من الملف العام' : 'تم الإبقاء على التقييم'), onSuccess: () => setMod(null) });
  const s = sum.data;
  const maxDist = Math.max(1, ...(s?.distribution.map((x) => x.count) ?? [1]));

  const columns: Column<RatingRow>[] = [
    ...ratingColumns,
    {
      key: 'flag', header: 'الإشراف', render: (r) => (r.flag ? (
        <div className="flex flex-col items-start gap-1">
          <Badge tone={r.flag.status === 'pending' ? 'warning' : r.flag.status === 'hidden' ? 'neutral' : 'success'} dot>{r.flag.status === 'pending' ? 'بلاغ بانتظار المراجعة' : r.flag.status === 'hidden' ? 'مخفي' : 'تم الإبقاء'}</Badge>
          <span className="max-w-[200px] truncate text-[11px] text-ink-2">{r.flag.reason} · {fmtRelative(r.flag.at)}</span>
        </div>
      ) : <span className="text-xs text-ink-2">—</span>),
    },
    ...(can('ratings.moderate') ? [{
      key: 'actions', header: t.common.actions, align: 'end' as const, render: (r: RatingRow) => (
        <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          {r.flag?.status !== 'hidden' && <Button size="small" variant="outlined" color="error" startIcon={<EyeOff className="size-3.5" />} onClick={() => setMod({ r, d: 'hidden' })}>إخفاء</Button>}
          {r.flag && r.flag.status !== 'kept' && <Button size="small" variant="outlined" startIcon={<Check className="size-3.5" />} onClick={() => setMod({ r, d: 'kept' })}>إبقاء</Button>}
        </div>
      ),
    }] : []),
  ];

  return (
    <Page>
      <PageHeader
        title={t.nav.ratings}
        icon={<Star className="size-5" />}
        description="تقييمات العملاء للكباتن بعد اكتمال الحجز. الإشراف يخفي التقييم المسيء من الملف العام دون حذفه من السجل."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.ratings }]}
        badges={<ProposedBadge title="إشراف الإدارة على التقييمات قدرة مقترحة" />}
      />
      <div className="mb-5 grid gap-5 lg:grid-cols-3">
        {!s ? [0, 1, 2].map((i) => <CardSkeleton key={i} height={190} />) : (
          <>
            <Section title="متوسط التقييم">
              <div className="flex items-end gap-3"><span className="tabular text-5xl font-extrabold text-ink">{fmtDecimal(s.avg)}</span><span className="pb-2 text-sm text-ink-2">من 5 · {fmtNumber(s.count)} تقييم ظاهر</span></div>
              <div className="mt-3"><Stars score={Math.round(s.avg)} /></div>
              {s.flagged > 0 && <button type="button" onClick={() => q.setFilter('flagged', 'pending')} className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold text-warning-text hover:underline"><Flag className="size-4" />{s.flagged} بلاغات على تقييمات بانتظار المراجعة</button>}
            </Section>
            <Section title="توزيع الدرجات">
              <ul className="flex flex-col gap-2">
                {s.distribution.map((d) => (
                  <li key={d.score}>
                    <button type="button" onClick={() => q.setFilter('score', q.filters.score === String(d.score) ? undefined : String(d.score))} className="flex w-full items-center gap-3 text-sm" aria-label={`${d.score} نجوم: ${d.count}`}>
                      <span className="tabular w-6 font-bold">{d.score}★</span>
                      <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-neutral-bg"><span className={`block h-full rounded-full ${q.filters.score === String(d.score) ? 'bg-action' : 'bg-warning'}`} style={{ width: `${(d.count / maxDist) * 100}%` }} /></span>
                      <span className="tabular w-8 text-end text-ink-2s">{d.count}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
            <Section title="حسب الخدمة">
              <ul className="flex flex-col gap-4">
                {s.byService.map((b) => (
                  <li key={b.service} className="flex items-center justify-between gap-3">
                    <ServiceBadge service={b.service} />
                    <span className="flex items-center gap-2"><span className="h-1.5 w-20 overflow-hidden rounded-full bg-neutral-bg"><span className="block h-full rounded-full" style={{ width: `${(b.avg / 5) * 100}%`, background: serviceColors[mode][b.service] }} /></span><b className="tabular">{fmtDecimal(b.avg)}</b><span className="text-xs text-ink-2">({b.count})</span></span>
                  </li>
                ))}
              </ul>
            </Section>
          </>
        )}
      </div>
      <div className="mb-4"><PillTabs ariaLabel="الإشراف" value={q.filters.flagged ?? 'all'} onChange={(v) => q.setFilter('flagged', v)} items={[{ value: 'all', label: 'كل التقييمات' }, { value: 'pending', label: 'بانتظار المراجعة', count: s?.flagged }, { value: 'flagged', label: 'كل المُبلّغ عنها' }, { value: 'clean', label: 'بدون بلاغ' }]} /></div>
      <div className="kh-card overflow-hidden">
        <FilterBar q={q} searchPlaceholder="رقم الحجز أو اسم الطرف أو نص التعليق…" actions={<ExportButton filename="ratings" list={services.ratings.list} params={q.params} columns={[
          { header: 'التقييم', value: (r) => r.id }, { header: 'الحجز', value: (r) => r.bookingId }, { header: 'الخدمة', value: (r) => t.services[r.service] }, { header: 'الدرجة', value: (r) => r.score },
          { header: 'العميل', value: (r) => r.customerName }, { header: 'الكابتن', value: (r) => r.captainName }, { header: 'التعليق', value: (r) => r.comment ?? '' }, { header: 'الإشراف', value: (r) => r.flag?.status ?? '' }, { header: 'التاريخ', value: (r) => r.createdAt },
        ]} />}>
          <FilterSelect label="الدرجة" value={q.filters.score} onChange={(v) => q.setFilter('score', v)} options={[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} نجوم` }))} minWidth={110} />
          <FilterSelect label="الخدمة" value={q.filters.service} onChange={(v) => q.setFilter('service', v)} options={optionsFrom(t.services)} minWidth={120} />
        </FilterBar>
        <DataTable caption="التقييمات" columns={columns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} onPageSize={q.setPageSize} sort={q.sort} onSort={q.setSort} rowTone={(r) => (r.flag?.status === 'pending' ? 'bg-warning-bg/40' : undefined)} />
      </div>
      <ConfirmDialog
        open={!!mod}
        tone={mod?.d === 'hidden' ? 'error' : 'primary'}
        title={mod?.d === 'hidden' ? 'إخفاء التقييم' : 'الإبقاء على التقييم'}
        body={mod?.d === 'hidden' ? 'سيُخفى التقييم من ملف الكابتن العام ويُستبعد من المتوسط، ويبقى محفوظًا في السجل.' : 'سيبقى التقييم ظاهرًا ويُغلق البلاغ عليه.'}
        confirmLabel={mod?.d === 'hidden' ? 'إخفاء' : 'إبقاء'}
        loading={moderate.isPending} error={moderate.error}
        onClose={() => setMod(null)}
        onConfirm={() => { if (mod) moderate.mutate({ id: mod.r.id, d: mod.d }); }}
      />
    </Page>
  );
}
