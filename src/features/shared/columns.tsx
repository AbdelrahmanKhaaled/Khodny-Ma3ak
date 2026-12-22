/** Column sets reused by list pages and detail tabs (one definition per entity). */
import type { Column } from '@/components/data/DataTable';
import type { CsvColumn } from '@/utils/csv';
import type { PackageRow, RatingRow, ReportRow, RequestRow, RideRow, ShipmentRow, TripRow } from '@/services/contracts';
import { ServiceBadge, StatusBadge, TransportBadge } from '@/components/ui/Badge';
import { IdText, Money, PersonCell } from '@/components/ui/Text';
import { fmtDate, fmtDateTime, fmtNumber, fmtRelative, fmtWeight } from '@/utils/format';
import { Star } from 'lucide-react';
import { t } from '@/i18n';

export const tripColumns: Column<TripRow>[] = [
  { key: 'id', header: 'الرحلة', sortKey: 'id', primary: true, render: (r) => <div><IdText id={r.id} /><p className="text-xs text-ink-2">{r.origin.label} ← {r.destination.label}</p></div> },
  { key: 'captain', header: 'الكابتن', render: (r) => <PersonCell name={r.captainName} to={`/captains/${r.captainId}`} /> },
  { key: 'transport', header: 'وسيلة السفر', hideBelow: 'xl', render: (r) => <TransportBadge transport={r.transport} kind={r.publicTransportKind} /> },
  { key: 'departAt', header: 'موعد الانطلاق', sortKey: 'departAt', render: (r) => <span className="whitespace-nowrap text-sm">{fmtDateTime(r.departAt)}</span> },
  { key: 'capacity', header: 'المتاح', hideBelow: 'lg', render: (r) => <span className="text-xs text-ink-2s">{r.seatsLeft !== null && <>{fmtNumber(r.seatsLeft)} مقعد · </>}{r.weightLeft !== null ? fmtWeight(r.weightLeft) : '—'}</span> },
  { key: 'requests', header: 'الطلبات', sortKey: 'requests', align: 'center', render: (r) => <span className="tabular text-sm"><b>{r.confirmedCount}</b> <span className="text-ink-2">/ {r.requestsCount}</span></span> },
  { key: 'status', header: 'حالة الرحلة', render: (r) => <div className="flex flex-wrap gap-1"><StatusBadge kind="tripStatus" value={r.status} />{r.disrupted && <span className="text-[11px] font-bold text-error-text">متعطلة</span>}</div> },
];
export const tripCsv: CsvColumn<TripRow>[] = [
  { header: 'الرحلة', value: (r) => r.id }, { header: 'النوع', value: (r) => t.tripType[r.type] }, { header: 'الكابتن', value: (r) => r.captainName },
  { header: 'من', value: (r) => r.origin.label }, { header: 'إلى', value: (r) => r.destination.label }, { header: 'وسيلة السفر', value: (r) => t.transport[r.transport] },
  { header: 'الانطلاق', value: (r) => r.departAt }, { header: 'الحالة', value: (r) => t.tripStatus[r.status] }, { header: 'الطلبات', value: (r) => r.requestsCount }, { header: 'المؤكدة', value: (r) => r.confirmedCount },
];

export const shipmentColumns = (opts: { intl?: boolean } = {}): Column<ShipmentRow>[] => [
  { key: 'id', header: 'الشحنة', sortKey: 'id', primary: true, render: (r) => <div><IdText id={r.id} /><p className="text-xs text-ink-2">{r.route}</p></div> },
  { key: 'customer', header: 'العميل', render: (r) => <PersonCell name={r.customerName} to={`/customers/${r.customerId}`} /> },
  { key: 'captain', header: 'الكابتن', hideBelow: 'xl', render: (r) => <span className="text-sm">{r.captainName}</span> },
  { key: 'trip', header: 'الرحلة', hideBelow: 'lg', render: (r) => <div><IdText id={r.tripId} to={`/trips/${r.tripId}`} /><div className="mt-0.5"><TransportBadge transport={r.transport} kind={r.publicTransportKind} /></div></div> },
  { key: 'details', header: opts.intl ? 'الصنف · الوزن' : 'الوزن', sortKey: 'weightKg', hideBelow: 'xl', render: (r) => <span className="text-xs text-ink-2s">{opts.intl ? `${r.categoryName} · ` : ''}{fmtWeight(r.weightKg)} · {r.pieces} قطعة</span> },
  { key: 'price', header: 'السعر المتفق', sortKey: 'agreedPrice', align: 'end', render: (r) => <Money value={r.agreedPrice} /> },
  { key: 'status', header: 'حالة الشحنة', render: (r) => <StatusBadge kind="shipmentStatus" value={r.status} /> },
];
export const shipmentCsv: CsvColumn<ShipmentRow>[] = [
  { header: 'الشحنة', value: (r) => r.id }, { header: 'الخدمة', value: (r) => t.services[r.service] }, { header: 'العميل', value: (r) => r.customerName }, { header: 'الكابتن', value: (r) => r.captainName },
  { header: 'الرحلة', value: (r) => r.tripId }, { header: 'المسار', value: (r) => r.route }, { header: 'الصنف', value: (r) => r.categoryName }, { header: 'الوزن (كجم)', value: (r) => r.weightKg },
  { header: 'القطع', value: (r) => r.pieces }, { header: 'السعر المتفق (ج.م)', value: (r) => r.agreedPrice }, { header: 'الحالة', value: (r) => t.shipmentStatus[r.status] }, { header: 'حالة التتبع', value: (r) => t.trackingState[r.tracking.state] }, { header: 'تاريخ الإنشاء', value: (r) => r.createdAt },
];

export const rideColumns: Column<RideRow>[] = [
  { key: 'id', header: 'الحجز', primary: true, render: (r) => <div><IdText id={r.id} /><p className="text-xs text-ink-2">{r.route}</p></div> },
  { key: 'customer', header: 'العميل', render: (r) => <PersonCell name={r.customerName} to={`/customers/${r.customerId}`} /> },
  { key: 'captain', header: 'الكابتن · المركبة', hideBelow: 'lg', render: (r) => <div><p className="text-sm">{r.captainName}</p><p className="text-xs text-ink-2">{r.vehicleLabel}</p></div> },
  { key: 'departAt', header: 'موعد الرحلة', sortKey: 'departAt', render: (r) => <span className="whitespace-nowrap text-sm">{fmtDateTime(r.departAt)}</span> },
  { key: 'passengers', header: 'الركاب', align: 'center', render: (r) => <span className="tabular font-bold">{r.passengers}</span> },
  { key: 'price', header: 'السعر المتفق', sortKey: 'agreedPrice', align: 'end', render: (r) => <Money value={r.agreedPrice} /> },
  { key: 'status', header: 'الحالة', render: (r) => <StatusBadge kind="rideStatus" value={r.status} /> },
];
export const rideCsv: CsvColumn<RideRow>[] = [
  { header: 'الحجز', value: (r) => r.id }, { header: 'الرحلة', value: (r) => r.tripId }, { header: 'العميل', value: (r) => r.customerName }, { header: 'الكابتن', value: (r) => r.captainName },
  { header: 'المسار', value: (r) => r.route }, { header: 'الانطلاق', value: (r) => r.departAt }, { header: 'الركاب', value: (r) => r.passengers }, { header: 'السعر (ج.م)', value: (r) => r.agreedPrice }, { header: 'الحالة', value: (r) => t.rideStatus[r.status] },
];

export const requestColumns: Column<RequestRow>[] = [
  { key: 'id', header: 'الطلب', primary: true, render: (r) => <div><IdText id={r.id} /><p className="text-xs text-ink-2">{fmtRelative(r.updatedAt)}</p></div> },
  { key: 'service', header: 'الخدمة', render: (r) => <ServiceBadge service={r.service} short /> },
  { key: 'parties', header: 'العميل ← الكابتن', hideBelow: 'lg', render: (r) => <div className="text-sm"><p>{r.customerName}</p><p className="text-xs text-ink-2">{r.captainName}</p></div> },
  { key: 'trip', header: 'الرحلة', hideBelow: 'xl', render: (r) => <div><IdText id={r.tripId} /><p className="text-xs text-ink-2">{r.route}</p></div> },
  { key: 'offers', header: 'العروض', align: 'center', hideBelow: 'xl', render: (r) => <span className="tabular">{r.offersCount}</span> },
  { key: 'amount', header: 'السعر', sortKey: 'currentAmount', align: 'end', render: (r) => <div className="text-end"><Money value={r.agreedPrice ?? r.currentAmount} />{r.initialAmount !== (r.agreedPrice ?? r.currentAmount) && <p className="tabular text-[11px] text-ink-2 line-through">{fmtNumber(r.initialAmount)}</p>}</div> },
  { key: 'stage', header: 'المرحلة', render: (r) => <div className="flex flex-col items-start gap-1"><StatusBadge kind="requestStage" value={r.stage} />{r.awaiting && <span className="text-[11px] text-ink-2">بانتظار {r.awaiting === 'captain' ? 'الكابتن' : 'العميل'}</span>}</div> },
];
export const requestCsv: CsvColumn<RequestRow>[] = [
  { header: 'الطلب', value: (r) => r.id }, { header: 'الخدمة', value: (r) => t.services[r.service] }, { header: 'العميل', value: (r) => r.customerName }, { header: 'الكابتن', value: (r) => r.captainName },
  { header: 'الرحلة', value: (r) => r.tripId }, { header: 'السعر المبدئي', value: (r) => r.initialAmount }, { header: 'السعر الحالي', value: (r) => r.currentAmount }, { header: 'السعر المتفق', value: (r) => r.agreedPrice ?? '' },
  { header: 'عدد العروض', value: (r) => r.offersCount }, { header: 'المرحلة', value: (r) => t.requestStage[r.stage] }, { header: 'آخر تحديث', value: (r) => r.updatedAt },
];

export const packageColumns: Column<PackageRow>[] = [
  { key: 'customer', header: 'العميل', primary: true, render: (r) => <PersonCell name={r.customerName} sub={<IdText id={r.id} />} to={`/customers/${r.customerId}`} /> },
  { key: 'template', header: 'الباقة', render: (r) => <span className="font-bold">{r.templateName}</span> },
  { key: 'usage', header: 'الاستخدام', sortKey: 'used', render: (r) => <UsageBar used={r.used} limit={r.usageLimit} /> },
  { key: 'activatedAt', header: 'التفعيل', sortKey: 'activatedAt', hideBelow: 'xl', render: (r) => <div className="text-sm"><p>{fmtDate(r.activatedAt)}</p><p className="text-xs text-ink-2">بواسطة {r.activatedByName}</p></div> },
  { key: 'expiresAt', header: 'الانتهاء', sortKey: 'expiresAt', render: (r) => <span className="whitespace-nowrap text-sm">{fmtDate(r.expiresAt)}</span> },
  { key: 'status', header: 'الحالة', render: (r) => <StatusBadge kind="packageStatus" value={r.status} /> },
];

export function UsageBar({ used, limit }: { used: number; limit: number | null }) {
  if (limit === null) return <span className="text-xs text-ink-2s"><b className="tabular text-ink">{used}</b> استخدام · {t.common.unlimited}</span>;
  const pct = Math.min(100, (used / Math.max(1, limit)) * 100);
  return (
    <div className="w-28">
      <div className="mb-1 flex justify-between text-[11px]"><span className="tabular font-bold text-ink">{used}/{limit}</span><span className="text-ink-2">متبقي {Math.max(0, limit - used)}</span></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-neutral-bg"><div className={`h-full rounded-full ${pct >= 100 ? 'bg-ink-2' : pct >= 80 ? 'bg-warning' : 'bg-action'}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

export const reportColumns: Column<ReportRow>[] = [
  { key: 'id', header: 'البلاغ', primary: true, render: (r) => <div className="max-w-[320px]"><IdText id={r.id} /><p className="line-clamp-1 text-sm text-ink">{r.title}</p></div> },
  { key: 'category', header: 'التصنيف', hideBelow: 'lg', render: (r) => <span className="text-sm text-ink-2s">{t.reportCategory[r.category]}</span> },
  { key: 'reporter', header: 'المُبلِّغ', hideBelow: 'xl', render: (r) => <span className="text-sm">{r.reporterName}</span> },
  { key: 'priority', header: 'الأولوية', sortKey: 'priority', render: (r) => <StatusBadge kind="priority" value={r.priority} /> },
  { key: 'assignee', header: 'المسؤول', hideBelow: 'lg', render: (r) => <span className="text-sm">{r.assigneeName ?? <span className="text-ink-2">غير مُسند</span>}</span> },
  { key: 'createdAt', header: 'التاريخ', sortKey: 'createdAt', render: (r) => <span className="whitespace-nowrap text-xs text-ink-2s">{fmtRelative(r.createdAt)}</span> },
  { key: 'status', header: 'الحالة', render: (r) => <StatusBadge kind="reportStatus" value={r.status} /> },
];

export const ratingColumns: Column<RatingRow>[] = [
  { key: 'score', header: 'التقييم', sortKey: 'score', primary: true, render: (r) => <Stars score={r.score} /> },
  { key: 'booking', header: 'الحجز', render: (r) => <div><IdText id={r.bookingId} to={r.bookingId.startsWith('RD') ? `/rides/${r.bookingId}` : `/shipments/${r.bookingId}`} /><div className="mt-0.5"><ServiceBadge service={r.service} short /></div></div> },
  { key: 'parties', header: 'العميل → الكابتن', render: (r) => <div className="text-sm"><p>{r.customerName}</p><p className="text-xs text-ink-2">← {r.captainName}</p></div> },
  { key: 'comment', header: 'التعليق', render: (r) => <p className={`line-clamp-2 max-w-[340px] text-sm ${r.flag?.status === 'hidden' ? 'text-ink-2 line-through' : 'text-ink'}`}>{r.comment ?? <span className="text-ink-2">بدون تعليق</span>}</p> },
  { key: 'createdAt', header: 'التاريخ', sortKey: 'createdAt', hideBelow: 'xl', render: (r) => <span className="text-xs text-ink-2s">{fmtDate(r.createdAt)}</span> },
];

export function Stars({ score }: { score: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${score} من 5`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`size-3.5 ${i <= score ? 'fill-warning text-warning' : 'text-line-strong'}`} aria-hidden />)}
    </span>
  );
}
