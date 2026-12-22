import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@mui/material';
import { Flag, AlertTriangle, ArrowLeft } from 'lucide-react';
import { services } from '@/services';
import { useCan } from '@/store/authStore';
import { KeyValue, Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { Badge, ServiceBadge, StatusBadge, TransportBadge } from '@/components/ui/Badge';
import { Ltr, Money, PersonCell } from '@/components/ui/Text';
import { PillTabs } from '@/components/data/Filters';
import { DataTable } from '@/components/data/DataTable';
import { CapacityPanel, Timeline } from '@/components/domain/Blocks';
import { EmptyState } from '@/components/feedback/States';
import { DetailGate } from '@/features/shared/DetailStates';
import { reportColumns, requestColumns, rideColumns, shipmentColumns } from '@/features/shared/columns';
import { tripServices } from '@/services/domain/rules';
import { fmtDateTime, fmtWeight } from '@/utils/format';
import { t } from '@/i18n';

type Tab = 'requests' | 'shipments' | 'rides' | 'reports';

export default function TripDetailPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const can = useCan();
  const [tab, setTab] = useState<Tab>('requests');
  const q = useQuery({ queryKey: ['trip', id], queryFn: () => services.trips.get(id) });
  const crumbs = [{ label: t.nav.overview, to: '/' }, { label: t.nav.trips, to: '/trips' }, { label: id }];
  if (!q.data) return <Page><PageHeader title={<Ltr>{id}</Ltr>} crumbs={crumbs} /><DetailGate isLoading={q.isLoading} error={q.error} onRetry={() => q.refetch()} backTo="/trips" backLabel="العودة للرحلات" /></Page>;
  const { trip: tr, captain, capacity } = q.data;
  const d = q.data;
  const svcs = tripServices(tr);
  const cat = (ids: string[]) => ids.map((i) => d.categories.find((c) => c.id === i)?.name ?? i).join('، ') || '—';

  return (
    <Page>
      <PageHeader
        crumbs={crumbs}
        title={<span className="flex flex-wrap items-center gap-2">رحلة <Ltr>{tr.id}</Ltr></span>}
        badges={<><StatusBadge kind="tripStatus" value={tr.status} /><Badge tone="neutral">{t.tripType[tr.type]}</Badge>{tr.disrupted && <Badge tone="error" icon={<AlertTriangle className="size-3" />}>متعطلة</Badge>}</>}
        description={<>{tr.origin.label} ← {tr.destination.label} · انطلاق {fmtDateTime(tr.departAt)}{tr.arriveAt ? ` · وصول متوقع ${fmtDateTime(tr.arriveAt)}` : ''}</>}
        actions={can('reports.manage') && <Button variant="outlined" startIcon={<Flag className="size-4" />} onClick={() => nav(`/reports?action=new&link=trip:${tr.id}`)}>تسجيل بلاغ مرتبط</Button>}
      />
      {tr.disrupted && <div className="mb-5"><Notice tone="error" icon={<AlertTriangle className="size-5" />} title="تم الإبلاغ عن تعطّل هذه الرحلة">حالة الرحلة لا تغيّر تلقائيًا حالات الشحنات أو الحجوزات المرتبطة — تُتابَع كلٌّ على حدة عبر البلاغات.</Notice></div>}

      <div className="grid gap-5 xl:grid-cols-3">
        <Section title="الكابتن ووسيلة السفر">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <PersonCell name={captain.name} sub={<Ltr>{captain.id}</Ltr>} to={`/captains/${captain.id}`} />
              <StatusBadge kind="verificationStatus" value={captain.verification.status} />
            </div>
            <TransportBadge transport={tr.transport} kind={tr.publicTransportKind} />
            {tr.transport === 'private_vehicle' && captain.vehicle && <p className="text-xs text-ink-2s">{captain.vehicle.model} · {captain.vehicle.color} · {captain.vehicle.plate}</p>}
            <div className="flex flex-wrap gap-1.5">{svcs.map((s) => <ServiceBadge key={s} service={s} />)}</div>
            {tr.notes && <p className="rounded-lg bg-neutral-bg px-3 py-2 text-xs text-ink-2s">{tr.notes}</p>}
          </div>
        </Section>
        <Section title="إعدادات الرحلة">
          <KeyValue items={[
            ...(tr.shipping ? [
              { label: 'أقصى وزن', value: fmtWeight(tr.shipping.maxWeightKg) },
              { label: 'أقصى عدد قطع', value: `${tr.shipping.maxPieces} قطعة` },
              { label: 'السعر المبدئي للشحن', value: <Money value={tr.shipping.initialPrice} /> },
              { label: 'أبعاد القطعة', value: tr.shipping.maxPieceDimensionsCm ? <Ltr>{tr.shipping.maxPieceDimensionsCm}</Ltr> : '—' },
              { label: 'أصناف مقبولة', value: cat(tr.shipping.acceptedCategoryIds), full: true },
              { label: 'أصناف مرفوضة', value: cat(tr.shipping.rejectedCategoryIds), full: true },
            ] : []),
            ...(tr.passengers ? [
              { label: 'مقاعد الركاب', value: `${tr.passengers.seats} مقاعد` },
              { label: 'السعر المبدئي للمقعد', value: <Money value={tr.passengers.initialPricePerSeat} /> },
            ] : []),
          ]} />
          {!tr.passengers && <p className="mt-4 text-xs text-ink-2">{tr.transport === 'public_transport' ? 'رحلات المواصلات العامة للشحن فقط — لا مقاعد للركاب.' : tr.type === 'international' ? 'الرحلات الدولية للشحن الدولي فقط.' : 'لم يُتح الكابتن مقاعد ركاب في هذه الرحلة.'}</p>}
        </Section>
        <Section title="ملخص السعة">
          <CapacityPanel capacity={capacity} hasSeats={!!tr.passengers} hasShipping={!!tr.shipping} />
        </Section>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="kh-card min-w-0 overflow-hidden">
          <div className="border-b border-line p-3">
            <PillTabs value={tab} onChange={setTab} ariaLabel="سجلات الرحلة" items={[
              { value: 'requests', label: 'الطلبات', count: d.requests.length },
              { value: 'shipments', label: 'الشحنات', count: d.shipments.length },
              { value: 'rides', label: 'حجوزات التوصيل', count: d.rides.length },
              { value: 'reports', label: 'البلاغات', count: d.reports.length },
            ]} />
          </div>
          {tab === 'requests' && <DataTable caption="طلبات الرحلة" columns={requestColumns.filter((c) => c.key !== 'trip')} rows={d.requests} rowKey={(r) => r.id} onRowClick={(r) => nav(`/negotiations/${r.id}`)} empty={<EmptyState compact title="لا توجد طلبات على الرحلة" hint="" />} />}
          {tab === 'shipments' && <DataTable caption="شحنات الرحلة" columns={shipmentColumns().filter((c) => c.key !== 'trip' && c.key !== 'captain')} rows={d.shipments} rowKey={(r) => r.id} onRowClick={(r) => nav(`/shipments/${r.id}`)} empty={<EmptyState compact title="لا توجد شحنات" hint="" />} />}
          {tab === 'rides' && <DataTable caption="توصيلات الرحلة" columns={rideColumns.filter((c) => c.key !== 'captain')} rows={d.rides} rowKey={(r) => r.id} onRowClick={(r) => nav(`/rides/${r.id}`)} empty={<EmptyState compact title="لا توجد حجوزات توصيل" hint="" />} />}
          {tab === 'reports' && <DataTable caption="بلاغات الرحلة" columns={reportColumns} rows={d.reports} rowKey={(r) => r.id} onRowClick={(r) => nav(`/reports/${r.id}`)} empty={<EmptyState compact title="لا توجد بلاغات" hint="" />} />}
        </div>
        <Section title="الجدول الزمني للرحلة" subtitle="مستقل عن حالات الشحنات والحجوزات">
          <Timeline events={[...tr.timeline].reverse()} labelOf={(s) => (t.tripStatus as Record<string, string>)[s] ?? s} />
          <Link to={`/trips?captain=${captain.id}`} className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-action hover:underline">رحلات أخرى لنفس الكابتن <ArrowLeft className="size-3.5" /></Link>
        </Section>
      </div>
    </Page>
  );
}
