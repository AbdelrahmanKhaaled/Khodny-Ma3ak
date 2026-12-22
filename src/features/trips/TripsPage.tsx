import { useNavigate } from 'react-router';
import { Route } from 'lucide-react';
import { services } from '@/services';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { Page, PageHeader } from '@/components/ui/Layout';
import { DataTable } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, PillTabs, optionsFrom } from '@/components/data/Filters';
import { tripColumns, tripCsv } from '@/features/shared/columns';
import { t } from '@/i18n';

export default function TripsPage() {
  const q = useListQuery(['status', 'kind', 'transport', 'disrupted', 'captain']);
  const list = usePaged('trips', q.params, services.trips.list);
  const nav = useNavigate();
  return (
    <Page>
      <PageHeader
        title={t.nav.trips}
        icon={<Route className="size-5" />}
        description="الرحلات كيانات مستقلة ينشرها الكباتن وتُستخدم لتنفيذ الخدمات الثلاث — وليست خدمة رابعة. حالة الرحلة مستقلة عن حالات الحجوزات والشحنات."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.trips }]}
      />
      <div className="mb-4">
        <PillTabs
          ariaLabel="نوع الرحلة"
          value={q.filters.kind ?? 'all'}
          onChange={(v) => q.setFilter('kind', v)}
          items={[
            { value: 'all', label: 'كل الرحلات' },
            { value: 'domestic_private', label: 'داخلية · مركبة خاصة' },
            { value: 'domestic_public', label: 'داخلية · مواصلات عامة' },
            { value: 'international', label: 'دولية' },
          ]}
        />
      </div>
      <div className="kh-card overflow-hidden">
        <FilterBar q={q} searchPlaceholder="رقم الرحلة أو الكابتن أو المدينة…" actions={<ExportButton filename="trips" list={services.trips.list} params={q.params} columns={tripCsv} />}>
          <FilterSelect label="حالة الرحلة" value={q.filters.status} onChange={(v) => q.setFilter('status', v)} options={optionsFrom(t.tripStatus)} minWidth={130} />
          <FilterSelect label="وسيلة السفر" value={q.filters.transport} onChange={(v) => q.setFilter('transport', v)} options={optionsFrom(t.transport)} minWidth={130} />
          <FilterSelect label="التعطّل" value={q.filters.disrupted} onChange={(v) => q.setFilter('disrupted', v)} options={[{ value: 'yes', label: 'رحلات متعطلة فقط' }]} minWidth={140} />
        </FilterBar>
        <DataTable caption="قائمة الرحلات" columns={tripColumns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} onPageSize={q.setPageSize} sort={q.sort} onSort={q.setSort} onRowClick={(r) => nav(`/trips/${r.id}`)} />
      </div>
    </Page>
  );
}
