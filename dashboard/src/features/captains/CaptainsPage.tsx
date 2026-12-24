import { useNavigate } from 'react-router';
import { IdCard, CheckCircle2, XCircle } from 'lucide-react';
import { Tooltip } from '@mui/material';
import { services } from '@/services';
import type { CaptainRow } from '@/services/contracts';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { Page, PageHeader } from '@/components/ui/Layout';
import { DataTable, type Column } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, optionsFrom } from '@/components/data/Filters';
import { ServiceBadge, StatusBadge } from '@/components/ui/Badge';
import { Ltr, PersonCell } from '@/components/ui/Text';
import { Stars } from '@/features/shared/columns';
import { fmtDecimal } from '@/utils/format';
import { t } from '@/i18n';

export function EligibilityMark({ c }: { c: Pick<CaptainRow, 'eligible' | 'eligibilityReasons'> }) {
  return c.eligible ? (
    <span className="inline-flex items-center gap-1 text-xs font-bold text-success-text"><CheckCircle2 className="size-4" />مؤهل للنشر</span>
  ) : (
    <Tooltip title={c.eligibilityReasons.join(' · ')}>
      <span className="inline-flex items-center gap-1 text-xs font-bold text-error-text"><XCircle className="size-4" />غير مؤهل</span>
    </Tooltip>
  );
}

const columns: Column<CaptainRow>[] = [
  { key: 'name', header: 'الكابتن', sortKey: 'name', primary: true, render: (r) => <PersonCell name={r.name} sub={<><Ltr>{r.id}</Ltr> · {r.cityName}</>} /> },
  { key: 'services', header: 'الخدمات', render: (r) => <div className="flex flex-wrap gap-1">{r.services.map((s) => <ServiceBadge key={s} service={s} short />)}</div> },
  { key: 'transport', header: 'وسائل السفر', hideBelow: 'xl', render: (r) => <span className="text-xs text-ink-2s">{r.transportMethods.map((m) => t.transport[m]).join('، ')}</span> },
  { key: 'verification', header: 'التحقق', render: (r) => <StatusBadge kind="verificationStatus" value={r.verification.status} /> },
  { key: 'subscription', header: 'الاشتراك', hideBelow: 'lg', render: (r) => <StatusBadge kind="subscriptionStatus" value={r.subscriptionStatus} /> },
  { key: 'eligible', header: 'نشر الرحلات', hideBelow: 'lg', render: (r) => <EligibilityMark c={r} /> },
  { key: 'rating', header: 'التقييم', sortKey: 'rating', hideBelow: 'xl', render: (r) => (r.ratingAvg === null ? <span className="text-xs text-ink-2">—</span> : <span className="flex items-center gap-1.5"><Stars score={Math.round(r.ratingAvg)} /><span className="tabular text-xs text-ink-2s">{fmtDecimal(r.ratingAvg)}</span></span>) },
  { key: 'trips', header: 'الرحلات', sortKey: 'trips', align: 'center', render: (r) => <span className="tabular">{r.tripsCount}</span> },
  { key: 'status', header: 'الحساب', render: (r) => <StatusBadge kind="accountStatus" value={r.status} /> },
];

export default function CaptainsPage() {
  const q = useListQuery(['status', 'verification', 'service', 'transport', 'subscription', 'eligible']);
  const list = usePaged('captains', q.params, services.captains.list);
  const nav = useNavigate();
  return (
    <Page>
      <PageHeader
        title={t.nav.captains}
        icon={<IdCard className="size-5" />}
        description="حساب كابتن واحد يدعم أكثر من خدمة. النشر يتطلب هوية موثّقة واشتراكًا فعّالًا؛ التوصيلات تتطلب مركبة مسجّلة، والمواصلات العامة تكفي للشحن."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.captains }]}
      />
      <div className="kh-card overflow-hidden">
        <FilterBar
          q={q}
          searchPlaceholder="ابحث بالاسم أو المعرّف أو رقم اللوحة…"
          actions={<ExportButton filename="captains" list={services.captains.list} params={q.params} columns={[
            { header: 'المعرّف', value: (r) => r.id }, { header: 'الاسم', value: (r) => r.name }, { header: 'المدينة', value: (r) => r.cityName },
            { header: 'الخدمات', value: (r) => r.services.map((s) => t.services[s]).join(' / ') }, { header: 'وسائل السفر', value: (r) => r.transportMethods.map((m) => t.transport[m]).join(' / ') },
            { header: 'التحقق', value: (r) => t.verificationStatus[r.verification.status] }, { header: 'الاشتراك', value: (r) => t.subscriptionStatus[r.subscriptionStatus] },
            { header: 'مؤهل للنشر', value: (r) => (r.eligible ? 'نعم' : 'لا') }, { header: 'متوسط التقييم', value: (r) => r.ratingAvg ?? '' }, { header: 'الرحلات', value: (r) => r.tripsCount }, { header: 'الحساب', value: (r) => t.accountStatus[r.status] },
          ]} />}
        >
          <FilterSelect label="التحقق" value={q.filters.verification} onChange={(v) => q.setFilter('verification', v)} options={optionsFrom(t.verificationStatus)} minWidth={170} />
          <FilterSelect label="الخدمة" value={q.filters.service} onChange={(v) => q.setFilter('service', v)} options={optionsFrom(t.services)} minWidth={130} />
          <FilterSelect label="وسيلة السفر" value={q.filters.transport} onChange={(v) => q.setFilter('transport', v)} options={optionsFrom(t.transport)} minWidth={130} />
          <FilterSelect label="الاشتراك" value={q.filters.subscription} onChange={(v) => q.setFilter('subscription', v)} options={optionsFrom(t.subscriptionStatus)} minWidth={130} />
          <FilterSelect label="الأهلية" value={q.filters.eligible} onChange={(v) => q.setFilter('eligible', v)} options={[{ value: 'yes', label: 'مؤهل للنشر' }, { value: 'no', label: 'غير مؤهل' }]} minWidth={120} />
          <FilterSelect label="الحساب" value={q.filters.status} onChange={(v) => q.setFilter('status', v)} options={optionsFrom(t.accountStatus)} minWidth={110} />
        </FilterBar>
        <DataTable caption="قائمة الكباتن" columns={columns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} onPageSize={q.setPageSize} sort={q.sort} onSort={q.setSort} onRowClick={(r) => nav(`/captains/${r.id}`)} />
      </div>
    </Page>
  );
}
