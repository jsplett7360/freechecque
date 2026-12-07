import { formatCents, type Cents, type Rat } from '../engine/index.ts';

/** $1,234.56 */
export function usd(c: Cents): string {
  const s = formatCents(c);
  const neg = s.startsWith('-');
  const [whole, frac] = (neg ? s.slice(1) : s).split('.') as [string, string];
  return `${neg ? '-' : ''}$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
}

/**
 * An exact cents-per-hour rate (display only; the engine keeps it exact). Whole cents show as $25.70;
 * a rate with a fraction of a cent shows up to 4 decimals ($25.695) so hours x rate matches the pay line.
 */
export function usdRate(r: Rat): string {
  if (r.n % r.d === 0n) return usd(r.n / r.d);
  const scaled = (r.n * 100n * 2n + r.d) / (2n * r.d); // hundredths of a cent, half up
  const dollars = scaled / 10000n;
  const frac = (scaled % 10000n).toString().padStart(4, '0').replace(/0+$/, '');
  return `$${dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac.padEnd(2, '0')}`;
}

/** Exact decimal hours, e.g. 37.5 */
export function hours(r: Rat): string {
  const whole = r.n / r.d;
  const rem = r.n % r.d;
  if (rem === 0n) return whole.toString();
  const hundredths = (rem * 100n + r.d / 2n) / r.d;
  return `${whole}.${hundredths.toString().padStart(2, '0')}`.replace(/0$/, '');
}

/** A 0-1 rate as a percent, e.g. 0.062 -> "6.2%" (display only). */
export function percent(r: Rat): string {
  const x = (r.n * 1000000n) / r.d; // ten-thousandths of a percent (exact for the IRS and NY rates)
  const s = (Number(x) / 10000).toString();
  return `${s}%`;
}

/** 2026-10-09 -> Oct 9, 2026 (no time zone shifts). */
export function dateText(iso: string): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[m - 1]} ${d}, ${y}`;
}
