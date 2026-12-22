import { useNavigate } from 'react-router';
import { Package, Globe2 } from 'lucide-react';
import { services } from '@/services';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { useMasterData } from '@/hooks/useMasterData';
import { Page, PageHeader } from '@/components/ui/Layout';
import { DataTable } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, PillTabs, optionsFrom } from '@/components/data/Filters';
import { shipmentColumns, shipmentCsv } from '@/features/shared/columns';
import { t } from '@/i18n';

export function ShipmentsList({ service }: { service: 'local_shipping' | 'international_shipping' }) {
  const intl = service === 'international_shipping';
  const q = useListQuery(['status', 'transport', 'tracking', 'country', 'category']);
  const params = { ...q.params, filters: { ...q.params.filters, service } };
  const list = usePaged(`shipments-${service}`, params, services.shipments.list);
  const md = useMasterData();
  const nav = useNavigate();
  return (
    <Page>
      <PageHeader
        title={intl ? t.nav.internationalShipping : t.nav.localShipping}
        icon={intl ? <Globe2 className="size-5" /> : <Package className="size-5" />}
        description={intl
          ? 'شحنات عبر رحلات دولية مع مسافرين. لا يشمل التخليص الجمركي أو التكامل مع شركات الطيران. التتبع قد يكون غير متاح أثناء الطيران.'
          : 'شحنات داخل مصر عبر رحلات بمركبة خاصة أو مواصلات عامة (قطار، أتوبيس، ميكروباص). التسليم يُؤكَّد بكود سري لا يظهر في لوحة الإدارة.'}
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.shipping }, { label: intl ? t.nav.internationalShipping : t.nav.localShipping }]}
      />
      <div className="mb-4">
        <PillTabs
          ariaLabel="حالة الشحنات"
          value={q.filters.status ?? 'all'}
          onChange={(v) => q.setFilter('status', v)}
          items={[
            { value: 'all', label: 'الكل' },
            { value: 'active', label: 'نشطة' },
            { value: 'in_transit', label: t.shipmentStatus.in_transit },
            { value: 'awaiting_delivery_confirmation', label: t.shipmentStatus.awaiting_delivery_confirmation },
            { value: 'delivered', label: t.shipmentStatus.delivered },
            { value: 'failed', label: 'متعذّرة' },
          ]}
        />
      </div>
      <div className="kh-card overflow-hidden">
        <FilterBar q={q} searchPlaceholder="رقم الشحنة أو الرحلة أو العميل…" actions={<ExportButton filename={intl ? 'international-shipments' : 'local-shipments'} list={services.shipments.list} params={params} columns={shipmentCsv} />}>
          <FilterSelect label="الحالة التفصيلية" value={['all', 'active', 'failed'].includes(q.filters.status ?? 'all') ? undefined : q.filters.status} onChange={(v) => q.setFilter('status', v)} options={optionsFrom(t.shipmentStatus)} minWidth={170} />
          {!intl && <FilterSelect label="وسيلة السفر" value={q.filters.transport} onChange={(v) => q.setFilter('transport', v)} options={[...optionsFrom(t.transport, ['private_vehicle', 'public_transport']), { value: 'public_transport_train', label: 'مواصلات عامة · قطار' }]} minWidth={150} />}
          {intl && <FilterSelect label="الدولة" value={q.filters.country} onChange={(v) => q.setFilter('country', v)} options={(md.data?.countries ?? []).filter((c) => c.id !== 'EG').map((c) => ({ value: c.id, label: c.name }))} minWidth={130} />}
          <FilterSelect label="التتبع" value={q.filters.tracking} onChange={(v) => q.setFilter('tracking', v)} options={[{ value: 'eligible', label: 'قيد التنفيذ (مؤهل للتتبع)' }, ...optionsFrom(t.trackingState)]} minWidth={150} />
          <FilterSelect label="الصنف" value={q.filters.category} onChange={(v) => q.setFilter('category', v)} options={(md.data?.categories ?? []).filter((c) => c.appliesTo.includes(service)).map((c) => ({ value: c.id, label: c.name }))} minWidth={130} />
        </FilterBar>
        <DataTable caption="قائمة الشحنات" columns={shipmentColumns({ intl })} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} onPageSize={q.setPageSize} sort={q.sort} onSort={q.setSort} onRowClick={(r) => nav(`/shipments/${r.id}`)} />
      </div>
    </Page>
  );
}
