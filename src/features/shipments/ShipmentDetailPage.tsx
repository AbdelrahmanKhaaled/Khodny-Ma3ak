import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@mui/material';
import { Eye, Flag, KeyRound, ShieldOff, MessagesSquare, CheckCircle2, XCircle } from 'lucide-react';
import { services } from '@/services';
import { useAction } from '@/hooks/useAction';
import { useCan } from '@/store/authStore';
import { KeyValue, Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { Badge, ServiceBadge, StatusBadge, TransportBadge } from '@/components/ui/Badge';
import { IdText, Ltr, Money, PersonCell } from '@/components/ui/Text';
import { OfferHistory, Timeline } from '@/components/domain/Blocks';
import { DataTable } from '@/components/data/DataTable';
import { DetailGate } from '@/features/shared/DetailStates';
import { TrackingPanel } from '@/features/shared/TrackingPanel';
import { reportColumns, Stars } from '@/features/shared/columns';
import { SHIPMENT_MAIN_PATH, SHIPMENT_TERMINAL_FAIL } from '@/services/domain/rules';
import { fmtDateTime, fmtWeight, maskAddress, maskName, maskPhone } from '@/utils/format';
import type { ShipmentStatus } from '@/types/domain';
import { t } from '@/i18n';

function StatusPath({ status }: { status: ShipmentStatus }) {
  const failed = SHIPMENT_TERMINAL_FAIL.includes(status);
  const idx = SHIPMENT_MAIN_PATH.indexOf(status);
  return (
    <div>
      <ol className="grid grid-cols-3 gap-x-2 gap-y-3 sm:grid-cols-5 xl:grid-cols-9" aria-label="مسار حالة الشحنة">
        {SHIPMENT_MAIN_PATH.map((s, i) => {
          const done = !failed && i <= idx;
          return (
            <li key={s} aria-current={i === idx ? 'step' : undefined} className="flex flex-col gap-1.5">
              <span className={`h-1.5 rounded-full ${done ? (s === 'delivered' ? 'bg-success' : 'bg-action') : 'bg-neutral-bg'}`} />
              <span className={`text-[11px] leading-4 ${i === idx ? 'font-bold text-ink' : done ? 'text-ink-2s' : 'text-ink-2'}`}>{t.shipmentStatus[s]}</span>
            </li>
          );
        })}
      </ol>
      {failed && <div className="mt-3"><StatusBadge kind="shipmentStatus" value={status} /></div>}
    </div>
  );
}

export default function ShipmentDetailPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const can = useCan();
  const [revealed, setRevealed] = useState(false);
  const q = useQuery({ queryKey: ['shipment', id], queryFn: () => services.shipments.get(id) });
  const reveal = useAction(() => services.shipments.logReceiverAccess(id), { success: 'تم عرض بيانات المستلم وتسجيل الاطلاع في سجل التدقيق', onSuccess: () => setRevealed(true) });
  if (!q.data) return <Page><PageHeader title={<Ltr>{id}</Ltr>} crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.shipping }, { label: id }]} /><DetailGate isLoading={q.isLoading} error={q.error} onRetry={() => q.refetch()} backTo="/shipments/local" backLabel="العودة للشحنات" /></Page>;

  const { shipment: s, trip, request, issue, rating, reports, conversationId } = q.data;
  const intl = s.service === 'international_shipping';
  const listTo = intl ? '/shipments/international' : '/shipments/local';
  const receiverAllowed = can('shipments.receiver');

  return (
    <Page>
      <PageHeader
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: intl ? t.nav.internationalShipping : t.nav.localShipping, to: listTo }, { label: s.id }]}
        title={<span className="flex items-center gap-2">شحنة <Ltr>{s.id}</Ltr></span>}
        badges={<><StatusBadge kind="shipmentStatus" value={s.status} /><ServiceBadge service={s.service} /></>}
        description={<>{s.route} · رحلة <IdText id={trip.id} to={`/trips/${trip.id}`} /> ({t.tripStatus[trip.status]}) · أُنشئت {fmtDateTime(s.createdAt)}</>}
        actions={
          <>
            {conversationId && can('support.view') && <Button variant="outlined" startIcon={<MessagesSquare className="size-4" />} component={Link} to={`/support?conversation=${conversationId}`}>المحادثة</Button>}
            {can('reports.manage') && <Button variant="outlined" startIcon={<Flag className="size-4" />} onClick={() => nav(`/reports?action=new&link=shipment:${s.id}`)}>تسجيل بلاغ</Button>}
          </>
        }
      />

      <Section className="mb-5" title="مسار الحالة" subtitle="حالة الشحنة مستقلة عن حالة الرحلة">
        <StatusPath status={s.status} />
        {s.failureReason && <p className="mt-3 text-sm text-error-text">{s.failureReason}</p>}
      </Section>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="flex flex-col gap-5 xl:col-span-2">
          <Section title="تتبع الشحنة" subtitle="خريطة توضيحية · بيانات تجريبية">
            {can('tracking.view') ? <TrackingPanel s={s} /> : <Notice tone="neutral" icon={<ShieldOff className="size-5" />}>{t.common.restrictedHint}</Notice>}
          </Section>
          <Section title="الجدول الزمني">
            <Timeline events={[...s.timeline].reverse()} labelOf={(x) => (t.shipmentStatus as Record<string, string>)[x] ?? x} />
          </Section>
          {reports.length > 0 && (
            <Section title="بلاغات مرتبطة" bodyClassName="p-0">
              <DataTable caption="بلاغات الشحنة" columns={reportColumns} rows={reports} rowKey={(r) => r.id} onRowClick={(r) => nav(`/reports/${r.id}`)} />
            </Section>
          )}
        </div>
        <div className="flex flex-col gap-5">
          <Section title="الأطراف">
            <div className="flex flex-col gap-4">
              <div><p className="mb-1.5 text-xs text-ink-2">العميل (المرسل)</p><PersonCell name={s.customerName} sub={<Ltr>{s.customerId}</Ltr>} to={`/customers/${s.customerId}`} /></div>
              <div><p className="mb-1.5 text-xs text-ink-2">الكابتن</p><PersonCell name={s.captainName} sub={<TransportBadge transport={s.transport} kind={s.publicTransportKind} />} to={`/captains/${s.captainId}`} /></div>
              <div className="rounded-xl border border-line p-3">
                <div className="mb-2 flex items-center justify-between"><p className="text-xs font-bold text-ink-2s">المستلم</p>{!revealed && <Badge tone="neutral">مُقنّع</Badge>}</div>
                <KeyValue cols={1} items={[
                  { label: 'الاسم', value: revealed ? s.receiver.name : maskName(s.receiver.name) },
                  { label: 'الهاتف', value: <Ltr>{revealed ? s.receiver.phone : maskPhone(s.receiver.phone)}</Ltr> },
                  { label: 'العنوان', value: revealed ? s.receiver.address : maskAddress(s.receiver.address) },
                  ...(revealed && s.receiver.notes ? [{ label: 'ملاحظات', value: s.receiver.notes }] : []),
                ]} />
                {!revealed && receiverAllowed && (
                  <Button size="small" variant="text" startIcon={<Eye className="size-4" />} sx={{ mt: 1 }} disabled={reveal.isPending} onClick={() => reveal.mutate(undefined)}>إظهار (يُسجَّل في التدقيق)</Button>
                )}
                {!receiverAllowed && <p className="mt-2 text-[11px] text-ink-2">{t.common.restrictedHint}</p>}
              </div>
            </div>
          </Section>
          <Section title="تفاصيل الشحنة">
            <KeyValue items={[
              { label: 'الصنف', value: s.categoryName },
              { label: 'الوزن', value: fmtWeight(s.weightKg) },
              { label: 'عدد القطع', value: `${s.pieces} قطعة` },
              { label: 'نقطة الاستلام', value: s.pickupArea },
              { label: 'الوصف', value: s.description, full: true },
              { label: 'السعر المتفق عليه', value: <Money value={s.agreedPrice} className="text-action" /> },
              { label: 'الدفع', value: 'يُسوّى خارج التطبيق' },
            ]} />
            {intl && <p className="mt-3 text-[11px] text-ink-2">لا يشمل التطبيق التخليص الجمركي ولا التكامل مع شركات الطيران.</p>}
          </Section>
          <Section title="تأكيد التسليم" subtitle="نتائج المحاولات فقط — الكود السري لا يُخزَّن ولا يُعرض">
            {s.deliveryAttempts.length === 0 ? <p className="text-sm text-ink-2">لا توجد محاولات بعد.</p> : (
              <ul className="flex flex-col gap-2">
                {s.deliveryAttempts.map((a, i) => (
                  <li key={a.id} className="flex items-center justify-between rounded-lg bg-neutral-bg px-3 py-2 text-sm">
                    <span className="flex items-center gap-2">{a.result === 'success' ? <CheckCircle2 className="size-4 text-success" /> : <XCircle className="size-4 text-error" />}محاولة {i + 1} · {fmtDateTime(a.at)}</span>
                    <StatusBadge kind="attemptResult" value={a.result} />
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-dashed border-line-strong px-3 py-2 text-xs text-ink-2s">
              <KeyRound className="size-4" aria-hidden />الكود: <bdi dir="ltr" className="tracking-[.3em]">••••</bdi> — غير متاح للإدارة
            </div>
            {issue && <Link to={`/delivery-issues?issue=${issue.id}`} className="mt-3 flex items-center justify-between rounded-lg bg-warning-bg px-3 py-2 text-sm font-bold text-warning-text">مشكلة تأكيد تسليم <IdText id={issue.id} /></Link>}
          </Section>
          {request && (
            <Section title="سجل التفاوض" subtitle={<>الطلب <IdText id={request.id} to={`/negotiations/${request.id}`} /></>}>
              <OfferHistory offers={request.offers} agreed={request.agreedPrice} />
            </Section>
          )}
          {rating && (
            <Section title="تقييم العميل">
              <Stars score={rating.score} />
              {rating.comment && <p className="mt-2 text-sm text-ink-2s">«{rating.comment}»</p>}
            </Section>
          )}
        </div>
      </div>
    </Page>
  );
}
