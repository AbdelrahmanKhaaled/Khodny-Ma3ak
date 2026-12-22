/**
 * Formatting helpers. Numbers use Latin digits (matching the Figma designs, e.g. «60 ج.م»)
 * inside Arabic text; dates use the Arabic (Egypt) calendar names.
 */
const NUM = new Intl.NumberFormat('en-US');
const NUM1 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const DATE = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
const DATE_SHORT = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short' });
const DATETIME = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const TIME = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
const WEEKDAY = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long' });
const MONTH = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'short' });
const MONTH_YEAR = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' });

export const fmtNumber = (n: number) => NUM.format(n);
export const fmtDecimal = (n: number) => NUM1.format(n);
export const fmtMoney = (n: number) => `${NUM.format(n)} ج.م`;
export const fmtPercent = (n: number, digits = 0) => `${n.toFixed(digits)}%`;
export const fmtWeight = (kg: number) => `${NUM1.format(kg)} كجم`;

const d = (iso: string | Date) => (typeof iso === 'string' ? new Date(iso) : iso);
export const fmtDate = (iso?: string) => (iso ? DATE.format(d(iso)) : '—');
export const fmtDateShort = (iso?: string | Date) => (iso ? DATE_SHORT.format(d(iso)) : '—');
export const fmtDateTime = (iso?: string) => (iso ? DATETIME.format(d(iso)) : '—');
export const fmtTime = (iso?: string) => (iso ? TIME.format(d(iso)) : '—');
export const fmtWeekday = (iso: string | Date) => WEEKDAY.format(d(iso));
export const fmtMonth = (iso: string | Date) => MONTH.format(d(iso));
export const fmtMonthYear = (iso: string | Date) => MONTH_YEAR.format(d(iso));

/** Relative time in Arabic: «منذ 5 دقائق», «بعد يومين». */
export function fmtRelative(iso?: string, now = Date.now()): string {
  if (!iso) return '—';
  const diff = d(iso).getTime() - now;
  const abs = Math.abs(diff);
  const future = diff > 0;
  const min = Math.round(abs / 60000);
  const pre = future ? 'بعد' : 'منذ';
  if (min < 1) return future ? 'خلال لحظات' : 'الآن';
  if (min < 60) return `${pre} ${min} ${min <= 10 && min > 2 ? 'دقائق' : 'دقيقة'}`;
  const h = Math.round(min / 60);
  if (h < 24) return `${pre} ${h} ${h <= 10 && h > 2 ? 'ساعات' : 'ساعة'}`;
  const days = Math.round(h / 24);
  if (days === 1) return future ? 'غدًا' : 'أمس';
  if (days < 30) return `${pre} ${days} ${days <= 10 && days > 2 ? 'أيام' : 'يوم'}`;
  return fmtDate(typeof iso === 'string' ? iso : undefined);
}

/** Mask personal data (DEC-11 / NFR-PRV-01). */
export const maskPhone = (p: string) => {
  const digits = p.replace(/\s+/g, '');
  return `${digits.slice(0, 4)} ••• ••• ${digits.slice(-2)}`;
};
export const maskName = (n: string) => n.split(' ').map((w, i) => (i === 0 ? w : `${w[0]}.`)).join(' ');
export const maskAddress = (a: string) => `${a.split('،')[0]}، ••••`;

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join(' ');

export const daysBetween = (a: string | Date, b: string | Date) => Math.round((d(b).getTime() - d(a).getTime()) / 86400000);
