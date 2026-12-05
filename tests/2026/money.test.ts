import { describe, it, expect } from 'vitest';
import { parseDecimal, dollarsToCents, rat, roundHalfUp, roundToCent, roundToDollar, formatCents, cmp, div } from '../../src/engine/index.ts';

describe('money helpers (exact, no floats)', () => {
  it('parses decimal strings exactly', () => {
    expect(parseDecimal('37.5')).toEqual(rat(75n, 2n));
    expect(parseDecimal('0.062')).toEqual(rat(31n, 500n));
    expect(cmp(parseDecimal('0.0145'), rat(145n, 10000n))).toBe(0);
    expect(() => parseDecimal('1e3')).toThrow();
    expect(() => parseDecimal('1,000')).toThrow();
    expect(() => parseDecimal(' 5')).toThrow();
  });

  it('converts dollar strings to cents and rejects sub-cent amounts', () => {
    expect(dollarsToCents('206583.50')).toBe(20658350n);
    expect(dollarsToCents('96489.63')).toBe(9648963n);
    expect(dollarsToCents('7')).toBe(700n);
    expect(() => dollarsToCents('1.005')).toThrow();
  });

  it('rounds half up (half away from zero)', () => {
    expect(roundHalfUp(rat(5n, 2n))).toBe(3n);
    expect(roundHalfUp(rat(249n, 100n))).toBe(2n);
    expect(roundHalfUp(rat(-5n, 2n))).toBe(-3n);
    expect(roundToCent(rat(2877n, 100n) /* 28.77 cents */)).toBe(29n);
  });

  it('rounds to the whole dollar per Pub. 15-T: $2.30 -> $2, $2.50 -> $3 (the publication\'s own examples)', () => {
    expect(roundToDollar(rat(230n))).toBe(200n);
    expect(roundToDollar(rat(250n))).toBe(300n);
    expect(roundToDollar(rat(249n))).toBe(200n);
    expect(roundToDollar(div(rat(405999n), rat(26n)))).toBe(15600n); // 156.153... -> 156
  });

  it('formats cents', () => {
    expect(formatCents(123456n)).toBe('1234.56');
    expect(formatCents(-5n)).toBe('-0.05');
  });
});
