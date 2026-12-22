import { useNavigate } from 'react-router';
import { Car } from 'lucide-react';
import { services } from '@/services';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { Page, PageHeader } from '@/components/ui/Layout';
import { DataTable } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, PillTabs } from '@/components/data/Filters';
import { rideColumns, rideCsv } from '@/features/shared/columns';
import { t } from '@/i18n';

export default function RidesPage() {
  const q = useListQuery(['status', 'passengers']);
  const list = usePaged('rides', q.params, services.rides.list);
  const nav = useNavigate();
  return (
    <Page>
      <PageHeader
        title={t.nav.rides}
        icon={<Car className="size-5" />}
        description="حجوزات مقاعد على رحلات داخلية بمركبة خاصة مسجّلة. التوصيلات بلا بيانات مستلم وبلا كود تسليم، ولا يوجد تتبع للركاب."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.rides }]}
      />
      <div className="mb-4">
        <PillTabs ariaLabel="حالة التوصيلات" value={q.filters.status ?? 'all'} onChange={(v) => q.setFilter('status', v)} items={[
          { value: 'all', label: 'الكل' },
          { value: 'active', label: 'نشطة' },
          { value: 'ongoing', label: t.rideStatus.ongoing },
          { value: 'completed', label: t.rideStatus.completed },
          { value: 'cancelled', label: t.rideStatus.cancelled },
          { value: 'failed', label: t.rideStatus.failed },
        ]} />
      </div>
      <div className="kh-card overflow-hidden">
        <FilterBar q={q} searchPlaceholder="رقم الحجز أو الرحلة أو العميل أو المركبة…" actions={<ExportButton filename="rides" list={services.rides.list} params={q.params} columns={rideCsv} />}>
          <FilterSelect label="عدد الركاب" value={q.filters.passengers} onChange={(v) => q.setFilter('passengers', v)} options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: `${n} ${n === 1 ? 'راكب' : 'ركاب'}` }))} minWidth={130} />
        </FilterBar>
        <DataTable caption="حجوزات التوصيل" columns={rideColumns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} onPageSize={q.setPageSize} sort={q.sort} onSort={q.setSort} onRowClick={(r) => nav(`/rides/${r.id}`)} />
      </div>
    </Page>
  );
}
