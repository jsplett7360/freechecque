import { describe, it, expect } from 'vitest';
import fixture from '../fixtures/2026/wage-bracket-rows.json';
import { federalIncomeTax, type W4, type FilingStatus, type PayFrequency, PAY_FREQUENCIES, cmp, rat } from '../../src/engine/index.ts';
import { federal, d } from './load.ts';

const w4 = (filingStatus: FilingStatus, step2Checked = false, extra: Partial<W4> = {}): W4 => ({
  filingStatus,
  step2Checked,
  step3Credits: 0n,
  step4aOtherIncome: 0n,
  step4bDeductions: 0n,
  step4cExtra: 0n,
  ...extra,
});

/*
 * Cross-check against OFFICIAL figures: Pub. 15-T (2026) section 2, Wage Bracket Method Tables
 * (Form W-4 2020 or later). Each table amount is what the percentage method (Worksheet 1A) gives at
 * the row's midpoint wage, rounded to the dollar. Hand check of one row, weekly $485-$495 (mid $490,
 * annual $25,480):
 *   MFJ std    25,480 - 12,900 = 12,580 < 19,300                     -> $0
 *   MFJ box    10% x (25,480 - 16,100) = 938.00 / 52 = 18.04         -> $18
 *   HoH std    10% x (16,880 - 15,550) = 133.00 / 52 = 2.56          -> $3
 *   HoH box    885 + 12% x (25,480 - 20,925) = 1,431.60 / 52 = 27.53 -> $28
 *   Single std 10% x (16,880 - 7,500) = 938.00 / 52 = 18.04          -> $18
 *   Single box 620 + 12% x (25,480 - 14,250) = 1,967.60 / 52 = 37.84 -> $38
 * IRS row: $0 $18 $3 $28 $18 $38. The test below checks every row of the four tables.
 * The daily table is not used: it does not follow the midpoint rule (docs/DATA-UPDATE.md).
 */
describe('Worksheet 1A vs. official 2026 wage-bracket tables (every row, every column)', () => {
  const columns: [FilingStatus, boolean][] = [
    ['mfj', false], ['mfj', true], ['hoh', false], ['hoh', true], ['single_mfs', false], ['single_mfs', true],
  ];
  const rows = fixture.rows as Record<PayFrequency, [number, number, number[]][]>;

  it('fixture covers the four supported frequencies with contiguous rows', () => {
    expect(Object.keys(rows).sort()).toEqual([...PAY_FREQUENCIES].sort());
    for (const f of PAY_FREQUENCIES) {
      const r = rows[f];
      expect(r.length).toBeGreaterThan(150);
      r.forEach((row, i) => i > 0 && expect(row[0]).toBe(r[i - 1]![1]));
    }
  });

  for (const freq of PAY_FREQUENCIES) {
    it(`${freq}: percentage method at each row midpoint equals the IRS table`, () => {
      const mismatches: string[] = [];
      let checked = 0;
      for (const [lo, hi, values] of rows[freq]) {
        const midCents = BigInt(lo + hi) * 50n; // (lo + hi) / 2 dollars, exactly
        columns.forEach(([fs, box], c) => {
          checked++;
          const got = federalIncomeTax(midCents, freq, w4(fs, box), federal).withholding;
          if (got !== BigInt(values[c]!) * 100n) mismatches.push(`${lo}-${hi} ${fs}${box ? ' box' : ''}: table ${values[c]} got ${got}`);
        });
      }
      expect(mismatches).toEqual([]);
      expect(checked).toBeGreaterThan(900);
    });
  }
});

describe('Worksheet 1A by hand (Steps 2-4 of the W-4)', () => {
  it('biweekly $2,000, single, Step 3 $2,000, Step 4(c) $25 -> $104', () => {
    // 1c = 2,000 x 26 = 52,000; 1g = 8,600; 1i = 43,400
    // bracket 19,900-57,900: 2g = 1,240 + 12% x 23,500 = 4,060; 2h = 4,060 / 26 = 156.1538
    // 3b = 2,000 / 26 = 76.9231; 3c = 79.2308; 4b = 79.2308 + 25 = 104.2308 -> $104
    const r = federalIncomeTax(d('2000'), 'biweekly', w4('single_mfs', false, { step3Credits: d('2000'), step4cExtra: d('25') }), federal);
    expect(r.withholding).toBe(d('104'));
    expect(cmp(r.lines!.line1i, rat(d('43400')))).toBe(0);
    expect(cmp(r.lines!.line2g, rat(d('4060')))).toBe(0);
  });

  it('monthly $6,000, MFJ, Step 2 checked, 4(a) $12,000, 4(b) $3,000 -> $749', () => {
    // 1c = 72,000; 1e = 72,000 + 12,000 = 84,000; 1g = 0 (Step 2 checked); 1h = 3,000; 1i = 81,000
    // MFJ checkbox bracket 66,500-121,800: 2g = 5,800 + 22% x 14,500 = 8,990; 2h = 8,990 / 12 = 749.17 -> $749
    const r = federalIncomeTax(d('6000'), 'monthly', w4('mfj', true, { step4aOtherIncome: d('12000'), step4bDeductions: d('3000') }), federal);
    expect(r.withholding).toBe(d('749'));
    expect(r.lines!.table).toBe('step2Checkbox');
  });

  it('monthly $70,000 single (top bracket) -> $21,733', () => {
    // 1i = 840,000 - 8,600 = 831,400 (>= 648,100): 2g = 192,979.25 + 37% x 183,300 = 260,800.25
    // 2h = 260,800.25 / 12 = 21,733.35 -> $21,733
    expect(federalIncomeTax(d('70000'), 'monthly', w4('single_mfs'), federal).withholding).toBe(d('21733'));
  });

  it('adjusted annual wage below zero is floored at 0 (line 1i)', () => {
    // weekly $100: 5,200 - 8,600 < 0 -> 0 -> $0
    const r = federalIncomeTax(d('100'), 'weekly', w4('single_mfs'), federal);
    expect(r.withholding).toBe(0n);
    expect(cmp(r.lines!.line1i, rat(0n))).toBe(0);
  });

  it('credits larger than the tentative amount are floored at 0 (line 3c)', () => {
    // weekly $490 single: 2h = 18.04 (see table check); 3b = 2,000 / 52 = 38.46 -> 3c = 0
    expect(federalIncomeTax(d('490'), 'weekly', w4('single_mfs', false, { step3Credits: d('2000') }), federal).withholding).toBe(0n);
  });

  it('final amount rounds half up to the dollar, including Step 4(c) (documented choice)', () => {
    // weekly $100 single -> 3c = 0; 4b = 4(c) only
    expect(federalIncomeTax(d('100'), 'weekly', w4('single_mfs', false, { step4cExtra: d('10.50') }), federal).withholding).toBe(d('11'));
    expect(federalIncomeTax(d('100'), 'weekly', w4('single_mfs', false, { step4cExtra: d('10.49') }), federal).withholding).toBe(d('10'));
  });

  it('exempt W-4: no federal income tax withheld (Pub. 15-T, "Exemption from withholding")', () => {
    const r = federalIncomeTax(d('5000'), 'weekly', w4('single_mfs', false, { exempt: true }), federal);
    expect(r).toEqual({ withholding: 0n, exempt: true, lines: null });
  });

  it('rejects negative inputs', () => {
    expect(() => federalIncomeTax(-1n, 'weekly', w4('mfj'), federal)).toThrow(RangeError);
    expect(() => federalIncomeTax(0n, 'weekly', w4('mfj', false, { step3Credits: -1n }), federal)).toThrow(RangeError);
  });
});
