import { useState, type ReactNode } from 'react';
import { Button, InputAdornment, MenuItem, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { Search, X, FilterX, Download } from 'lucide-react';
import type { ListQuery } from '@/hooks/useListQuery';
import type { DateRangeKey, ListParams, Paged } from '@/services/contracts';
import { downloadCsv, stamp, toCsv, type CsvColumn } from '@/utils/csv';
import { toast } from '@/store/toastStore';
import { useCan } from '@/store/authStore';
import { t } from '@/i18n';

export function SearchInput({ value, onChange, placeholder = t.common.searchPlaceholder, className = '' }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <TextField
      size="small"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={className}
      slotProps={{
        htmlInput: { 'aria-label': t.common.search, type: 'search' },
        input: {
          startAdornment: <InputAdornment position="start"><Search className="size-4 text-ink-2" /></InputAdornment>,
          endAdornment: value ? (
            <InputAdornment position="end">
              <button type="button" aria-label="مسح البحث" onClick={() => onChange('')} className="rounded p-0.5 text-ink-2 hover:text-ink"><X className="size-4" /></button>
            </InputAdornment>
          ) : undefined,
        },
      }}
    />
  );
}

export interface Option { value: string; label: string }

export function FilterSelect({ label, value, onChange, options, allLabel = t.common.all, minWidth = 150 }: { label: string; value: string | undefined; onChange: (v: string | undefined) => void; options: Option[]; allLabel?: string; minWidth?: number }) {
  return (
    <TextField
      select
      size="small"
      label={label}
      value={value ?? 'all'}
      onChange={(e) => onChange(e.target.value === 'all' ? undefined : e.target.value)}
      sx={{ minWidth }}
    >
      <MenuItem value="all">{allLabel}</MenuItem>
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}

/** Builds options from a label dictionary (e.g. t.tripStatus). */
export const optionsFrom = (dict: Record<string, string>, keys?: string[]): Option[] =>
  (keys ?? Object.keys(dict)).map((k) => ({ value: k, label: dict[k] }));

export function FilterBar({ q, children, actions, searchPlaceholder }: { q: ListQuery; children?: ReactNode; actions?: ReactNode; searchPlaceholder?: string }) {
  return (
    <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-1 flex-wrap items-center gap-2.5">
        <SearchInput value={q.searchInput} onChange={q.setSearchInput} placeholder={searchPlaceholder} className="w-full sm:w-72" />
        {children}
        {q.activeFilterCount > 0 && (
          <Button size="small" variant="text" startIcon={<FilterX className="size-4" />} onClick={q.clear}>
            {t.common.clearFilters}
          </Button>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Functional CSV export: fetches ALL rows matching the current filters, then downloads a UTF-8 (BOM) CSV. */
export function ExportButton<T>({ fetchAll, list, params, columns, filename, size = 'small' }: {
  /** Either a custom loader… */
  fetchAll?: () => Promise<T[]>;
  /** …or a list service + current params (all matching rows are exported, not just the visible page). */
  list?: (p: ListParams) => Promise<Paged<T>>;
  params?: ListParams;
  columns: CsvColumn<NoInfer<T>>[];
  filename: string;
  size?: 'small' | 'medium';
}) {
  const can = useCan();
  const [busy, setBusy] = useState(false);
  if (!can('analytics.export')) return null;
  return (
    <Button
      variant="outlined"
      size={size}
      disabled={busy}
      startIcon={<Download className="size-4" />}
      onClick={async () => {
        setBusy(true);
        try {
          const rows = fetchAll ? await fetchAll() : list ? (await list({ ...params, page: 1, pageSize: 100000 })).items : [];
          downloadCsv(`${filename}-${stamp()}`, toCsv(rows, columns));
          toast.success(`${t.common.exported} (${rows.length} صف)`);
        } catch {
          toast.error('تعذّر تصدير الملف، حاول مرة أخرى.');
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? t.common.exporting : t.common.export}
    </Button>
  );
}

export const RANGE_LABELS: Record<DateRangeKey, string> = { '7d': '7 أيام', '30d': '30 يومًا', '90d': '90 يومًا', '12m': '12 شهرًا' };

export function RangeToggle({ value, onChange }: { value: DateRangeKey; onChange: (r: DateRangeKey) => void }) {
  return (
    <ToggleButtonGroup size="small" exclusive value={value} onChange={(_, v: DateRangeKey | null) => v && onChange(v)} aria-label="الفترة الزمنية">
      {(Object.keys(RANGE_LABELS) as DateRangeKey[]).map((k) => (
        <ToggleButton key={k} value={k} sx={{ px: 1.5 }}>{RANGE_LABELS[k]}</ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

/** Pill tabs matching the Figma segmented navigation. */
export function PillTabs<V extends string>({ value, onChange, items, ariaLabel }: { value: V; onChange: (v: V) => void; items: { value: V; label: string; count?: number }[]; ariaLabel: string }) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="flex max-w-full gap-1 overflow-x-auto rounded-xl bg-neutral-bg p-1">
      {items.map((it) => {
        const active = it.value === value;
        return (
          <button
            key={it.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(it.value)}
            className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-bold transition-colors ${active ? 'bg-card text-ink shadow-[0_1px_2px_rgba(18,48,74,.08)]' : 'text-ink-2 hover:text-ink'}`}
          >
            {it.label}
            {it.count !== undefined && (
              <span className={`tabular rounded-full px-1.5 text-[11px] leading-5 ${active ? 'bg-highlight text-action' : 'bg-card/70 text-ink-2'}`}>{it.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
