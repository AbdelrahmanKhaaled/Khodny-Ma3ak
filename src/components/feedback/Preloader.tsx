import { Logo } from '@/components/ui/Logo';
import { t } from '@/i18n';

/** Branded full-screen preloader: logo plate + route-dash progress (transform/opacity only). */
export function Preloader({ label = t.common.loading }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="fixed inset-0 z-[1500] grid place-items-center bg-canvas">
      <div className="flex flex-col items-center gap-6">
        <div className="relative">
          <span className="absolute inset-0 rounded-2xl bg-sky/30 motion-safe:animate-[kh-pulse-ring_1.8s_ease-out_infinite]" aria-hidden />
          <Logo plate className="h-12" plateClassName="relative border border-line px-5 py-3 shadow-[0_10px_30px_-18px_rgba(9,31,51,.4)]" />
        </div>
        <svg width="160" height="10" viewBox="0 0 160 10" aria-hidden className="overflow-visible">
          <path d="M2 5 H158" stroke="var(--kh-border)" strokeWidth="4" strokeLinecap="round" />
          <path d="M2 5 H158" stroke="var(--kh-action)" strokeWidth="4" strokeLinecap="round" strokeDasharray="22 18" className="motion-safe:animate-[kh-dash_1.6s_linear_infinite]" />
        </svg>
        <p className="text-sm text-ink-2">{label}</p>
      </div>
    </div>
  );
}

export function InlineLoader({ label = t.common.loading }: { label?: string }) {
  return (
    <div role="status" className="flex min-h-[40vh] flex-col items-center justify-center gap-4 text-sm text-ink-2">
      <svg width="120" height="8" viewBox="0 0 120 8" aria-hidden>
        <path d="M2 4 H118" stroke="var(--kh-border)" strokeWidth="4" strokeLinecap="round" />
        <path d="M2 4 H118" stroke="var(--kh-action)" strokeWidth="4" strokeLinecap="round" strokeDasharray="18 14" className="motion-safe:animate-[kh-dash_1.4s_linear_infinite]" />
      </svg>
      {label}
    </div>
  );
}
