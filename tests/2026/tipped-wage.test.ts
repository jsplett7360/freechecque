import { describe, it, expect } from 'vitest';
import { tippedWorkweek, cmp, rat } from '../../src/engine/index.ts';
import { tipped, d } from './load.ts';

/*
 * Rules from DOL Fact Sheet #15 (data/2026/federal-tipped-wage.json): minimum wage $7.25, cash wage
 * at least $2.13, tip credit at most $5.12, employer makes up any shortfall each workweek, overtime
 * based on the full minimum wage, tip credit for an OT hour = straight-time hour. DOL publishes no
 * numeric example, so each case below is worked by hand from those rules. Overtime after 40 hours,
 * x1.5 (FLSA sec. 7 as quoted in Pub. 15-T 2026).
 */
describe('federal tipped workweek', () => {
  it('40 h at $2.13 with $300 tips: tip credit $204.80 covered, no make-up', () => {
    // credit/h = min(5.12, 7.25 - 2.13) = 5.12; claimed 5.12 x 40 = 204.80 <= 300
    // cash 2.13 x 40 = 85.20
    const r = tippedWorkweek({ hoursWorked: '40', cashRatePerHour: d('2.13'), tipsReceived: d('300') }, tipped);
    expect(r).toMatchObject({ tipCreditPerHour: d('5.12'), tipCreditClaimed: d('204.80'), makeUpPay: 0n, regularRatePay: d('85.20'), overtimePay: 0n, employerPaid: d('85.20') });
    expect(cmp(r.regularRate, rat(d('7.25')))).toBe(0);
  });

  it('40 h at $2.13 with $150 tips: employer makes up $54.80', () => {
    // 204.80 - 150 = 54.80; check: 85.20 + 54.80 + 150 = 290.00 = 40 x 7.25
    const r = tippedWorkweek({ hoursWorked: '40', cashRatePerHour: d('2.13'), tipsReceived: d('150') }, tipped);
    expect(r).toMatchObject({ makeUpPay: d('54.80'), tipCreditTaken: d('150'), employerPaid: d('140.00') });
    expect(r.warnings).toContain('tip-credit-make-up-paid');
  });

  it('45 h at $2.13 with $400 tips: overtime $5.755/h -> $28.78', () => {
    // regular rate = 7.25 (full minimum wage); OT hour = 1.5 x 7.25 - 5.12 = 5.755 (= 2.13 + 0.5 x 7.25)
    // OT pay 5 x 5.755 = 28.775 -> 28.78; claimed 5.12 x 45 = 230.40
    // check: 85.20 + 28.775 + 230.40 = 344.375 = 40 x 7.25 + 5 x 10.875
    const r = tippedWorkweek({ hoursWorked: '45', cashRatePerHour: d('2.13'), tipsReceived: d('400') }, tipped);
    expect(cmp(r.overtimeRatePerHour, rat(5755n, 10n))).toBe(0);
    expect(r).toMatchObject({ regularRatePay: d('85.20'), overtimePay: d('28.78'), tipCreditClaimed: d('230.40'), makeUpPay: 0n, employerPaid: d('113.98') });
  });

  it('45 h at $4.00 cash: tip credit $3.25, OT $7.625/h -> $38.13', () => {
    // credit/h = 7.25 - 4.00 = 3.25; regular rate 7.25; OT hour = 4.00 + 3.625 = 7.625 (= 1.5 x 7.25 - 3.25)
    // OT 5 x 7.625 = 38.125 -> 38.13; regular 4.00 x 40 = 160.00
    const r = tippedWorkweek({ hoursWorked: '45', cashRatePerHour: d('4.00'), tipsReceived: d('400') }, tipped);
    expect(r).toMatchObject({ tipCreditPerHour: d('3.25'), regularRatePay: d('160.00'), overtimePay: d('38.13'), tipCreditClaimed: d('146.25') });
  });

  it('non-tipped $15/h, 45 h: no tip credit, OT $22.50/h', () => {
    // 15 x 40 = 600.00; OT 5 x 22.50 = 112.50
    const r = tippedWorkweek({ hoursWorked: '45', cashRatePerHour: d('15'), tipsReceived: 0n }, tipped);
    expect(r).toMatchObject({ tipCreditPerHour: 0n, regularRatePay: d('600.00'), overtimePay: d('112.50'), makeUpPay: 0n, employerPaid: d('712.50') });
  });

  it('service charges are wages and raise the regular rate', () => {
    // 45 h at 2.13, $90 service charges, $400 tips
    // straight-time comp = 7.25 x 45 + 90 = 416.25; regular rate = 416.25 / 45 = 9.25
    // OT hour = 2.13 + 0.5 x 9.25 = 6.755; OT pay 5 x 6.755 = 33.775 -> 33.78
    // check: total = 416.25 + 0.5 x 9.25 x 5 = 439.375; minus tip credit 230.40 = 208.975 employer-paid
    const r = tippedWorkweek({ hoursWorked: '45', cashRatePerHour: d('2.13'), tipsReceived: d('400'), serviceCharges: d('90') }, tipped);
    expect(cmp(r.regularRate, rat(d('9.25')))).toBe(0);
    expect(r).toMatchObject({ overtimePay: d('33.78'), serviceCharges: d('90'), employerPaid: d('208.98') });
  });

  it('cash rate below $2.13: employer pays the gap to the minimum and is warned', () => {
    // $2.00 cash: credit capped at 5.12, 2.00 + 5.12 = 7.12 -> shortfall 0.13/h x 40 = 5.20
    const r = tippedWorkweek({ hoursWorked: '40', cashRatePerHour: d('2.00'), tipsReceived: d('300') }, tipped);
    expect(r).toMatchObject({ regularRatePay: d('80.00'), minimumWageShortfall: d('5.20'), employerPaid: d('85.20') });
    expect(r.warnings).toContain('cash-wage-below-tipped-minimum');
  });

  it('"more than $30 a month" tipped-employee test', () => {
    const base = { hoursWorked: '10', cashRatePerHour: d('2.13'), tipsReceived: d('30') };
    expect(tippedWorkweek({ ...base, tipsInCalendarMonth: d('30.00') }, tipped).warnings).toContain('not-tipped-employee-this-month');
    expect(tippedWorkweek({ ...base, tipsInCalendarMonth: d('30.01') }, tipped).warnings).not.toContain('not-tipped-employee-this-month');
  });

  it('fractional hours: 37.25 h at $2.13 -> $79.34, credit $190.72', () => {
    // 2.13 x 37.25 = 79.3425 -> 79.34; 5.12 x 37.25 = 190.72
    const r = tippedWorkweek({ hoursWorked: '37.25', cashRatePerHour: d('2.13'), tipsReceived: d('200') }, tipped);
    expect(r).toMatchObject({ regularRatePay: d('79.34'), tipCreditClaimed: d('190.72'), overtimePay: 0n });
  });

  it('zero hours and bad input', () => {
    expect(tippedWorkweek({ hoursWorked: '0', cashRatePerHour: d('2.13'), tipsReceived: 0n }, tipped).employerPaid).toBe(0n);
    expect(() => tippedWorkweek({ hoursWorked: '-1', cashRatePerHour: d('2.13'), tipsReceived: 0n }, tipped)).toThrow(RangeError);
    expect(() => tippedWorkweek({ hoursWorked: '4O', cashRatePerHour: d('2.13'), tipsReceived: 0n }, tipped)).toThrow(RangeError);
  });
});

describe('cash wage below the tipped minimum, with overtime (fix 2026-12-05)', () => {
  it('the shortfall for overtime hours is counted once, in the overtime rate', () => {
    // $2.00 cash, 45 h: credit 5.12, shortfall 7.25 - 7.12 = 0.13/h, regular rate R = 7.25
    // straight 40 x 2.00 = 80.00; shortfall 40 x 0.13 = 5.20 (straight hours only)
    // OT rate 2.00 + 0.13 + 0.5 x 7.25 = 5.755; 5 x 5.755 = 28.775 -> 28.78
    // Check (FS #15): 40 x 7.25 + 5 x 1.5 x 7.25 = 344.375; minus tip credit 45 x 5.12 = 230.40 -> 113.975
    const r = tippedWorkweek({ hoursWorked: '45', cashRatePerHour: d('2.00'), tipsReceived: d('300') }, tipped);
    expect(r.regularRatePay).toBe(d('80.00'));
    expect(r.minimumWageShortfall).toBe(d('5.20'));
    expect(r.overtimePay).toBe(d('28.78'));
    expect(r.employerPaid).toBe(d('113.98'));
  });
});
