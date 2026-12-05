/**
 * Exact money math. No floating point anywhere in the engine.
 *
 * - `Cents` is an integer number of US cents (bigint).
 * - `Rat` is an exact fraction (bigint numerator / positive bigint denominator), used for
 *   rates, hours and intermediate money values (in cents) before a documented rounding step.
 * - Numbers enter the engine only as decimal strings ("19300.00", "0.062", "37.5") or bigints.
 */

export type Cents = bigint;

export interface Rat {
  readonly n: bigint;
  readonly d: bigint; // always > 0, fraction always reduced
}

function gcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

export function rat(n: bigint, d: bigint = 1n): Rat {
  if (d === 0n) throw new RangeError('Division by zero');
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}

export const ZERO: Rat = rat(0n);
export const ONE: Rat = rat(1n);

export const add = (a: Rat, b: Rat): Rat => rat(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Rat, b: Rat): Rat => rat(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Rat, b: Rat): Rat => rat(a.n * b.n, a.d * b.d);
export const div = (a: Rat, b: Rat): Rat => {
  if (b.n === 0n) throw new RangeError('Division by zero');
  return rat(a.n * b.d, a.d * b.n);
};
export const cmp = (a: Rat, b: Rat): -1 | 0 | 1 => {
  const x = a.n * b.d - b.n * a.d;
  return x < 0n ? -1 : x > 0n ? 1 : 0;
};
export const min = (a: Rat, b: Rat): Rat => (cmp(a, b) <= 0 ? a : b);
export const max = (a: Rat, b: Rat): Rat => (cmp(a, b) >= 0 ? a : b);
export const isNegative = (a: Rat): boolean => a.n < 0n;

/** Cents (bigint) as a Rat in cents. */
export const fromCents = (c: Cents): Rat => rat(c);

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/** Parse a plain decimal string exactly ("37.5" -> 75/2). Rejects exponents, commas, spaces. */
export function parseDecimal(s: string): Rat {
  const m = DECIMAL.exec(s);
  if (!m) throw new RangeError(`Not a plain decimal number: "${s}"`);
  const [, sign, whole, frac = ''] = m;
  const n = BigInt(whole + frac) * (sign === '-' ? -1n : 1n);
  return rat(n, 10n ** BigInt(frac.length));
}

/** Parse a dollar string with at most 2 decimals into exact cents ("206583.50" -> 20658350n). */
export function dollarsToCents(s: string): Cents {
  const m = DECIMAL.exec(s);
  if (!m) throw new RangeError(`Not a dollar amount: "${s}"`);
  if ((m[3] ?? '').length > 2) throw new RangeError(`More than 2 decimals in dollar amount: "${s}"`);
  const r = mul(parseDecimal(s), rat(100n));
  return r.n; // denominator is 1 by construction
}

/** Round a Rat to the nearest integer, halves away from zero (half up for positive values). */
export function roundHalfUp(r: Rat): bigint {
  const neg = r.n < 0n;
  const n = neg ? -r.n : r.n;
  const q = (2n * n + r.d) / (2n * r.d);
  return neg ? -q : q;
}

/** A money value already in cents -> nearest cent, half up. */
export const roundToCent = (centsValue: Rat): Cents => roundHalfUp(centsValue);

/** A money value in cents -> nearest whole dollar (returned in cents), half up. Pub. 15-T "Rounding". */
export const roundToDollar = (centsValue: Rat): Cents => roundHalfUp(div(centsValue, rat(100n))) * 100n;

/** Format cents as a plain dollar string, e.g. -1234n -> "-12.34". For tests, logs of non-personal values, and PDFs. */
export function formatCents(c: Cents): string {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? '-' : ''}${a / 100n}.${(a % 100n).toString().padStart(2, '0')}`;
}
