import { useNavigate } from 'react-router';
import { Users } from 'lucide-react';
import { services } from '@/services';
import type { CustomerRow } from '@/services/contracts';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { useMasterData } from '@/hooks/useMasterData';
import { Page, PageHeader } from '@/components/ui/Layout';
import { DataTable, type Column } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, optionsFrom } from '@/components/data/Filters';
import { StatusBadge } from '@/components/ui/Badge';
import { Ltr, PersonCell } from '@/components/ui/Text';
import { fmtDate, fmtRelative, maskPhone } from '@/utils/format';
import { t } from '@/i18n';

const columns: Column<CustomerRow>[] = [
  { key: 'name', header: 'العميل', sortKey: 'name', primary: true, render: (r) => <PersonCell name={r.name} sub={<Ltr>{r.id}</Ltr>} /> },
  { key: 'phone', header: 'الهاتف', hideBelow: 'lg', render: (r) => <Ltr className="text-sm text-ink-2s">{maskPhone(r.phone)}</Ltr> },
  { key: 'city', header: 'المدينة', hideBelow: 'xl', render: (r) => r.cityName },
  { key: 'bookings', header: 'الحجوزات', sortKey: 'bookingsCount', align: 'center', render: (r) => <span className="tabular"><b>{r.bookingsCount}</b>{r.activeBookings > 0 && <span className="text-xs text-action"> · {r.activeBookings} نشط</span>}</span> },
  { key: 'package', header: 'الباقة', render: (r) => (r.packageStatus === 'none' ? <span className="text-xs text-ink-2">بدون باقة</span> : <StatusBadge kind="packageStatus" value={r.packageStatus} />) },
  { key: 'joinedAt', header: 'تاريخ الانضمام', sortKey: 'joinedAt', hideBelow: 'xl', render: (r) => <span className="text-sm">{fmtDate(r.joinedAt)}</span> },
  { key: 'lastActiveAt', header: 'آخر نشاط', sortKey: 'lastActiveAt', hideBelow: 'lg', render: (r) => <span className="text-xs text-ink-2s">{fmtRelative(r.lastActiveAt)}</span> },
  { key: 'status', header: 'الحالة', render: (r) => <StatusBadge kind="accountStatus" value={r.status} /> },
];

export default function CustomersPage() {
  const q = useListQuery(['status', 'package', 'city']);
  const list = usePaged('customers', q.params, services.customers.list);
  const md = useMasterData();
  const nav = useNavigate();
  return (
    <Page>
      <PageHeader
        title={t.nav.customers}
        icon={<Users className="size-5" />}
        description="حسابات العملاء، حجوزاتهم وباقاتهم وبلاغاتهم. البيانات الشخصية مُقنّعة في القوائم."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.customers }]}
      />
      <div className="kh-card overflow-hidden">
        <FilterBar
          q={q}
          searchPlaceholder="ابحث بالاسم أو المعرّف أو الهاتف…"
          actions={<ExportButton filename="customers" list={services.customers.list} params={q.params} columns={[
            { header: 'المعرّف', value: (r) => r.id }, { header: 'الاسم', value: (r) => r.name }, { header: 'الهاتف (مقنّع)', value: (r) => maskPhone(r.phone) }, { header: 'المدينة', value: (r) => r.cityName },
            { header: 'الحجوزات', value: (r) => r.bookingsCount }, { header: 'الباقة', value: (r) => (r.packageStatus === 'none' ? 'بدون' : t.packageStatus[r.packageStatus]) }, { header: 'الحالة', value: (r) => t.accountStatus[r.status] }, { header: 'الانضمام', value: (r) => r.joinedAt },
          ]} />}
        >
          <FilterSelect label="الحالة" value={q.filters.status} onChange={(v) => q.setFilter('status', v)} options={optionsFrom(t.accountStatus)} minWidth={120} />
          <FilterSelect label="الباقة" value={q.filters.package} onChange={(v) => q.setFilter('package', v)} options={[{ value: 'has', label: 'لديه باقة' }, { value: 'none', label: 'بدون باقة' }, ...optionsFrom(t.packageStatus)]} />
          <FilterSelect label="المدينة" value={q.filters.city} onChange={(v) => q.setFilter('city', v)} options={(md.data?.cities ?? []).filter((c) => c.countryId === 'EG').map((c) => ({ value: c.id, label: c.name }))} />
        </FilterBar>
        <DataTable
          caption="قائمة العملاء"
          columns={columns}
          rows={list.data?.items}
          rowKey={(r) => r.id}
          total={list.data?.total}
          loading={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          page={q.page}
          pageSize={q.pageSize}
          onPage={q.setPage}
          onPageSize={q.setPageSize}
          sort={q.sort}
          onSort={q.setSort}
          onRowClick={(r) => nav(`/customers/${r.id}`)}
        />
      </div>
    </Page>
  );
}
