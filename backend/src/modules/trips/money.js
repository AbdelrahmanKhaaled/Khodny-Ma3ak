/**
 * Exact fixed-point arithmetic for prices and capacity (R-42..R-44). NEVER uses JavaScript floating point:
 * every amount is a BigInt counted in units of 10^-scale and converted from/to decimal STRINGS.
 *
 * Scales and limits (match the DECIMAL columns):
 *   money (full-capacity price, results)  DECIMAL(14,2)  scale 2, at most 12 integer digits
 *   unit price                            DECIMAL(14,4)  scale 4, at most 10 integer digits
 *   weight / capacity quantity            DECIMAL(10,3)  scale 3, at most 7 integer digits
 * Inputs with more decimals than the scale are REJECTED (never silently rounded).
 *
 * Rounding rule (documented in docs/architecture/trips/PRICING_AND_CAPACITY.md): results are rounded once,
 * to 2 decimals, HALF-UP (x.xx5 -> up). Amounts are never negative here, so half-up = half away from zero.
 */
export const SCALE = Object.freeze({ money: 2, unitPrice: 4, quantity: 3 });
export const INT_DIGITS = Object.freeze({ money: 12, unitPrice: 10, quantity: 7 });

const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

export class DecimalFormatError extends Error {
  constructor(message) {
    super(message);
    this.code = 'DECIMAL_FORMAT';
  }
}

/** Parse a non-negative decimal (string, integer number, or Prisma Decimal) into BigInt units of 10^-scale. */
export function toUnits(value, scale, intDigits = 18) {
  let text;
  if (typeof value === 'bigint') text = value.toString();
  else if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) throw new DecimalFormatError('numbers must be non-negative integers; send decimals as strings');
    text = String(value);
  } else if (typeof value === 'string') text = value.trim();
  else if (value && typeof value.toFixed === 'function') text = value.toFixed(scale); // Prisma Decimal: exact
  else throw new DecimalFormatError('not a decimal');
  const m = DECIMAL.exec(text);
  if (!m) throw new DecimalFormatError('must be a non-negative decimal like 120.50');
  const [, int, frac = ''] = m;
  if (frac.length > scale) throw new DecimalFormatError(`at most ${scale} decimal places`);
  const intPart = int.replace(/^0+(?=\d)/, '');
  if (intPart.length > intDigits) throw new DecimalFormatError(`at most ${intDigits} integer digits`);
  return BigInt(intPart + frac.padEnd(scale, '0'));
}

/** BigInt units -> canonical decimal string with exactly `scale` decimals. */
export function fromUnits(units, scale) {
  if (units < 0n) throw new RangeError('negative amount');
  const s = units.toString().padStart(scale + 1, '0');
  return scale === 0 ? s : `${s.slice(0, -scale)}.${s.slice(-scale)}`;
}

/** round_half_up(n / d) for n >= 0, d > 0. */
export function divRoundHalfUp(n, d) {
  if (d <= 0n) throw new RangeError('division by zero');
  if (n < 0n) throw new RangeError('negative dividend');
  return (2n * n + d) / (2n * d);
}

/**
 * Remaining full-capacity price, computed from the BASELINE every time (never by repeated subtraction):
 *   remaining_full_price = round_half_up(baseline_full_price * remaining_qty / baseline_capacity_qty, 2)
 * remaining_qty = 0 returns "0.00" without dividing; remaining above the baseline is a programming error.
 */
export function remainingFullPrice({ baselineFullPrice, baselineQty, remainingQty }) {
  const price = toUnits(baselineFullPrice, SCALE.money, INT_DIGITS.money);
  const base = toUnits(baselineQty, SCALE.quantity, INT_DIGITS.quantity);
  const rem = toUnits(remainingQty, SCALE.quantity, INT_DIGITS.quantity);
  if (base === 0n) throw new RangeError('baseline capacity must be positive');
  if (rem > base) throw new RangeError('remaining capacity exceeds the pricing baseline');
  if (rem === 0n) return fromUnits(0n, SCALE.money);
  return fromUnits(divRoundHalfUp(price * rem, base), SCALE.money);
}

/** Unit-price quote for a quantity: round_half_up(unit_price * qty, 2). For Phase 05 booking quotes. */
export function unitQuote({ unitPrice, quantity }) {
  const unit = toUnits(unitPrice, SCALE.unitPrice, INT_DIGITS.unitPrice); // 10^-4
  const qty = toUnits(quantity, SCALE.quantity, INT_DIGITS.quantity); // 10^-3
  // unit * qty is in 10^-7; money is 10^-2 => divide by 10^5 with half-up rounding.
  return fromUnits(divRoundHalfUp(unit * qty, 100_000n), SCALE.money);
}

export const compareUnits = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** Canonical string of a quantity (3 decimals) or money (2 decimals) value, e.g. for responses and hashes. */
export const qty = (v) => fromUnits(toUnits(v, SCALE.quantity, INT_DIGITS.quantity), SCALE.quantity);
export const money = (v) => fromUnits(toUnits(v, SCALE.money, INT_DIGITS.money), SCALE.money);
export const unitPriceStr = (v) => fromUnits(toUnits(v, SCALE.unitPrice, INT_DIGITS.unitPrice), SCALE.unitPrice);
