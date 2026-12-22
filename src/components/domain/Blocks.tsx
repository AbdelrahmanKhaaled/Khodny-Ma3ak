import type { ReactNode } from 'react';
import { CheckCircle2, Circle, XCircle, AlertTriangle, Info } from 'lucide-react';
import type { PriceOffer, TimelineEvent } from '@/types/domain';
import type { CapacitySummary } from '@/services/contracts';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Money } from '@/components/ui/Text';
import { fmtDateTime, fmtNumber } from '@/utils/format';
import { t } from '@/i18n';

const toneIcon = {
  success: <CheckCircle2 className="size-4 text-success" />,
  error: <XCircle className="size-4 text-error" />,
  warning: <AlertTriangle className="size-4 text-warning" />,
  info: <Info className="size-4 text-action" />,
  default: <Circle className="size-3.5 text-ink-2" />,
};

/** Vertical timeline; `labelOf` maps raw status keys to Arabic labels. */
export function Timeline({ events, labelOf = (s) => s, emptyText = 'لا توجد أحداث بعد' }: { events: TimelineEvent[]; labelOf?: (s: string) => string; emptyText?: string }) {
  if (!events.length) return <p className="text-sm text-ink-2">{emptyText}</p>;
  return (
    <ol className="relative flex flex-col gap-4">
      {events.map((e, i) => (
        <li key={e.id} className="relative flex gap-3">
          {i < events.length - 1 && <span className="absolute start-[9px] top-6 h-[calc(100%-4px)] w-px bg-line" aria-hidden />}
          <span className="relative z-[1] mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-card">{toneIcon[e.tone ?? 'default']}</span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="text-sm font-bold text-ink">{labelOf(e.label)}</p>
              <time className="text-xs text-ink-2" dateTime={e.at}>{fmtDateTime(e.at)}</time>
            </div>
            <p className="text-xs text-ink-2">{e.actor}</p>
            {e.note && <p className="mt-1 rounded-lg bg-neutral-bg px-2.5 py-1.5 text-xs text-ink-2s">{e.note}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Meter({ label, total, confirmed, requested = 0, unit }: { label: string; total: number; confirmed: number; requested?: number; unit: string }) {
  const remaining = Math.max(0, total - confirmed);
  const cPct = total ? Math.min(100, (confirmed / total) * 100) : 0;
  const rPct = total ? Math.min(100 - cPct, (requested / total) * 100) : 0;
  const over = requested > remaining;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="font-bold text-ink">{label}</span>
        <span className="text-xs text-ink-2">السعة <span className="tabular font-bold text-ink">{fmtNumber(total)}</span> {unit}</span>
      </div>
      <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-neutral-bg" aria-hidden>
        <div className="h-full rounded-s-full bg-success" style={{ width: `${cPct}%` }} />
        <div className={`h-full ${over ? 'bg-warning' : 'bg-sky'}`} style={{ width: `${rPct}%` }} />
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
        <div><dt className="text-ink-2">مؤكد</dt><dd className="tabular font-bold text-ink">{fmtNumber(confirmed)}</dd></div>
        <div><dt className="text-ink-2">مطلوب</dt><dd className={`tabular font-bold ${over ? 'text-warning-text' : 'text-ink'}`}>{fmtNumber(requested)}</dd></div>
        <div><dt className="text-ink-2">متبقي</dt><dd className="tabular font-bold text-ink">{fmtNumber(remaining)}</dd></div>
      </dl>
    </div>
  );
}

/** Figma "capacity summary": السعة / مؤكد / مطلوب / متبقي. Requests in negotiation do not reserve capacity (DEC-07 pending). */
export function CapacityPanel({ capacity, hasSeats, hasShipping }: { capacity: CapacitySummary; hasSeats: boolean; hasShipping: boolean }) {
  return (
    <div className="flex flex-col gap-5">
      {hasSeats && <Meter label="المقاعد" unit={t.common.seats} {...capacity.seats} />}
      {hasShipping && <Meter label="الوزن" unit={t.common.kg} {...capacity.weight} />}
      {hasShipping && <Meter label="القطع" unit={t.common.pieces} total={capacity.pieces.total} confirmed={capacity.pieces.confirmed} />}
      <p className="text-[11px] leading-5 text-ink-2">الطلبات قيد التفاوض لا تحجز سعة — حجز السعة قبل التأكيد قرار معلّق (DEC-07).</p>
    </div>
  );
}

/** Offer history: each offer with author, kind, amount and status; agreed price highlighted. */
export function OfferHistory({ offers, agreed }: { offers: PriceOffer[]; agreed?: number }) {
  return (
    <ol className="flex flex-col gap-2.5">
      {offers.map((o, i) => (
        <li key={o.id} className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${o.status === 'accepted' ? 'border-success/40 bg-success-bg' : 'border-line bg-card'}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className="tabular grid size-6 shrink-0 place-items-center rounded-full bg-neutral-bg text-[11px] font-bold text-ink-2s">{i + 1}</span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-ink">{t.offerKind[o.kind]}</p>
              <p className="text-xs text-ink-2">{o.by === 'captain' ? 'الكابتن' : 'العميل'} · {fmtDateTime(o.at)}</p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <Money value={o.amount} />
            <StatusBadge kind="offerStatus" value={o.status} />
          </div>
        </li>
      ))}
      {agreed !== undefined && (
        <li className="flex items-center justify-between rounded-xl bg-highlight px-3.5 py-2.5 text-sm">
          <span className="font-bold text-ink">السعر المتفق عليه</span>
          <Money value={agreed} className="text-action" />
        </li>
      )}
    </ol>
  );
}

/** Request lifecycle stepper — price agreement and final confirmation are separate steps (BR-012). */
const STEPS = ['new', 'negotiating', 'price_agreed', 'awaiting_final_confirmation', 'confirmed'] as const;
export function RequestStepper({ stage }: { stage: keyof typeof t.requestStage }) {
  const idx = STEPS.indexOf(stage as (typeof STEPS)[number]);
  const failed = idx === -1;
  return (
    <div>
      <ol className="flex items-center gap-1.5" aria-label="مراحل الطلب">
        {STEPS.map((s, i) => {
          const done = !failed && i <= idx;
          return (
            <li key={s} className="flex flex-1 flex-col gap-1.5" aria-current={i === idx ? 'step' : undefined}>
              <span className={`h-1.5 rounded-full ${done ? (i === 4 ? 'bg-success' : 'bg-action') : 'bg-neutral-bg'}`} />
              <span className={`text-[11px] leading-4 ${done ? 'font-bold text-ink' : 'text-ink-2'}`}>{t.requestStage[s]}</span>
            </li>
          );
        })}
      </ol>
      {failed && <div className="mt-3"><StatusBadge kind="requestStage" value={stage} /></div>}
    </div>
  );
}

export function MiniStat({ label, value, tone }: { label: string; value: ReactNode; tone?: 'success' | 'warning' | 'error' }) {
  const cls = tone === 'success' ? 'text-success-text' : tone === 'warning' ? 'text-warning-text' : tone === 'error' ? 'text-error-text' : 'text-ink';
  return (
    <div className="rounded-xl border border-line bg-card px-3.5 py-3">
      <p className="text-xs text-ink-2">{label}</p>
      <p className={`tabular mt-1 text-lg font-extrabold ${cls}`}>{value}</p>
    </div>
  );
}

export { Badge };
