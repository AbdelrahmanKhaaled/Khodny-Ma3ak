/**
 * Chart primitives (Recharts). Rules applied (dataviz method): fixed categorical order with a validated palette,
 * one y-axis only, 2px lines, 4px rounded bar ends with 2px surface gaps, recessive horizontal grid, hover tooltip,
 * legend for ≥2 series, and a table view for accessibility. Time flows right→left to match RTL reading.
 */
import { useState, type ReactNode } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { Table2, BarChart3 } from 'lucide-react';
import { useUiStore } from '@/store/uiStore';
import { chartSlots, palette } from '@/theme/tokens';
import { fmtNumber } from '@/utils/format';

export interface SeriesDef { key: string; label: string; color?: string }

export function useChartTheme() {
  const mode = useUiStore((s) => s.mode);
  const p = palette[mode];
  return { mode, slots: chartSlots[mode] as readonly string[], grid: p.border, axis: p.textSecondary, surface: p.card, text: p.text, muted: p.neutralBg };
}

function TooltipBox({ title, rows, fmt = fmtNumber }: { title?: ReactNode; rows: { label: string; value: number; color?: string }[]; fmt?: (n: number) => string }) {
  return (
    <div dir="rtl" className="min-w-40 rounded-xl border border-line bg-card px-3 py-2.5 text-xs text-ink shadow-[0_12px_32px_-16px_rgba(9,31,51,.35)]">
      {title && <p className="mb-1.5 font-bold">{title}</p>}
      <ul className="flex flex-col gap-1">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink-2s">
              {r.color && <span className="size-2.5 rounded-[3px]" style={{ background: r.color }} aria-hidden />}
              {r.label}
            </span>
            <span className="tabular font-bold">{fmt(r.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string; value?: string }[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-2s">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: i.color }} aria-hidden />
          {i.label}
          {i.value && <span className="tabular font-bold text-ink">{i.value}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Chart wrapper with legend and an accessible table-view toggle. */
export function ChartFrame({
  series, data, height = 260, children, labelKey = 'label', fmt = fmtNumber, legend = true, ariaLabel,
}: { series: SeriesDef[]; data: Record<string, string | number>[]; height?: number; children: ReactNode; labelKey?: string; fmt?: (n: number) => string; legend?: boolean; ariaLabel: string }) {
  const [table, setTable] = useState(false);
  const { slots } = useChartTheme();
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        {legend && series.length > 1 ? <Legend items={series.map((s, i) => ({ label: s.label, color: s.color ?? slots[i % slots.length] }))} /> : <span />}
        <button
          type="button"
          onClick={() => setTable((v) => !v)}
          aria-pressed={table}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-2 hover:bg-highlight hover:text-ink"
        >
          {table ? <BarChart3 className="size-3.5" /> : <Table2 className="size-3.5" />}
          {table ? 'عرض الرسم' : 'عرض كجدول'}
        </button>
      </div>
      {table ? (
        <div className="max-h-[320px] overflow-auto rounded-lg border border-line">
          <table className="w-full text-xs">
            <caption className="sr-only">{ariaLabel}</caption>
            <thead className="sticky top-0 bg-card">
              <tr className="border-b border-line">
                <th className="px-3 py-2 text-start font-bold text-ink-2s">الفترة</th>
                {series.map((s) => <th key={s.key} className="px-3 py-2 text-start font-bold text-ink-2s">{s.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.map((row, i) => (
                <tr key={i} className="border-b border-line last:border-0">
                  <td className="px-3 py-1.5">{String(row[labelKey])}</td>
                  {series.map((s) => <td key={s.key} className="tabular px-3 py-1.5">{fmt(Number(row[s.key] ?? 0))}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div role="img" aria-label={ariaLabel} dir="ltr" style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">{children as React.ReactElement}</ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

const axisProps = (color: string) => ({ tick: { fill: color, fontSize: 11, fontFamily: 'Almarai' }, tickLine: false, axisLine: false });

export function TrendChart({
  data, series, height = 260, stacked, fmt = fmtNumber, ariaLabel,
}: { data: Record<string, string | number>[]; series: SeriesDef[]; height?: number; stacked?: boolean; fmt?: (n: number) => string; ariaLabel: string }) {
  const c = useChartTheme();
  const colors = series.map((s, i) => s.color ?? c.slots[i % c.slots.length]);
  return (
    <ChartFrame series={series} data={data} height={height} fmt={fmt} ariaLabel={ariaLabel}>
      <AreaChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
        <defs>
          {series.map((s, i) => (
            <linearGradient key={s.key} id={`fill-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={colors[i]} stopOpacity={stacked ? 0.5 : 0.18} />
              <stop offset="100%" stopColor={colors[i]} stopOpacity={stacked ? 0.3 : 0} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid vertical={false} stroke={c.grid} strokeDasharray="3 4" />
        <XAxis dataKey="label" reversed {...axisProps(c.axis)} interval="preserveStartEnd" minTickGap={16} />
        <YAxis orientation="right" width={44} {...axisProps(c.axis)} tickFormatter={(v: number) => fmtNumber(v)} allowDecimals={false} />
        <Tooltip
          cursor={{ stroke: c.axis, strokeDasharray: '3 3' }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <TooltipBox title={label} fmt={fmt} rows={series.map((s, i) => ({ label: s.label, value: Number(payload.find((p) => p.dataKey === s.key)?.value ?? 0), color: colors[i] }))} />
            ) : null
          }
        />
        {series.map((s, i) => (
          <Area
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.label}
            stackId={stacked ? 'a' : undefined}
            stroke={colors[i]}
            strokeWidth={2}
            fill={`url(#fill-${s.key})`}
            activeDot={{ r: 4, strokeWidth: 2, stroke: c.surface }}
            dot={false}
            animationDuration={700}
          />
        ))}
      </AreaChart>
    </ChartFrame>
  );
}

export function BarsChart({
  data, series, height = 260, stacked, fmt = fmtNumber, ariaLabel, layout = 'horizontal',
}: { data: Record<string, string | number>[]; series: SeriesDef[]; height?: number; stacked?: boolean; fmt?: (n: number) => string; ariaLabel: string; layout?: 'horizontal' | 'vertical' }) {
  const c = useChartTheme();
  const colors = series.map((s, i) => s.color ?? c.slots[i % c.slots.length]);
  const vertical = layout === 'vertical';
  return (
    <ChartFrame series={series} data={data} height={height} fmt={fmt} ariaLabel={ariaLabel}>
      <BarChart data={data} layout={layout} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barGap={2} barCategoryGap="22%">
        <CartesianGrid vertical={vertical} horizontal={!vertical} stroke={c.grid} strokeDasharray="3 4" />
        {vertical ? (
          <>
            <XAxis type="number" reversed {...axisProps(c.axis)} tickFormatter={(v: number) => fmtNumber(v)} />
            <YAxis type="category" dataKey="label" orientation="right" width={110} {...axisProps(c.axis)} />
          </>
        ) : (
          <>
            <XAxis dataKey="label" reversed {...axisProps(c.axis)} interval="preserveStartEnd" minTickGap={8} />
            <YAxis orientation="right" width={44} {...axisProps(c.axis)} tickFormatter={(v: number) => fmtNumber(v)} allowDecimals={false} />
          </>
        )}
        <Tooltip
          cursor={{ fill: c.muted, opacity: 0.6 }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <TooltipBox title={label} fmt={fmt} rows={series.map((s, i) => ({ label: s.label, value: Number(payload.find((p) => p.dataKey === s.key)?.value ?? 0), color: colors[i] }))} />
            ) : null
          }
        />
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.label}
            stackId={stacked ? 'a' : undefined}
            fill={colors[i]}
            stroke={stacked ? c.surface : undefined}
            strokeWidth={stacked ? 2 : 0}
            radius={stacked ? (i === series.length - 1 ? (vertical ? [0, 4, 4, 0] : [4, 4, 0, 0]) : 0) : vertical ? [0, 4, 4, 0] : [4, 4, 0, 0]}
            maxBarSize={vertical ? 18 : 28}
            animationDuration={700}
          />
        ))}
      </BarChart>
    </ChartFrame>
  );
}

/** Part-to-whole for ≤ 3 categories, centre total, direct-labelled legend with values + shares. */
export function DonutChart({ data, height = 200, centerLabel, ariaLabel }: { data: { label: string; value: number; color?: string }[]; height?: number; centerLabel: string; ariaLabel: string }) {
  const c = useChartTheme();
  const total = data.reduce((a, d) => a + d.value, 0);
  const colored = data.map((d, i) => ({ ...d, color: d.color ?? c.slots[i % c.slots.length] }));
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative shrink-0" style={{ width: height, height }} role="img" aria-label={ariaLabel}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={colored} dataKey="value" nameKey="label" innerRadius="66%" outerRadius="100%" paddingAngle={2} stroke={c.surface} strokeWidth={2} startAngle={90} endAngle={-270} animationDuration={700}>
              {colored.map((d) => <Cell key={d.label} fill={d.color} />)}
            </Pie>
            <Tooltip
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <TooltipBox rows={[{ label: String(payload[0].name), value: Number(payload[0].value), color: (payload[0].payload as { color: string }).color }]} />
                ) : null
              }
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="tabular text-2xl font-extrabold text-ink">{fmtNumber(total)}</span>
          <span className="text-xs text-ink-2">{centerLabel}</span>
        </div>
      </div>
      <ul className="flex w-full flex-col gap-3">
        {colored.map((d) => {
          const pct = total ? Math.round((d.value / total) * 100) : 0;
          return (
            <li key={d.label} className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2 text-ink-2s"><span className="size-2.5 rounded-[3px]" style={{ background: d.color }} aria-hidden />{d.label}</span>
                <span className="tabular font-bold text-ink">{fmtNumber(d.value)} <span className="font-normal text-ink-2">· {pct}%</span></span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-neutral-bg"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: d.color }} /></div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Minimal sparkline (single series, no axes). Direction: newest on the left (RTL). */
export function Sparkline({ values, color, width = 96, height = 32 }: { values: number[]; color?: string; width?: number; height?: number }) {
  const { slots } = useChartTheme();
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [width - (i / (values.length - 1)) * width, height - 3 - ((v - min) / span) * (height - 6)] as const);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const stroke = color ?? slots[0];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="overflow-visible">
      <path d={`${d} L0,${height} L${width},${height} Z`} fill={stroke} opacity={0.08} />
      <path d={d} fill="none" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={2.5} fill={stroke} />
    </svg>
  );
}
