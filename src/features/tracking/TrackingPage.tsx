import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@mui/material';
import { MapPinned, ExternalLink, ShieldCheck } from 'lucide-react';
import { services } from '@/services';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { FilterBar, FilterSelect, optionsFrom } from '@/components/data/Filters';
import { DataTable, type Column } from '@/components/data/DataTable';
import { SchematicMap } from '@/components/domain/SchematicMap';
import { PendingDecisionBadge, ServiceBadge, StatusBadge } from '@/components/ui/Badge';
import { IdText } from '@/components/ui/Text';
import { EmptyState } from '@/components/feedback/States';
import { TrackingPanel } from '@/features/shared/TrackingPanel';
import type { ShipmentRow } from '@/services/contracts';
import { fmtRelative } from '@/utils/format';
import { t } from '@/i18n';

const columns: Column<ShipmentRow>[] = [
  { key: 'id', header: 'الشحنة', sortKey: 'id', primary: true, render: (r) => <div><IdText id={r.id} /><p className="text-xs text-ink-2">{r.route}</p></div> },
  { key: 'service', header: 'الخدمة', hideBelow: 'xl', render: (r) => <ServiceBadge service={r.service} short /> },
  { key: 'state', header: 'حالة التتبع', render: (r) => <StatusBadge kind="trackingState" value={r.tracking.state} /> },
  { key: 'last', header: 'آخر تحديث', sortKey: 'lastReportedAt', render: (r) => <span className="text-xs text-ink-2s">{r.tracking.lastReportedAt ? fmtRelative(r.tracking.lastReportedAt) : '—'}</span> },
];

export default function TrackingPage() {
  const [sp, setSp] = useSearchParams();
  const q = useListQuery(['tracking', 'service'], { pageSize: 10 });
  const list = usePaged('tracking', q.params, services.tracking.list);
  const all = usePaged('tracking-all', { filters: q.params.filters, search: q.params.search, pageSize: 100000 }, services.tracking.list);
  const selectedId = sp.get('shipment') ?? undefined;
  const selected = all.data?.items.find((s) => s.id === selectedId);
  const select = (id: string) => { const n = new URLSearchParams(sp); n.set('shipment', id); setSp(n, { replace: true }); };
  const counts = (all.data?.items ?? []).reduce<Record<string, number>>((a, s) => ({ ...a, [s.tracking.state]: (a[s.tracking.state] ?? 0) + 1 }), {});

  useEffect(() => {
    if (!selectedId && list.data?.items[0]) select(list.data.items[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data, selectedId]);

  return (
    <Page>
      <PageHeader
        title={t.nav.tracking}
        icon={<MapPinned className="size-5" />}
        description="متابعة الشحنات قيد التنفيذ عبر المواقع التي يُبلّغ عنها جهاز الكابتن. خريطة توضيحية ببيانات تجريبية — لا GPS حقيقي ولا حركة مباشرة."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.tracking }]}
        badges={<PendingDecisionBadge dec="DEC-10" />}
      />
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {(Object.keys(t.trackingState) as (keyof typeof t.trackingState)[]).map((k) => (
          <button key={k} type="button" onClick={() => q.setFilter('tracking', q.filters.tracking === k ? undefined : k)} className={`kh-card p-3.5 text-start transition-colors hover:border-line-strong ${q.filters.tracking === k ? 'border-action ring-1 ring-action' : ''}`}>
            <StatusBadge kind="trackingState" value={k} />
            <p className="tabular mt-2.5 text-xl font-extrabold text-ink">{counts[k] ?? 0}</p>
          </button>
        ))}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[1.35fr_1fr]">
        <div className="flex flex-col gap-5">
          <Section title="خريطة الشحنات" subtitle="المسار المخطط متقطع · المواقع المُبلّغ عنها خط متصل" bodyClassName="p-4">
            {all.data?.items.length ? (
              <SchematicMap shipments={all.data.items} selectedId={selectedId} onSelect={select} height={460} />
            ) : <EmptyState icon={MapPinned} title="لا توجد شحنات ضمن نطاق التتبع" hint="" />}
          </Section>
          <div className="kh-card overflow-hidden">
            <FilterBar q={q} searchPlaceholder="رقم الشحنة أو الرحلة…">
              <FilterSelect label="الخدمة" value={q.filters.service} onChange={(v) => q.setFilter('service', v)} options={optionsFrom(t.services, ['local_shipping', 'international_shipping'])} minWidth={130} />
              <FilterSelect label="حالة التتبع" value={q.filters.tracking} onChange={(v) => q.setFilter('tracking', v)} options={optionsFrom(t.trackingState)} minWidth={150} />
            </FilterBar>
            <DataTable caption="شحنات ضمن نطاق التتبع" columns={columns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} sort={q.sort} onSort={q.setSort} onRowClick={(r) => select(r.id)} rowTone={(r) => (r.id === selectedId ? 'bg-highlight' : undefined)} dense />
          </div>
        </div>
        <div className="flex flex-col gap-5 xl:sticky xl:top-[88px]">
          {selected ? (
            <Section
              title={<span className="flex items-center gap-2">الشحنة <IdText id={selected.id} /></span>}
              subtitle={selected.route}
              actions={<Button size="small" variant="text" endIcon={<ExternalLink className="size-3.5" />} component={Link} to={`/shipments/${selected.id}`}>التفاصيل</Button>}
            >
              <div className="mb-4 flex flex-wrap items-center gap-2"><ServiceBadge service={selected.service} /><StatusBadge kind="shipmentStatus" value={selected.status} /></div>
              <TrackingPanel s={selected} height={260} />
            </Section>
          ) : <div className="kh-card"><EmptyState compact icon={MapPinned} title="اختر شحنة" hint="" /></div>}
          <Notice tone="neutral" icon={<ShieldCheck className="size-5" />} title="حدود التتبع">
            خاص بالشحنات فقط، يبدأ بعد الاستلام وينتهي بعد التسليم. لا تتبع مستمر للكباتن خارج تنفيذ الشحنة، ولا تتبع للركاب في التوصيلات.
          </Notice>
        </div>
      </div>
    </Page>
  );
}
