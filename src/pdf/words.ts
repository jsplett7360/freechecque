/**
 * Check amount in words, from the same cents value as the number box, so the two always agree.
 * 104917n -> "One thousand forty-nine and 17/100"
 */
import type { Cents } from '../engine/index.ts';

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES: [bigint, string][] = [
  [1_000_000_000n, 'billion'],
  [1_000_000n, 'million'],
  [1_000n, 'thousand'],
];

function under1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} hundred`);
    n %= 100;
  }
  if (n >= 20) {
    parts.push(n % 10 ? `${TENS[Math.floor(n / 10)]}-${ONES[n % 10]}` : TENS[Math.floor(n / 10)]!);
  } else if (n > 0) {
    parts.push(ONES[n]!);
  }
  return parts.join(' ');
}

/** Whole dollars in words, lower case: 1049n -> "one thousand forty-nine". */
export function dollarsInWords(dollars: bigint): string {
  if (dollars < 0n) throw new RangeError('amount cannot be negative');
  if (dollars >= 1_000_000_000_000n) throw new RangeError('amount too large');
  if (dollars === 0n) return 'zero';
  const parts: string[] = [];
  let rest = dollars;
  for (const [size, name] of SCALES) {
    if (rest >= size) {
      parts.push(`${under1000(Number(rest / size))} ${name}`);
      rest %= size;
    }
  }
  if (rest > 0n) parts.push(under1000(Number(rest)));
  return parts.join(' ');
}

/** "One thousand forty-nine and 17/100" (the check adds "DOLLARS" after the line). */
export function amountInWords(cents: Cents): string {
  if (cents < 0n) throw new RangeError('amount cannot be negative');
  const w = dollarsInWords(cents / 100n);
  const c = (cents % 100n).toString().padStart(2, '0');
  return `${w.charAt(0).toUpperCase()}${w.slice(1)} and ${c}/100`;
}

/** The number box: "$**1,049.17" (stars stop anyone writing extra digits in front). */
export function amountForBox(cents: Cents): string {
  const whole = (cents / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `$**${whole}.${(cents % 100n).toString().padStart(2, '0')}`;
}
