import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { animate, motion, useReducedMotion } from 'motion/react';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { fmtNumber } from '@/utils/format';
import { Sparkline } from './Charts';

export function AnimatedNumber({ value, format = fmtNumber, className = '' }: { value: number; format?: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const last = useRef(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) { el.textContent = format(value); last.current = value; return; }
    const ctrl = animate(last.current, value, {
      duration: 0.9,
      ease: [0.2, 0, 0, 1],
      onUpdate: (v) => { last.current = v; el.textContent = format(Math.round(v)); },
    });
    return () => ctrl.stop();
  }, [value, reduce, format]);
  return <span ref={ref} className={`tabular ${className}`}>{format(0)}</span>;
}

export function Delta({ value, inverse }: { value: number | null; inverse?: boolean }) {
  if (value === null || !Number.isFinite(value)) return <span className="text-xs text-ink-2">—</span>;
  const up = value > 0;
  const flat = Math.abs(value) < 0.5;
  const good = flat ? null : inverse ? !up : up;
  const Icon = flat ? Minus : up ? TrendingUp : TrendingDown;
  const cls = good === null ? 'text-ink-2 bg-neutral-bg' : good ? 'text-success-text bg-success-bg' : 'text-error-text bg-error-bg';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-bold ${cls}`} title="مقارنة بالفترة السابقة">
      <Icon className="size-3" aria-hidden />
      <bdi dir="ltr" className="tabular">{flat ? '0%' : `${up ? '+' : '−'}${Math.abs(Math.round(value))}%`}</bdi>
    </span>
  );
}

export function StatCard({
  label, value, delta, spark, icon, to, hint, inverse, index = 0, format, tone = 'action',
}: { label: string; value: number; delta?: number | null; spark?: number[]; icon: ReactNode; to?: string; hint?: string; inverse?: boolean; index?: number; format?: (n: number) => string; tone?: 'action' | 'warning' | 'error' | 'success' }) {
  const toneCls = { action: 'bg-highlight text-action', warning: 'bg-warning-bg text-warning-text', error: 'bg-error-bg text-error-text', success: 'bg-success-bg text-success-text' }[tone];
  const sparkColor = { action: 'var(--kh-action)', warning: 'var(--kh-warning)', error: 'var(--kh-error)', success: 'var(--kh-success)' }[tone];
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className={`grid size-10 place-items-center rounded-xl ${toneCls}`}>{icon}</span>
        {delta !== undefined && <Delta value={delta} inverse={inverse} />}
      </div>
      <div className="mt-4 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[13px] text-ink-2s">{label}</p>
          <AnimatedNumber value={value} format={format} className="mt-1 block text-[26px] font-extrabold leading-none text-ink" />
          {hint && <p className="mt-1.5 truncate text-[11px] text-ink-2">{hint}</p>}
        </div>
        {spark && <Sparkline values={spark} color={sparkColor} />}
      </div>
    </>
  );
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.045, duration: 0.32, ease: [0.2, 0, 0, 1] }}
      whileHover={to ? { y: -2 } : undefined}
      className="h-full"
    >
      {to ? (
        <Link to={to} className="kh-card block h-full p-4 transition-colors hover:border-line-strong focus-visible:border-action">{body}</Link>
      ) : (
        <div className="kh-card h-full p-4">{body}</div>
      )}
    </motion.div>
  );
}
