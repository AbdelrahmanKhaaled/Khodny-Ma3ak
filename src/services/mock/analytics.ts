/** Time-bucketing helpers. Every chart value is derived from the shared mock DB. */
import type { DateRangeKey, TimeBucket } from '@/services/contracts';
import { fmtDateShort, fmtMonth } from '@/utils/format';

const DAY = 86400000;

export function buckets(range: DateRangeKey, now = Date.now(), offset = 0): TimeBucket[] {
  const end0 = new Date(now);
  end0.setHours(23, 59, 59, 999);
  const out: TimeBucket[] = [];
  if (range === '12m') {
    const base = new Date(end0.getFullYear(), end0.getMonth() - offset * 12, 1);
    for (let i = 11; i >= 0; i--) {
      const s = new Date(base.getFullYear(), base.getMonth() - i, 1);
      const e = new Date(s.getFullYear(), s.getMonth() + 1, 0, 23, 59, 59, 999);
      out.push({ key: s.toISOString(), label: fmtMonth(s), start: s.toISOString(), end: e.toISOString() });
    }
    return out;
  }
  const [count, size] = range === '7d' ? [7, 1] : range === '30d' ? [30, 1] : [13, 7];
  const endMs = end0.getTime() - offset * count * size * DAY;
  for (let i = count - 1; i >= 0; i--) {
    const e = endMs - i * size * DAY;
    const s = e - size * DAY + 1;
    out.push({ key: String(s), label: range === '7d' ? new Date(s).toLocaleDateString('ar-EG', { weekday: 'short' }) : fmtDateShort(new Date(e)), start: new Date(s).toISOString(), end: new Date(e).toISOString() });
  }
  return out;
}

export const rangeBounds = (range: DateRangeKey, now = Date.now(), offset = 0) => {
  const b = buckets(range, now, offset);
  return { start: b[0].start, end: b[b.length - 1].end };
};

export function countIn<T>(items: T[], date: (x: T) => string | undefined, bs: TimeBucket[]) {
  return bs.map((b) => items.filter((x) => {
    const d = date(x);
    return d !== undefined && d >= b.start && d <= b.end;
  }).length);
}

export function sumIn<T>(items: T[], date: (x: T) => string | undefined, value: (x: T) => number, bs: TimeBucket[]) {
  return bs.map((b) => items.reduce((s, x) => {
    const d = date(x);
    return d !== undefined && d >= b.start && d <= b.end ? s + value(x) : s;
  }, 0));
}

/** Count of items whose [from, to) interval covers each bucket end (stock over time). */
export function stockAt<T>(items: T[], from: (x: T) => string | undefined, to: (x: T) => string | undefined, bs: TimeBucket[]) {
  return bs.map((b) => items.filter((x) => {
    const f = from(x);
    const t = to(x);
    return f !== undefined && f <= b.end && (t === undefined || t > b.end);
  }).length);
}

export const inRange = (d: string | undefined, r: { start: string; end: string }) => d !== undefined && d >= r.start && d <= r.end;
export const pctDelta = (cur: number, prev: number) => (prev === 0 ? (cur === 0 ? 0 : 100) : Math.round(((cur - prev) / prev) * 1000) / 10);
