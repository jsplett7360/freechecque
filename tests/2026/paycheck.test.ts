import { describe, it, expect } from 'vitest';
import { paycheck, parseTippedWageData, type W4 } from '../../src/engine/index.ts';
import { federal, tipped, rawTipped, d } from './load.ts';

const single: W4 = { filingStatus: 'single_mfs', step2Checked: false, step3Credits: 0n, step4aOtherIncome: 0n, step4bDeductions: 0n, step4cExtra: 0n };

describe('paycheck (federal)', () => {
  it('non-tipped cook: weekly 40 h at $15, single', () => {
    // wages 600.00. FIT: 600 x 52 = 31,200 - 8,600 = 22,600; 1,240 + 12% x 2,700 = 1,564 / 52 = 30.08 -> $30
    // SS 600 x 6.2% = 37.20; Medicare 600 x 1.45% = 8.70; net 600 - 30 - 37.20 - 8.70 = 524.10
    const r = paycheck({ frequency: 'weekly', w4: single, ytdWagesBefore: 0n, workweeks: [{ hoursWorked: '40', cashRatePerHour: d('15'), tipsReceived: 0n }], tips: { alreadyReceived: 0n, paidOnThisCheck: 0n } }, federal, tipped);
    expect(r.taxesWithheld).toEqual({ federalIncomeTax: d('30'), socialSecurity: d('37.20'), medicare: d('8.70'), additionalMedicare: 0n });
    expect(r.netPay).toBe(d('524.10'));
    expect(r.earnings).toEqual([{ code: 'regular', amount: d('600.00') }]);
    expect(r.warnings).toEqual([]);
  });

  it('server with big cash tips: ordering rule leaves Medicare and income tax uncollected', () => {
    // 30 h at 2.13 = 63.90 employer wages; $900 cash tips already received; gross 963.90
    // FIT on wages alone: 63.90 x 52 = 3,322.80 < 8,600 -> 0
    // FIT on all: 963.90 x 52 = 50,122.80 - 8,600 = 41,522.80; 1,240 + 12% x 21,622.80 = 3,834.736 / 52 = 73.74 -> $74 (all on tips)
    // SS: wages 63.90 x 6.2% = 3.9618 -> 3.96; all 963.90 x 6.2% = 59.7618 -> 59.76; tips part 55.80
    // Medicare: wages 0.92655 -> 0.93; all 13.97655 -> 13.98; tips part 13.05
    // Funds 63.90: (1) wages: SS 3.96 + Med 0.93 -> 59.01 left; (2) SS on tips 55.80 -> 3.21 left;
    //   Medicare on tips: 3.21 of 13.05 -> 9.84 uncollected (box 12 B); (3) FIT on tips: 0 of 74
    const r = paycheck({ frequency: 'weekly', w4: single, ytdWagesBefore: 0n, workweeks: [{ hoursWorked: '30', cashRatePerHour: d('2.13'), tipsReceived: d('900') }], tips: { alreadyReceived: d('900'), paidOnThisCheck: 0n } }, federal, tipped);
    expect(r.grossWages).toBe(d('963.90'));
    expect(r.taxesDue).toEqual({ federalIncomeTax: d('74'), socialSecurity: d('59.76'), medicare: d('13.98'), additionalMedicare: 0n });
    expect(r.taxesWithheld).toEqual({ federalIncomeTax: 0n, socialSecurity: d('59.76'), medicare: d('4.14'), additionalMedicare: 0n });
    expect(r.uncollected).toMatchObject({ w2Box12CodeA: 0n, w2Box12CodeB: d('9.84'), federalIncomeTax: d('74') });
    expect(r.netPay).toBe(0n);
    expect(r.warnings).toContain('uncollected-taxes-on-tips');
  });

  it('charged tips paid on the check fund the withholding (default) or not (flag off)', () => {
    // Same server, tips split $300 cash already received + $600 charged tips on this check.
    // Taxes due are unchanged (gross 963.90): FIT 74 + SS 59.76 + Medicare 13.98 = 147.74.
    // Default: funds 663.90 cover all; net = 63.90 + 600 - 147.74 = 516.16
    const input = { frequency: 'weekly' as const, w4: single, ytdWagesBefore: 0n, workweeks: [{ hoursWorked: '30', cashRatePerHour: d('2.13'), tipsReceived: d('900') }], tips: { alreadyReceived: d('300'), paidOnThisCheck: d('600') } };
    const a = paycheck(input, federal, tipped);
    expect(a.netPay).toBe(d('516.16'));
    expect(a.uncollected.w2Box12CodeB).toBe(0n);
    expect(a.earnings.map((e) => e.code)).toEqual(['regular', 'tips-received', 'tips-on-check']);
    // Flag off: only 63.90 available -> same split as the previous test; net = 663.90 - 63.90 = 600.00
    const b = paycheck({ ...input, withholdFromTipsPaidOnCheck: false }, federal, tipped);
    expect(b.netPay).toBe(d('600.00'));
    expect(b.uncollected.w2Box12CodeB).toBe(d('9.84'));
  });

  it('salaried manager crossing the SS wage base mid-check (biweekly, MFJ)', () => {
    // $2,000 salary, YTD $184,000. SS on 500 = 31.00; Medicare 2,000 x 1.45% = 29.00; YTD 186,000 < 200,000
    // FIT: 2,000 x 26 = 52,000 - 12,900 = 39,100; 10% x (39,100 - 19,300) = 1,980 / 26 = 76.15 -> $76
    // net 2,000 - 76 - 31 - 29 = 1,864.00
    const r = paycheck({ frequency: 'biweekly', w4: { ...single, filingStatus: 'mfj' }, ytdWagesBefore: d('184000'), workweeks: [], otherWages: d('2000'), tips: { alreadyReceived: 0n, paidOnThisCheck: 0n } }, federal, tipped);
    expect(r.taxesWithheld).toEqual({ federalIncomeTax: d('76'), socialSecurity: d('31.00'), medicare: d('29.00'), additionalMedicare: 0n });
    expect(r.netPay).toBe(d('1864.00'));
  });

  it('warns when workweek tips do not match the reported tips', () => {
    const r = paycheck({ frequency: 'weekly', w4: single, ytdWagesBefore: 0n, workweeks: [{ hoursWorked: '20', cashRatePerHour: d('2.13'), tipsReceived: d('100') }], tips: { alreadyReceived: 0n, paidOnThisCheck: 0n } }, federal, tipped);
    expect(r.warnings).toContain('workweek-tips-differ-from-reported-tips');
  });

  it('refuses data files from different tax years', () => {
    const t = rawTipped();
    t.taxYear = 2027;
    expect(() => paycheck({ frequency: 'weekly', w4: single, ytdWagesBefore: 0n, workweeks: [], tips: { alreadyReceived: 0n, paidOnThisCheck: 0n } }, federal, parseTippedWageData(t))).toThrow(/Tax year mismatch/);
  });
});
