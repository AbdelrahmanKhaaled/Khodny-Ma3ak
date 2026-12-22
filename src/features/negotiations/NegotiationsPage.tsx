import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@mui/material';
import { Handshake, ExternalLink, Info } from 'lucide-react';
import { services } from '@/services';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { KeyValue, Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { DetailDrawer } from '@/components/ui/Overlays';
import { DataTable } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, PillTabs, optionsFrom } from '@/components/data/Filters';
import { PendingDecisionBadge, ServiceBadge, StatusBadge } from '@/components/ui/Badge';
import { IdText, Ltr, PersonCell } from '@/components/ui/Text';
import { CapacityPanel, OfferHistory, RequestStepper } from '@/components/domain/Blocks';
import { ErrorState, CardSkeleton } from '@/components/feedback/States';
import { requestColumns, requestCsv } from '@/features/shared/columns';
import { fmtDateTime, fmtWeight } from '@/utils/format';
import { t } from '@/i18n';

function RequestDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['request', id], queryFn: () => services.negotiations.get(id) });
  const r = q.data?.request;
  const isShipment = r && r.service !== 'passenger_rides';
  const hasBooking = r?.stage === 'confirmed';
  return (
    <DetailDrawer
      open
      onClose={onClose}
      width={620}
      title={<span className="flex items-center gap-2">الطلب <Ltr>{id}</Ltr></span>}
      subtitle={r && <span className="flex flex-wrap items-center gap-2"><ServiceBadge service={r.service} /><StatusBadge kind="requestStage" value={r.stage} /></span>}
      footer={hasBooking && r && <Button variant="contained" endIcon={<ExternalLink className="size-4" />} onClick={() => nav(isShipment ? `/shipments/${r.id}` : `/rides/${r.id}`)}>{isShipment ? 'فتح الشحنة' : 'فتح حجز التوصيل'}</Button>}
    >
      {q.isError ? <ErrorState onRetry={() => q.refetch()} /> : !q.data || !r ? <div className="flex flex-col gap-3"><CardSkeleton height={80} /><CardSkeleton height={200} /></div> : (
        <div className="flex flex-col gap-6">
          <RequestStepper stage={r.stage} />
          <Notice tone="info" icon={<Info className="size-5" />}>
            الاتفاق على السعر لا يعني تأكيد الحجز — التأكيد النهائي خطوة منفصلة. {r.awaiting && <b>بانتظار {r.awaiting === 'captain' ? 'الكابتن' : 'العميل'}.</b>}
          </Notice>
          <div className="grid gap-4 sm:grid-cols-2">
            <PersonCell name={r.customerName} sub="العميل" to={`/customers/${r.customerId}`} />
            <PersonCell name={r.captainName} sub="الكابتن" to={`/captains/${r.captainId}`} />
          </div>
          <KeyValue items={[
            { label: 'الرحلة', value: <IdText id={r.tripId} to={`/trips/${r.tripId}`} /> },
            { label: 'المسار', value: r.route },
            { label: 'الانطلاق', value: fmtDateTime(r.departAt) },
            { label: 'أُنشئ', value: fmtDateTime(r.createdAt) },
            ...(r.shipment ? [{ label: 'الشحنة', value: `${fmtWeight(r.shipment.weightKg)} · ${r.shipment.pieces} قطعة` }, { label: 'الوصف', value: r.shipment.description }] : []),
            ...(r.seatsRequested ? [{ label: 'المقاعد المطلوبة', value: `${r.seatsRequested}` }] : []),
            ...(r.closedReason ? [{ label: 'سبب الإغلاق', value: r.closedReason, full: true }] : []),
          ]} />
          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-ink">العروض</h3>
              <div className="flex gap-1.5"><PendingDecisionBadge dec="DEC-05" title="صلاحية العرض (انتهاء المدة) قرار معلّق" /><PendingDecisionBadge dec="DEC-15" title="حد العروض المضادة قرار معلّق" /></div>
            </div>
            <OfferHistory offers={r.offers} agreed={r.agreedPrice} />
          </section>
          <section>
            <h3 className="mb-3 font-bold text-ink">سعة الرحلة</h3>
            <CapacityPanel capacity={q.data.capacity} hasSeats={!!q.data.trip.passengers} hasShipping={!!q.data.trip.shipping} />
          </section>
          <p className="text-[11px] leading-5 text-ink-2">عرض للمتابعة فقط: لا تتدخل الإدارة في التفاوض أو التسعير، ولا يوجد دفع داخل التطبيق. جهة التأكيد النهائي ومهلته قرار معلّق (DEC-04).</p>
        </div>
      )}
    </DetailDrawer>
  );
}

export default function NegotiationsPage() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const q = useListQuery(['stage', 'service', 'awaiting', 'countered']);
  const list = usePaged('negotiations', q.params, services.negotiations.list);
  const counts = useQuery({ queryKey: ['stage-counts'], queryFn: () => services.negotiations.stageCounts() });
  const c = counts.data;
  const open = c ? c.new + c.negotiating + c.price_agreed + c.awaiting_final_confirmation : undefined;
  return (
    <Page>
      <PageHeader
        title={t.nav.negotiations}
        icon={<Handshake className="size-5" />}
        description="عرض مبدئي من الكابتن ← عرض مضاد من العميل ← عرض جديد ← اتفاق على السعر ← تأكيد نهائي. الطلبات قيد التفاوض لا تحجز سعة."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.negotiations }]}
        badges={<PendingDecisionBadge dec="DEC-03" title="وحدة التسعير (لكل شحنة/كجم/راكب) قرار معلّق" />}
      />
      {c && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {(['new', 'negotiating', 'price_agreed', 'awaiting_final_confirmation', 'confirmed'] as const).map((s) => (
            <button key={s} type="button" onClick={() => q.setFilter('stage', s)} className={`kh-card p-4 text-start transition-colors hover:border-line-strong ${q.filters.stage === s ? 'border-action ring-1 ring-action' : ''}`}>
              <StatusBadge kind="requestStage" value={s} />
              <p className="tabular mt-3 text-2xl font-extrabold text-ink">{c[s]}</p>
            </button>
          ))}
        </div>
      )}
      <div className="mb-4">
        <PillTabs ariaLabel="مرحلة الطلب" value={['open', 'closed'].includes(q.filters.stage ?? '') ? q.filters.stage! : q.filters.stage ? '' : 'all'} onChange={(v) => q.setFilter('stage', v)} items={[
          { value: 'all', label: 'كل الطلبات' },
          { value: 'open', label: 'مفتوحة', count: open },
          { value: 'closed', label: 'مغلقة دون حجز', count: c ? c.rejected + c.cancelled_by_customer + c.confirmation_failed + c.insufficient_capacity : undefined },
        ]} />
      </div>
      <Section bodyClassName="p-0">
        <FilterBar q={q} searchPlaceholder="رقم الطلب أو الرحلة أو العميل…" actions={<ExportButton filename="requests" list={services.negotiations.list} params={q.params} columns={requestCsv} />}>
          <FilterSelect label="المرحلة" value={['open', 'closed'].includes(q.filters.stage ?? '') ? undefined : q.filters.stage} onChange={(v) => q.setFilter('stage', v)} options={optionsFrom(t.requestStage)} minWidth={170} />
          <FilterSelect label="الخدمة" value={q.filters.service} onChange={(v) => q.setFilter('service', v)} options={optionsFrom(t.services)} minWidth={120} />
          <FilterSelect label="بانتظار" value={q.filters.awaiting} onChange={(v) => q.setFilter('awaiting', v)} options={[{ value: 'captain', label: 'الكابتن' }, { value: 'customer', label: 'العميل' }]} minWidth={110} />
          <FilterSelect label="العروض المضادة" value={q.filters.countered} onChange={(v) => q.setFilter('countered', v)} options={[{ value: 'yes', label: 'شهدت تفاوضًا' }, { value: 'no', label: 'العرض المبدئي فقط' }]} minWidth={150} />
        </FilterBar>
        <DataTable caption="الطلبات والتفاوض" columns={requestColumns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} onPageSize={q.setPageSize} sort={q.sort} onSort={q.setSort} onRowClick={(r) => nav(`/negotiations/${r.id}?${sp.toString()}`)} />
      </Section>
      {id && <RequestDrawer id={id} onClose={() => nav(`/negotiations?${sp.toString()}`)} />}
    </Page>
  );
}
