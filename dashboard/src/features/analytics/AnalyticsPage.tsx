import { useSearchParams } from 'react-router';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Button } from '@mui/material';
import { BarChart3, Download, Info } from 'lucide-react';
import { services } from '@/services';
import type { AnalyticsSection, DateRangeKey } from '@/services/contracts';
import { useCan } from '@/store/authStore';
import { Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { PillTabs, RangeToggle, RANGE_LABELS } from '@/components/data/Filters';
import { BarsChart, TrendChart } from '@/components/charts/Charts';
import { CardSkeleton, ErrorState } from '@/components/feedback/States';
import { Badge, PendingDecisionBadge } from '@/components/ui/Badge';
import { downloadCsv, stamp, toCsv } from '@/utils/csv';
import { fmtMoney, fmtNumber } from '@/utils/format';
import { toast } from '@/store/toastStore';
import { t } from '@/i18n';

const SECTIONS: { value: AnalyticsSection; label: string }[] = [
  { value: 'customers', label: 'العملاء' },
  { value: 'captains', label: 'الكباتن' },
  { value: 'verification', label: 'التحقق' },
  { value: 'shipments', label: 'الشحنات' },
  { value: 'rides', label: 'التوصيلات' },
  { value: 'trips', label: 'الرحلات' },
  { value: 'subscriptions', label: 'الاشتراكات' },
  { value: 'packages', label: 'باقات العملاء' },
  { value: 'incidents', label: 'البلاغات والمشكلات' },
];
const RANGES = Object.keys(RANGE_LABELS) as DateRangeKey[];
/** Money series never share an axis with counts (one-axis rule) — they get their own chart. */
const isMoney = (key: string) => key === 'rev';

export default function AnalyticsPage() {
  const can = useCan();
  const [sp, setSp] = useSearchParams();
  const section = (SECTIONS.some((s) => s.value === sp.get('section')) ? sp.get('section') : 'customers') as AnalyticsSection;
  const range = (RANGES.includes(sp.get('range') as DateRangeKey) ? sp.get('range') : '30d') as DateRangeKey;
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); n.set(k, v); setSp(n, { replace: true }); };
  const q = useQuery({ queryKey: ['analytics', section, range], queryFn: () => services.analytics.section(section, range), placeholderData: keepPreviousData });
  const d = q.data;
  const label = SECTIONS.find((s) => s.value === section)!.label;

  const countKeys = d?.seriesKeys.filter((k) => !isMoney(k.key)) ?? [];
  const moneyKeys = d?.seriesKeys.filter((k) => isMoney(k.key)) ?? [];
  /** Sparse small integer counts read better as columns than as a smoothed area (avoids implied interpolation). */
  const sparse = !!d && d.series.every((p) => countKeys.every((k) => Number(p[k.key]) <= 12));
  const breakdownTotal = d?.breakdown.reduce((a, b) => a + b.value, 0) ?? 0;

  const exportTable = () => {
    if (!d) return;
    const csv = toCsv(d.table.rows, d.table.columns.map((h, i) => ({ header: h, value: (r: (string | number)[]) => r[i] })));
    downloadCsv(`analytics-${section}-${range}-${stamp()}`, csv);
    toast.success(`تم تصدير ${fmtNumber(d.table.rows.length)} صف`);
  };

  return (
    <Page>
      <PageHeader
        title={t.nav.analytics}
        icon={<BarChart3 className="size-5" />}
        description="مؤشرات محسوبة من نفس البيانات التجريبية التي تعرضها باقي الوحدات. الإيرادات مصدرها اشتراكات الكباتن فقط — لا عمولات ولا مدفوعات نقل داخل التطبيق."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.analytics }]}
        actions={<>
          <RangeToggle value={range} onChange={(r) => set('range', r)} />
          {can('analytics.export') && <Button variant="outlined" startIcon={<Download className="size-4" />} onClick={exportTable} disabled={!d}>تصدير CSV</Button>}
        </>}
      />
      <div className="mb-5 overflow-x-auto"><PillTabs value={section} onChange={(v) => set('section', v)} ariaLabel="أقسام التحليلات" items={SECTIONS} /></div>

      {q.error ? <ErrorState onRetry={() => q.refetch()} /> : !d ? (
        <div className="grid gap-4"><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <CardSkeleton key={i} height={96} />)}</div><CardSkeleton height={340} /></div>
      ) : (
        <div className={`grid gap-4 transition-opacity ${q.isFetching ? 'opacity-60' : ''}`} aria-busy={q.isFetching}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {d.summary.map((s) => (
              <div key={s.label} className="kh-card p-5">
                <p className="text-[13px] text-ink-2s">{s.label}</p>
                <p className="tabular mt-1.5 text-2xl font-extrabold text-ink">{s.value}</p>
                {s.hint && <p className="mt-1 text-[11px] text-ink-2">{s.hint}</p>}
              </div>
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
            <Section title={`${label} عبر الزمن`} subtitle={`آخر ${RANGE_LABELS[range]}`}>
              {sparse ? <BarsChart data={d.series} series={countKeys} height={300} ariaLabel={`${label} عبر الزمن`} /> : <TrendChart data={d.series} series={countKeys} height={300} ariaLabel={`${label} عبر الزمن`} />}
            </Section>
            <Section title="التوزيع الحالي" subtitle={`الإجمالي ${fmtNumber(breakdownTotal)}`}>
              {d.breakdown.length ? (
                <BarsChart data={d.breakdown.map((b) => ({ label: b.label, value: b.value }))} series={[{ key: 'value', label: 'العدد' }]} layout="vertical" height={Math.max(200, d.breakdown.length * 38)} ariaLabel="التوزيع الحالي" />
              ) : <p className="py-10 text-center text-sm text-ink-2">لا توجد بيانات</p>}
            </Section>
          </div>

          {moneyKeys.length > 0 && (
            <Section title="الإيراد التوضيحي من الاشتراكات" subtitle="أسعار وهمية للعرض فقط" actions={<><Badge tone="warning">توضيحي</Badge><PendingDecisionBadge dec="DEC-02" /></>}>
              <BarsChart data={d.series} series={moneyKeys} height={240} fmt={fmtMoney} ariaLabel="الإيراد التوضيحي" />
            </Section>
          )}

          <Section title="الجدول التفصيلي" subtitle="نفس البيانات المستخدمة في الرسوم — قابلة للتصدير" bodyClassName="p-0">
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">{`جدول ${label}`}</caption>
                <thead className="sticky top-0 bg-canvas text-ink-2s">
                  <tr>{d.table.columns.map((c) => <th key={c} scope="col" className="px-5 py-3 text-start font-bold">{c}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.table.rows.map((r, i) => (
                    <tr key={i} className="hover:bg-highlight/50">
                      {r.map((v, j) => <td key={j} className={`px-5 py-2.5 ${typeof v === 'number' ? 'tabular' : ''} ${j === 0 ? 'font-bold text-ink' : ''}`}>{typeof v === 'number' ? fmtNumber(v) : v}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
          <Notice tone="neutral" icon={<Info className="size-5" />}>جميع الأرقام مشتقة من بيانات تجريبية مترابطة؛ عند ربط الخادم الحقيقي تُستبدل خدمة التحليلات بالمحوّل <span className="ltr-run">services/api</span> دون تعديل الواجهة.</Notice>
        </div>
      )}
    </Page>
  );
}
