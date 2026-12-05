import { describe, expect, it } from 'vitest';
import { usd, usdRate, hours, percent, dateText } from '../../src/ui/format.ts';
import { rat } from '../../src/engine/index.ts';

describe('display formatting', () => {
  it('money and rates', () => {
    expect(usd(123456n)).toBe('$1,234.56');
    expect(usd(5n)).toBe('$0.05');
    expect(usdRate(rat(1948n))).toBe('$19.48');
    expect(usdRate(rat(51390n, 20n))).toBe('$25.695'); // 1.5 x 17.13 = 25.695
    expect(usdRate(rat(1000n, 3n))).toBe('$3.3333');
  });
  it('hours, percent, dates', () => {
    expect(hours(rat(77n, 2n))).toBe('38.5');
    expect(hours(rat(40n))).toBe('40');
    expect(percent(rat(62n, 1000n))).toBe('6.2%');
    expect(percent(rat(145n, 10000n))).toBe('1.45%');
    expect(dateText('2026-09-30')).toBe('Sep 30, 2026');
  });
});
