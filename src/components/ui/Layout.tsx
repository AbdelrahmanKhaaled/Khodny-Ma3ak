import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { motion } from 'motion/react';
import { ChevronLeft } from 'lucide-react';
import { motionTokens } from '@/theme/tokens';

export interface Crumb { label: string; to?: string }

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="مسار التنقل" className="mb-2 flex flex-wrap items-center gap-1 text-xs text-ink-2">
      {items.map((c, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          {i > 0 && <ChevronLeft className="size-3.5 opacity-60" aria-hidden />}
          {c.to && i < items.length - 1 ? (
            <Link to={c.to} className="hover:text-action hover:underline">{c.label}</Link>
          ) : (
            <span aria-current={i === items.length - 1 ? 'page' : undefined} className={i === items.length - 1 ? 'font-bold text-ink-2s' : ''}>{c.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

export function PageHeader({
  title, description, crumbs, actions, badges, icon,
}: { title: ReactNode; description?: ReactNode; crumbs?: Crumb[]; actions?: ReactNode; badges?: ReactNode; icon?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {crumbs && <Breadcrumbs items={crumbs} />}
        <div className="flex flex-wrap items-center gap-3">
          {icon && <span className="grid size-10 place-items-center rounded-xl bg-highlight text-action">{icon}</span>}
          <h1 className="text-2xl font-extrabold leading-tight text-ink md:text-[26px]">{title}</h1>
          {badges}
        </div>
        {description && <p className="mt-1.5 max-w-3xl text-sm leading-6 text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Section({
  title, subtitle, actions, children, className = '', bodyClassName = 'p-5', id,
}: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string; id?: string }) {
  return (
    <section id={id} className={`kh-card overflow-hidden ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="text-base font-bold text-ink">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-ink-2">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function KeyValue({ items, cols = 2 }: { items: { label: string; value: ReactNode; full?: boolean }[]; cols?: 1 | 2 | 3 }) {
  const grid = cols === 1 ? '' : cols === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3';
  return (
    <dl className={`grid grid-cols-1 gap-x-6 gap-y-4 ${grid}`}>
      {items.map((it, i) => (
        <div key={i} className={`min-w-0 ${it.full ? 'sm:col-span-full' : ''}`}>
          <dt className="mb-1 text-xs text-ink-2">{it.label}</dt>
          <dd className="text-sm font-bold text-ink [overflow-wrap:anywhere]">{it.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Page wrapper with entrance motion (opacity/translate only). */
export function Page({ children }: { children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: motionTokens.duration.base, ease: motionTokens.ease.standard }}
    >
      {children}
    </motion.div>
  );
}

export function Notice({ tone = 'info', icon, title, children }: { tone?: 'info' | 'warning' | 'error' | 'success' | 'neutral'; icon?: ReactNode; title?: ReactNode; children?: ReactNode }) {
  const cls = {
    info: 'bg-highlight border-action/20 text-ink',
    warning: 'bg-warning-bg border-warning/30 text-ink',
    error: 'bg-error-bg border-error/30 text-ink',
    success: 'bg-success-bg border-success/30 text-ink',
    neutral: 'bg-neutral-bg border-line text-ink',
  }[tone];
  const ic = { info: 'text-action', warning: 'text-warning-text', error: 'text-error-text', success: 'text-success-text', neutral: 'text-ink-2s' }[tone];
  return (
    <div className={`flex gap-3 rounded-xl border px-4 py-3 text-sm ${cls}`}>
      {icon && <span className={`mt-0.5 shrink-0 ${ic}`}>{icon}</span>}
      <div className="min-w-0 leading-6">
        {title && <p className="font-bold">{title}</p>}
        {children && <div className="text-ink-2s">{children}</div>}
      </div>
    </div>
  );
}
