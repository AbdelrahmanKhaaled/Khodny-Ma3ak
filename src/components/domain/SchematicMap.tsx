/**
 * Illustrative, schematic shipment map — NOT a GIS map and NOT live tracking.
 * Draws simplified land shapes, the planned route (dashed) and the points the captain's device reported (solid).
 * Nothing moves: positions are static snapshots from mock data (FR-TRACK-001..008, BR-018..020).
 */
import { useMemo } from 'react';
import type { GeoPoint } from '@/types/domain';
import type { ShipmentRow } from '@/services/contracts';
import { fmtTime } from '@/utils/format';
import { t } from '@/i18n';

type View = { lng: [number, number]; lat: [number, number] };
const DOMESTIC: View = { lng: [24.6, 37.2], lat: [21.6, 32.0] };
const REGIONAL: View = { lng: [24.0, 57.0], lat: [19.0, 33.4] };

const EGYPT: [number, number][] = [
  [25.0, 31.6], [27.3, 31.35], [29.0, 30.9], [30.4, 31.45], [31.0, 31.6], [31.9, 31.5], [32.3, 31.3], [34.2, 31.3], [34.9, 29.5],
  [34.3, 27.8], [33.7, 28.6], [32.6, 29.9], [32.7, 29.5], [33.6, 27.2], [34.4, 25.8], [35.6, 23.9], [36.9, 22.0], [31.4, 22.0], [25.0, 22.0],
];
const ARABIA: [number, number][] = [
  [35.0, 29.5], [35.4, 28.0], [36.6, 26.0], [37.9, 24.2], [39.1, 21.5], [40.5, 19.0], [57.0, 19.0], [57.0, 24.0], [56.3, 26.2], [55.4, 25.4],
  [54.4, 24.3], [52.6, 24.2], [51.6, 24.6], [51.6, 25.9], [51.2, 26.1], [50.6, 25.0], [50.1, 26.3], [49.5, 27.1], [48.4, 28.5], [48.0, 29.4],
  [47.7, 30.1], [48.6, 30.0], [48.8, 31.0], [47.5, 33.4], [39.0, 33.4], [36.0, 33.0], [35.5, 32.0], [35.0, 29.5],
];
const NILE: [number, number][] = [[32.9, 22.0], [32.9, 24.1], [32.7, 25.7], [32.0, 26.2], [31.2, 27.2], [30.8, 28.1], [31.1, 29.0], [31.25, 30.05]];
const DELTA_W: [number, number][] = [[31.25, 30.05], [30.9, 30.6], [30.4, 31.45]];
const DELTA_E: [number, number][] = [[31.25, 30.05], [31.4, 30.8], [31.8, 31.45]];

const W = 640;
const H = 520;

export interface MapCity { name: string; geo: GeoPoint }

export function SchematicMap({
  shipments, selectedId, onSelect, cities = [], height = 380, compact,
}: { shipments: ShipmentRow[]; selectedId?: string; onSelect?: (id: string) => void; cities?: MapCity[]; height?: number; compact?: boolean }) {
  const view = useMemo(() => {
    const pts = shipments.flatMap((s) => s.tracking.plannedRoute);
    const outside = pts.some((p) => p.lng > DOMESTIC.lng[1] || p.lat < DOMESTIC.lat[0] || p.lat > DOMESTIC.lat[1]);
    return outside ? REGIONAL : DOMESTIC;
  }, [shipments]);
  // Keep geographic aspect (equirectangular with cos(lat) correction).
  const proj = useMemo(() => {
    const midLat = ((view.lat[0] + view.lat[1]) / 2) * (Math.PI / 180);
    const spanX = (view.lng[1] - view.lng[0]) * Math.cos(midLat);
    const spanY = view.lat[1] - view.lat[0];
    const scale = Math.min(W / spanX, H / spanY);
    const ox = (W - spanX * scale) / 2;
    const oy = (H - spanY * scale) / 2;
    return (lng: number, lat: number): [number, number] => [ox + (lng - view.lng[0]) * Math.cos(midLat) * scale, oy + (view.lat[1] - lat) * scale];
  }, [view]);
  const path = (pts: [number, number][], close = false) => pts.map(([lng, lat], i) => `${i ? 'L' : 'M'}${proj(lng, lat).map((n) => n.toFixed(1)).join(',')}`).join(' ') + (close ? ' Z' : '');
  const gpath = (pts: GeoPoint[]) => path(pts.map((p) => [p.lng, p.lat]));
  const regional = view === REGIONAL;

  return (
    <div className="relative overflow-hidden rounded-xl border border-line bg-[color-mix(in_srgb,var(--kh-sky)_10%,var(--kh-card))]" style={{ height }}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" className="absolute inset-0 size-full" role="img" aria-label="خريطة توضيحية لمسارات الشحنات (بيانات تجريبية)">
        <defs>
          <pattern id="kh-map-dots" width="14" height="14" patternUnits="userSpaceOnUse">
            <circle cx="1.5" cy="1.5" r="1" fill="var(--kh-border-strong)" opacity="0.5" />
          </pattern>
        </defs>
        <rect width={W} height={H} fill="url(#kh-map-dots)" />
        <path d={path(EGYPT, true)} fill="var(--kh-card)" stroke="var(--kh-border-strong)" strokeWidth="1.2" />
        {regional && <path d={path(ARABIA, true)} fill="var(--kh-card)" stroke="var(--kh-border-strong)" strokeWidth="1.2" />}
        <g stroke="var(--kh-sky)" strokeWidth={regional ? 1.2 : 2} fill="none" opacity="0.7" strokeLinecap="round">
          <path d={path(NILE)} />
          <path d={path(DELTA_W)} />
          <path d={path(DELTA_E)} />
        </g>
        {cities.map((c) => {
          const [x, y] = proj(c.geo.lng, c.geo.lat);
          return (
            <g key={c.name}>
              <circle cx={x} cy={y} r={2.5} fill="var(--kh-text-2)" />
              <text x={x - 6} y={y + 4} fontSize={compact ? 13 : 12} fill="var(--kh-text-2)" textAnchor="end" fontFamily="Almarai">{c.name}</text>
            </g>
          );
        })}
        {shipments.map((s) => {
          const sel = !selectedId || s.id === selectedId;
          const planned = s.tracking.plannedRoute;
          if (planned.length < 2) return null;
          const [ox, oy] = proj(planned[0].lng, planned[0].lat);
          const end = planned[planned.length - 1];
          const [dx, dy] = proj(end.lng, end.lat);
          const reported = s.tracking.reportedPoints;
          const last = reported[reported.length - 1];
          const stale = ['last_known', 'paused', 'unavailable'].includes(s.tracking.state);
          return (
            <g key={s.id} opacity={sel ? 1 : 0.28} onClick={() => onSelect?.(s.id)} className={onSelect ? 'cursor-pointer' : undefined}>
              <title>{`${s.id} · ${t.trackingState[s.tracking.state]}`}</title>
              <path d={gpath(planned)} fill="none" stroke="var(--kh-text-2)" strokeWidth={2} strokeDasharray="6 6" strokeLinecap="round" />
              {reported.length > 1 && <path d={gpath(reported)} fill="none" stroke={stale ? 'var(--kh-warning)' : 'var(--kh-action)'} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />}
              <circle cx={ox} cy={oy} r={6} fill="var(--kh-card)" stroke="var(--kh-brand)" strokeWidth={2.5} />
              <g transform={`translate(${dx} ${dy})`}>
                <path d="M0 0 C -7 -9 -7 -17 0 -19 C 7 -17 7 -9 0 0 Z" fill="var(--kh-brand)" />
                <circle cy={-13} r={3} fill="var(--kh-card)" />
              </g>
              {last && (() => {
                const [lx, ly] = proj(last.lng, last.lat);
                return (
                  <g>
                    <circle cx={lx} cy={ly} r={11} fill={stale ? 'var(--kh-warning)' : 'var(--kh-action)'} opacity={0.18} />
                    <circle cx={lx} cy={ly} r={6} fill={stale ? 'var(--kh-warning)' : 'var(--kh-action)'} stroke="var(--kh-card)" strokeWidth={2} />
                    {sel && selectedId && (
                      <text x={lx} y={ly - 16} fontSize={12} textAnchor="middle" fill="var(--kh-text)" fontFamily="Almarai" fontWeight={700}>
                        {`آخر نقطة · ${fmtTime(last.at)}`}
                      </text>
                    )}
                  </g>
                );
              })()}
            </g>
          );
        })}
      </svg>
      <span className="absolute start-3 top-3 rounded-md bg-card/90 px-2 py-1 text-[11px] font-bold text-ink-2s ring-1 ring-line">
        خريطة توضيحية · {t.app.demoData} <bdi dir="ltr">MOCK</bdi>
      </span>
      {!compact && (
        <ul className="absolute bottom-3 start-3 flex flex-wrap gap-x-3 gap-y-1 rounded-lg bg-card/90 px-3 py-2 text-[11px] text-ink-2s ring-1 ring-line">
          <li className="flex items-center gap-1.5"><svg width="22" height="6" aria-hidden><path d="M1 3 H21" stroke="var(--kh-text-2)" strokeWidth="2" strokeDasharray="4 3" /></svg>المسار المخطط</li>
          <li className="flex items-center gap-1.5"><svg width="22" height="6" aria-hidden><path d="M1 3 H21" stroke="var(--kh-action)" strokeWidth="3" strokeLinecap="round" /></svg>مواقع مُبلّغ عنها</li>
          <li className="flex items-center gap-1.5"><svg width="22" height="6" aria-hidden><path d="M1 3 H21" stroke="var(--kh-warning)" strokeWidth="3" strokeLinecap="round" /></svg>آخر موقع / متوقف</li>
          <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-full border-2 border-brand bg-card" aria-hidden />نقطة الانطلاق</li>
        </ul>
      )}
    </div>
  );
}
