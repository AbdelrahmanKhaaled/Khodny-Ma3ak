import type { ReactNode } from 'react';
import { Button, Skeleton } from '@mui/material';
import { AlertOctagon, SearchX, RefreshCw, Lock } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { t } from '@/i18n';

export function EmptyState({
  icon: Icon = SearchX,
  title = t.common.noResults,
  hint = t.common.noResultsHint,
  action,
  compact,
}: { icon?: LucideIcon; title?: string; hint?: string; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={`flex flex-col items-center justify-center text-center ${compact ? 'gap-2 py-8' : 'gap-3 py-14'}`}>
      <span className="grid size-12 place-items-center rounded-2xl bg-highlight text-action">
        <Icon className="size-6" aria-hidden />
      </span>
      <p className="font-bold text-ink">{title}</p>
      {hint && <p className="max-w-sm text-sm text-ink-2">{hint}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ onRetry, message }: { onRetry?: () => void; message?: string }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-3 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-error-bg text-error">
        <AlertOctagon className="size-6" aria-hidden />
      </span>
      <p className="font-bold text-ink">{t.common.errorTitle}</p>
      <p className="max-w-sm text-sm text-ink-2">{message ?? t.common.errorHint}</p>
      {onRetry && (
        <Button variant="outlined" size="small" startIcon={<RefreshCw className="size-4" />} onClick={onRetry}>
          {t.common.retry}
        </Button>
      )}
    </div>
  );
}

export function AccessDenied({ title = 'ليس لديك صلاحية الوصول', hint = 'هذه الصفحة غير متاحة للدور الحالي. تواصل مع المدير العام لتعديل الصلاحيات.' }: { title?: string; hint?: string }) {
  return (
    <div className="kh-card mx-auto my-10 max-w-lg">
      <EmptyState icon={Lock} title={title} hint={hint} />
    </div>
  );
}

export function TableSkeleton({ rows = 8, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-line" aria-hidden>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 px-4 py-3.5">
          {Array.from({ length: cols }).map((__, c) => (
            <Skeleton key={c} variant="rounded" height={14} sx={{ flex: c === 0 ? 1.4 : 1 }} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function CardSkeleton({ height = 120 }: { height?: number }) {
  return <Skeleton variant="rounded" height={height} sx={{ borderRadius: 4 }} />;
}
