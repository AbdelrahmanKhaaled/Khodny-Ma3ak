import type { ReactNode } from 'react';
import { MenuItem, Pagination, Select, useMediaQuery, useTheme } from '@mui/material';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft } from 'lucide-react';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/feedback/States';
import { fmtNumber } from '@/utils/format';
import { t } from '@/i18n';

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  /** Server-side sort key; omit for unsortable columns. */
  sortKey?: string;
  align?: 'start' | 'end' | 'center';
  width?: number | string;
  /** Hide on narrower desktop widths to keep the table readable. */
  hideBelow?: 'lg' | 'xl';
  /** Shown as the title line in mobile card mode. */
  primary?: boolean;
  /** Excluded from mobile cards. */
  mobileHidden?: boolean;
}

interface Props<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  total?: number;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  page?: number;
  pageSize?: number;
  onPage?: (p: number) => void;
  onPageSize?: (s: number) => void;
  sort?: { key: string; dir: 'asc' | 'desc' };
  onSort?: (key: string) => void;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
  caption: string;
  dense?: boolean;
  rowTone?: (row: T) => string | undefined;
}

const hideCls = { lg: 'max-lg:hidden', xl: 'max-xl:hidden' } as const;
const alignCls = { start: 'text-start', end: 'text-end', center: 'text-center' } as const;

export function DataTable<T>({
  columns, rows, rowKey, total = 0, loading, error, onRetry, page = 1, pageSize = 10, onPage, onPageSize, sort, onSort, onRowClick, empty, caption, dense, rowTone,
}: Props<T>) {
  const theme = useTheme();
  const mobile = useMediaQuery(theme.breakpoints.down('md'));
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  let body: ReactNode;
  if (error) body = <ErrorState onRetry={onRetry} />;
  else if (loading && !rows) body = <TableSkeleton cols={Math.min(columns.length, 6)} />;
  else if (!rows?.length) body = empty ?? <EmptyState />;
  else if (mobile) {
    const primary = columns.find((c) => c.primary) ?? columns[0];
    const rest = columns.filter((c) => c !== primary && !c.mobileHidden);
    body = (
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={rowKey(r)}>
            <div
              role={onRowClick ? 'button' : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={() => onRowClick?.(r)}
              onKeyDown={(e) => { if (onRowClick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onRowClick(r); } }}
              className={`flex flex-col gap-3 px-4 py-4 ${onRowClick ? 'cursor-pointer active:bg-highlight' : ''}`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">{primary.render(r)}</div>
                {onRowClick && <ChevronLeft className="size-4 shrink-0 text-ink-2" aria-hidden />}
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                {rest.map((c) => (
                  <div key={c.key} className="min-w-0">
                    <dt className="text-[11px] text-ink-2">{c.header}</dt>
                    <dd className="mt-0.5 min-w-0 text-sm text-ink">{c.render(r)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </li>
        ))}
      </ul>
    );
  } else {
    body = (
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line bg-canvas/60 dark:bg-white/[.02]">
              {columns.map((c) => {
                const active = sort?.key === c.sortKey;
                const SortIcon = !active ? ArrowUpDown : sort?.dir === 'asc' ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    style={{ width: c.width }}
                    aria-sort={active ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={`whitespace-nowrap px-4 py-3 text-xs font-bold text-ink-2s ${alignCls[c.align ?? 'start']} ${c.hideBelow ? hideCls[c.hideBelow] : ''}`}
                  >
                    {c.sortKey && onSort ? (
                      <button type="button" onClick={() => onSort(c.sortKey!)} className={`inline-flex items-center gap-1 rounded hover:text-ink ${active ? 'text-ink' : ''}`}>
                        {c.header}
                        <SortIcon className={`size-3.5 ${active ? 'text-action' : 'opacity-50'}`} aria-hidden />
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
            {rows.map((r) => (
              <tr
                key={rowKey(r)}
                onClick={() => onRowClick?.(r)}
                onKeyDown={(e) => { if (onRowClick && e.key === 'Enter') onRowClick(r); }}
                tabIndex={onRowClick ? 0 : undefined}
                className={`border-b border-line last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-highlight/60 focus-visible:bg-highlight' : ''} ${rowTone?.(r) ?? ''}`}
              >
                {columns.map((c) => (
                  <td key={c.key} className={`px-4 ${dense ? 'py-2.5' : 'py-3'} align-middle text-ink ${alignCls[c.align ?? 'start']} ${c.hideBelow ? hideCls[c.hideBelow] : ''}`}>
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div>
      {body}
      {onPage && !error && total > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 border-t border-line px-4 py-3 sm:flex-row">
          <div className="flex items-center gap-3 text-xs text-ink-2">
            <span>
              {t.common.showing} <span className="tabular font-bold text-ink">{fmtNumber(from)}–{fmtNumber(to)}</span> {t.common.of}{' '}
              <span className="tabular font-bold text-ink">{fmtNumber(total)}</span> {t.common.results}
            </span>
            {onPageSize && (
              <label className="flex items-center gap-2">
                <span className="max-sm:hidden">{t.common.rowsPerPage}</span>
                <Select size="small" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} sx={{ height: 30, fontSize: 12 }} inputProps={{ 'aria-label': t.common.rowsPerPage }}>
                  {[10, 20, 50].map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
                </Select>
              </label>
            )}
          </div>
          <Pagination count={pages} page={Math.min(page, pages)} onChange={(_, p) => onPage(p)} size="small" shape="rounded" siblingCount={mobile ? 0 : 1} />
        </div>
      )}
    </div>
  );
}
