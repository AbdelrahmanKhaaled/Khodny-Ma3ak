import { Info, PlaneTakeoff, Lock } from 'lucide-react';
import type { ShipmentRow } from '@/services/contracts';
import { useMasterData } from '@/hooks/useMasterData';
import { SchematicMap } from '@/components/domain/SchematicMap';
import { StatusBadge } from '@/components/ui/Badge';
import { KeyValue, Notice } from '@/components/ui/Layout';
import { isTrackingEligible } from '@/services/domain/rules';
import { fmtDateTime, fmtRelative } from '@/utils/format';
import { t } from '@/i18n';

const stateCopy: Record<ShipmentRow['tracking']['state'], string> = {
  not_started: 'يبدأ التتبع بعد استلام الكابتن للشحنة فقط.',
  updating: 'يصل آخر موقع مُبلّغ عنه من جهاز الكابتن على فترات. لا يُعرض كبث مباشر.',
  last_known: 'آخر موقع متاح فقط — لم تصل تحديثات حديثة.',
  paused: 'أوقف الكابتن مشاركة الموقع مؤقتًا، أو انقطع الاتصال.',
  unavailable: 'الموقع غير متاح حاليًا (مثل: أثناء الطيران أو رفض إذن الموقع).',
  ended: 'انتهى التتبع بعد التسليم أو إغلاق الشحنة — لا تُحفظ مواقع جديدة.',
};

/** Shipment-specific, permission-controlled tracking view (FR-TRACK-001..008). No live movement is simulated. */
export function TrackingPanel({ s, height = 340 }: { s: ShipmentRow; height?: number }) {
  const md = useMasterData();
  const tr = s.tracking;
  const cityPts = (md.data?.cities ?? []).filter((c) => s.route.includes(c.name)).map((c) => ({ name: c.name, geo: c.geo }));
  const last = tr.reportedPoints[tr.reportedPoints.length - 1];
  return (
    <div className="flex flex-col gap-4">
      <SchematicMap shipments={[s]} selectedId={s.id} cities={cityPts} height={height} />
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge kind="trackingState" value={tr.state} />
        <StatusBadge kind="sharingState" value={tr.sharing} />
        {!isTrackingEligible(s) && tr.state !== 'ended' && <span className="text-xs text-ink-2">الشحنة ليست قيد التنفيذ</span>}
      </div>
      <Notice tone={tr.state === 'updating' ? 'info' : tr.state === 'ended' ? 'neutral' : 'warning'} icon={s.transport === 'flight' && tr.state === 'unavailable' ? <PlaneTakeoff className="size-5" /> : <Info className="size-5" />}>
        {stateCopy[tr.state]}
      </Notice>
      <KeyValue items={[
        { label: 'آخر تحديث مُبلّغ', value: tr.lastReportedAt ? `${fmtDateTime(tr.lastReportedAt)} (${fmtRelative(tr.lastReportedAt)})` : '—' },
        { label: 'دقة آخر نقطة', value: last ? `± ${last.accuracyM} م` : '—' },
        { label: 'عدد النقاط المُبلّغ عنها', value: tr.reportedPoints.length },
        { label: 'انتهى التتبع', value: tr.endedAt ? fmtDateTime(tr.endedAt) : '—' },
      ]} />
      <p className="flex items-start gap-2 text-[11px] leading-5 text-ink-2">
        <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        التتبع مجاني وخاص بالشحنة، يظهر للعميل صاحب الشحنة وللإدارة بالصلاحية فقط، ويتوقف بعد التسليم. لا يوجد تتبع مستمر للكباتن ولا تتبع للركاب. مدة الاحتفاظ وحد «آخر موقع» قرار معلّق (DEC-10). {t.app.demoData}.
      </p>
    </div>
  );
}
