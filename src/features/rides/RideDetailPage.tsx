import { Link, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@mui/material';
import { Flag, MessagesSquare, Info, Ban } from 'lucide-react';
import { services } from '@/services';
import { useCan } from '@/store/authStore';
import { KeyValue, Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { ServiceBadge, StatusBadge } from '@/components/ui/Badge';
import { IdText, Ltr, Money, PersonCell } from '@/components/ui/Text';
import { OfferHistory, Timeline } from '@/components/domain/Blocks';
import { DataTable } from '@/components/data/DataTable';
import { DetailGate } from '@/features/shared/DetailStates';
import { reportColumns, Stars } from '@/features/shared/columns';
import { RIDE_MAIN_PATH } from '@/services/domain/rules';
import { fmtDateTime } from '@/utils/format';
import { t } from '@/i18n';

export default function RideDetailPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const can = useCan();
  const q = useQuery({ queryKey: ['ride', id], queryFn: () => services.rides.get(id) });
  const crumbs = [{ label: t.nav.overview, to: '/' }, { label: t.nav.rides, to: '/rides' }, { label: id }];
  if (!q.data) return <Page><PageHeader title={<Ltr>{id}</Ltr>} crumbs={crumbs} /><DetailGate isLoading={q.isLoading} error={q.error} onRetry={() => q.refetch()} backTo="/rides" backLabel="العودة للتوصيلات" /></Page>;
  const { ride: r, trip, request, reports, rating, conversationId } = q.data;
  const idx = RIDE_MAIN_PATH.indexOf(r.status);

  return (
    <Page>
      <PageHeader
        crumbs={crumbs}
        title={<span className="flex items-center gap-2">توصيلة <Ltr>{r.id}</Ltr></span>}
        badges={<><StatusBadge kind="rideStatus" value={r.status} /><ServiceBadge service="passenger_rides" /></>}
        description={<>{r.route} · رحلة <IdText id={trip.id} to={`/trips/${trip.id}`} /> ({t.tripStatus[trip.status]}) · {fmtDateTime(r.departAt)}</>}
        actions={
          <>
            {conversationId && can('support.view') && <Button variant="outlined" startIcon={<MessagesSquare className="size-4" />} component={Link} to={`/support?conversation=${conversationId}`}>المحادثة</Button>}
            {can('reports.manage') && <Button variant="outlined" startIcon={<Flag className="size-4" />} onClick={() => nav(`/reports?action=new&link=ride:${r.id}`)}>تسجيل بلاغ</Button>}
          </>
        }
      />
      <Section className="mb-5" title="مسار الحالة">
        <ol className="grid grid-cols-4 gap-2">
          {RIDE_MAIN_PATH.map((s, i) => (
            <li key={s} className="flex flex-col gap-1.5" aria-current={i === idx ? 'step' : undefined}>
              <span className={`h-1.5 rounded-full ${idx >= 0 && i <= idx ? (s === 'completed' ? 'bg-success' : 'bg-action') : 'bg-neutral-bg'}`} />
              <span className={`text-xs ${i === idx ? 'font-bold text-ink' : 'text-ink-2'}`}>{t.rideStatus[s]}</span>
            </li>
          ))}
        </ol>
        {r.cancellation && (
          <div className="mt-4"><Notice tone="error" icon={<Ban className="size-5" />} title={`ألغيت بواسطة ${r.cancellation.by === 'customer' ? 'العميل' : r.cancellation.by === 'captain' ? 'الكابتن' : 'النظام'} · ${fmtDateTime(r.cancellation.at)}`}>{r.cancellation.reason} — سياسة الإلغاء والتعويض قرار معلّق (DEC-09).</Notice></div>
        )}
      </Section>
      <div className="grid gap-5 xl:grid-cols-3">
        <div className="flex flex-col gap-5 xl:col-span-2">
          <Section title="تفاصيل الحجز">
            <KeyValue cols={3} items={[
              { label: 'عدد الركاب', value: `${r.passengers}` },
              { label: 'السعر المتفق عليه', value: <Money value={r.agreedPrice} className="text-action" /> },
              { label: 'منطقة الالتقاء', value: r.pickupArea },
              { label: 'المركبة', value: r.vehicleLabel },
              { label: 'الدفع', value: 'يُسوّى خارج التطبيق' },
              { label: 'بدأت / اكتملت', value: `${fmtDateTime(r.startedAt)} / ${fmtDateTime(r.completedAt)}` },
            ]} />
            <div className="mt-4"><Notice tone="neutral" icon={<Info className="size-5" />}>التوصيلات لا تتضمن بيانات مستلم ولا كود تسليم، ولا يُتتبَّع موقع الراكب أو الكابتن.</Notice></div>
          </Section>
          <Section title="الجدول الزمني"><Timeline events={[...r.timeline].reverse()} labelOf={(x) => (t.rideStatus as Record<string, string>)[x] ?? x} /></Section>
          {reports.length > 0 && <Section title="بلاغات مرتبطة" bodyClassName="p-0"><DataTable caption="بلاغات التوصيلة" columns={reportColumns} rows={reports} rowKey={(x) => x.id} onRowClick={(x) => nav(`/reports/${x.id}`)} /></Section>}
        </div>
        <div className="flex flex-col gap-5">
          <Section title="الأطراف">
            <div className="flex flex-col gap-4">
              <div><p className="mb-1.5 text-xs text-ink-2">العميل</p><PersonCell name={r.customerName} sub={<Ltr>{r.customerId}</Ltr>} to={`/customers/${r.customerId}`} /></div>
              <div><p className="mb-1.5 text-xs text-ink-2">الكابتن</p><PersonCell name={r.captainName} sub={<Ltr>{r.captainId}</Ltr>} to={`/captains/${r.captainId}`} /></div>
            </div>
          </Section>
          {request && <Section title="سجل التفاوض" subtitle={<>الطلب <IdText id={request.id} to={`/negotiations/${request.id}`} /></>}><OfferHistory offers={request.offers} agreed={request.agreedPrice} /></Section>}
          {rating && <Section title="تقييم العميل"><Stars score={rating.score} />{rating.comment && <p className="mt-2 text-sm text-ink-2s">«{rating.comment}»</p>}</Section>}
        </div>
      </div>
    </Page>
  );
}
