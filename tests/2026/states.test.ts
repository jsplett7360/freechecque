/**
 * State rules (data/2026/states/*.json) combined with the federal floor (state.ts), and the workweek
 * pay that results. Every expectation is worked by hand from the sources named in each data file:
 *  FL: FloridaCommerce ($15.00 from Sept 30, 2026), Fla. Const. Art. X s.24 ($14.00 before), DOL tipped
 *      table (tip credit $3.02, cash $11.98, more than $30/month)
 *  TX: Tex. Labor Code 62.051/62.052 (federal amounts; "more than $20 a month in tips"), DOL tipped table
 *  TN: DOL state table (no state law; federal $7.25), DOL tipped table ($5.12 / $2.13 / more than $30)
 *  NV: DOL state table ($12.00; premium pay over 8 hours a day for employees earning less than 1.5x the
 *      minimum wage), DOL tipped table (full state minimum wage before tips)
 *  WA: L&I ($17.13 from Jan 1, 2026; tips and service charges may not count toward minimum wage; weekly
 *      overtime only)
 * Federal side: DOL Fact Sheet #15 ($7.25, $2.13, $5.12, more than $30), FLSA 1.5x over 40 hours.
 * Overtime for a tip-credit employee (FS #15): cash rate + (1.5 - 1) x full minimum wage
 *   = 1.5 x minimum wage - tip credit.
 */
import { describe, expect, it } from 'vitest';
import {
  DataFileError,
  effectiveWageRules,
  parseStateData,
  paycheck,
  rat,
  tippedWorkweek,
  wagePeriodOn,
  workweekRules,
  type PaycheckInput,
} from '../../src/engine/index.ts';
import { d, federal, rawState, states, tipped } from './load.ts';

const { FL, NV, TN, TX, WA } = states;

describe('state data files', () => {
  it('all five load, carry sources and say "no state income tax"', () => {
    for (const s of [FL, NV, TN, TX, WA]) {
      expect(s.taxYear).toBe(2026);
      expect(s.sourceUrl).toMatch(/^https:\/\//);
      expect(s.retrievedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(s.incomeTax.type).toBe('none');
      expect(s.sources[s.incomeTax.src]?.url).toMatch(/^https:\/\//);
    }
  });

  it('spot-check values against the sources', () => {
    expect(FL.wagePeriods.map((p) => [p.from, p.to, p.minimumWage, p.minimumCashWageTipped, p.maximumTipCredit])).toEqual([
      ['2026-01-01', '2026-09-29', d('14.00'), d('10.98'), d('3.02')],
      ['2026-09-30', '2026-12-31', d('15.00'), d('11.98'), d('3.02')],
    ]);
    expect(TX.wagePeriods[0]!.minimumWage).toBe(d('7.25'));
    expect(TX.tippedEmployeeMonthlyTipsMoreThan).toBe(d('20.00'));
    expect(TN.wagePeriods[0]!.maximumTipCredit).toBe(d('5.12'));
    expect(NV.wagePeriods[0]!.minimumWage).toBe(d('12.00'));
    expect(NV.wagePeriods[0]!.maximumTipCredit).toBe(0n);
    expect(NV.overtime.daily?.afterHoursPerDay).toEqual(rat(8n));
    expect(WA.wagePeriods[0]!.minimumWage).toBe(d('17.13'));
    expect(WA.wagePeriods[0]!.maximumTipCredit).toBe(0n);
    expect(WA.overtime.daily).toBeNull();
  });

  it('Washington lists the deductions this tool does not calculate, and city minimum wages', () => {
    expect(WA.notIncluded.map((n) => n.label)).toEqual([
      'Paid Family and Medical Leave premium',
      'WA Cares premium',
        "Workers' compensation employee share",
    ]);
    expect(WA.localMinimumWages?.note).toMatch(/Seattle/);
  });

  it('rejects bad files', () => {
    const bad = (mutate: (o: Record<string, any>) => void, msg: RegExp): void => {
      const o = rawState('FL');
      mutate(o);
      expect(() => parseStateData(o, 'FL.json')).toThrow(DataFileError);
      expect(() => parseStateData(o, 'FL.json')).toThrow(msg);
    };
    bad((o) => (o.wagePeriods[1].from = '2026-10-01'), /start the day after/);
    bad((o) => (o.wagePeriods[1].to = '2026-12-30'), /end on December 31/);
    bad((o) => (o.wagePeriods[0].minimumCashWageTipped = '10.99'), /must equal minimumWage/);
    bad((o) => (o.wagePeriods[0].src = 'nope'), /not listed in sources/);
    bad((o) => (o.tippedEmployeeMonthlyTipsMoreThan = null), /must be set when the state allows a tip credit/);
    bad((o) => (o.incomeTax.type = 'flat'), /must be "none"/);
    bad((o) => (o.incomeTax.type = 'ny'), /must be "none"/);
    bad((o) => (o.ny = {}), /only New York/);
    bad((o) => (o.state = 'ZZ'), /not supported/);
  });
});

describe('federal + state rules (better for the employee wins)', () => {
  it('Florida before and after Sept 30, 2026', () => {
    const aug = effectiveWageRules(tipped, FL, '2026-08-14');
    // max(7.25, 14.00) = 14.00; min(5.12, 3.02) = 3.02; cash 14.00 - 3.02 = 10.98
    expect([aug.minimumWage, aug.maximumTipCredit, aug.minimumCashWageTipped]).toEqual([d('14.00'), d('3.02'), d('10.98')]);
    const oct = effectiveWageRules(tipped, FL, '2026-10-09');
    expect([oct.minimumWage, oct.maximumTipCredit, oct.minimumCashWageTipped]).toEqual([d('15.00'), d('3.02'), d('11.98')]);
    expect(wagePeriodOn(FL, '2026-09-29').minimumWage).toBe(d('14.00'));
    expect(wagePeriodOn(FL, '2026-09-30').minimumWage).toBe(d('15.00'));
  });

  it('Texas and Tennessee equal the federal rules; Texas $20 test loses to the federal $30', () => {
    for (const s of [TX, TN]) {
      const r = effectiveWageRules(tipped, s, '2026-06-05');
      expect([r.minimumWage, r.maximumTipCredit, r.minimumCashWageTipped]).toEqual([tipped.minimumWage, tipped.maximumTipCredit, tipped.minimumCashWageTipped]);
      // max(30.00 federal, 20.00 TX / 30.00 TN) = 30.00
      expect(r.tippedEmployeeMonthlyTipsMoreThan).toBe(d('30.00'));
    }
  });

  it('Nevada and Washington allow no tip credit; Nevada daily overtime applies below 1.5 x $12.00 = $18.00', () => {
    const nv = effectiveWageRules(tipped, NV, '2026-06-05');
    expect([nv.minimumWage, nv.maximumTipCredit, nv.minimumCashWageTipped]).toEqual([d('12.00'), 0n, d('12.00')]);
    expect(nv.dailyOvertime?.appliesBelowRatePerHour).toBe(d('18.00'));
    const wa = effectiveWageRules(tipped, WA, '2026-06-05');
    expect([wa.minimumWage, wa.maximumTipCredit, wa.minimumCashWageTipped]).toEqual([d('17.13'), 0n, d('17.13')]);
    expect(wa.dailyOvertime).toBeNull();
  });

  it('a workweek crossing Florida Sept 30 uses the higher rate for the whole week', () => {
    // Week ending Fri 2026-10-02 runs Sat 9/26 - Fri 10/2: crosses the change.
    const span = workweekRules(tipped, FL, '2026-10-02');
    expect(span.spansRateChange).toBe(true);
    expect(span.rules.minimumWage).toBe(d('15.00'));
    // Week ending Tue 2026-09-29 runs 9/23 - 9/29: all at $14.00.
    const before = workweekRules(tipped, FL, '2026-09-29');
    expect(before.spansRateChange).toBe(false);
    expect(before.rules.minimumWage).toBe(d('14.00'));
    // Week ending 2026-01-02 starts in 2025: uses the first 2026 period, no "span" warning.
    expect(workweekRules(tipped, FL, '2026-01-02').spansRateChange).toBe(false);
  });

  it('dates after the data year are refused', () => {
    expect(() => effectiveWageRules(tipped, FL, '2027-01-08')).toThrow(/newer data file/);
  });
});

describe('workweek pay under state rules', () => {
  it('FL server, October: $11.98 cash, 45 h, tips cover the credit', () => {
    const r = tippedWorkweek({ hoursWorked: '45', cashRatePerHour: d('11.98'), tipsReceived: d('400') }, effectiveWageRules(tipped, FL, '2026-10-09'));
    // straight 40 x 11.98 = 479.20; OT rate 11.98 + 0.5 x 15.00 = 19.48 (= 1.5 x 15.00 - 3.02); 5 x 19.48 = 97.40
    expect(r.regularRatePay).toBe(d('479.20'));
    expect(r.overtimeRatePerHour).toEqual(rat(1948n));
    expect(r.overtimePay).toBe(d('97.40'));
    // tip credit 3.02 x 45 = 135.90 <= 400 tips: no make-up
    expect(r.tipCreditClaimed).toBe(d('135.90'));
    expect(r.makeUpPay).toBe(0n);
    expect(r.warnings).toEqual([]);
  });

  it('FL server, August: $10.98 cash, OT rate 10.98 + 0.5 x 14.00 = 17.98', () => {
    const r = tippedWorkweek({ hoursWorked: '45', cashRatePerHour: d('10.98'), tipsReceived: d('400') }, effectiveWageRules(tipped, FL, '2026-08-14'));
    expect(r.overtimeRatePerHour).toEqual(rat(1798n));
    expect(r.overtimePay).toBe(d('89.90')); // 5 x 17.98
  });

  it('FL server short on tips: make-up pay', () => {
    // 40 h x 3.02 = 120.80 credit claimed; tips 100.00 -> employer makes up 20.80
    const r = tippedWorkweek({ hoursWorked: '40', cashRatePerHour: d('11.98'), tipsReceived: d('100') }, effectiveWageRules(tipped, FL, '2026-10-09'));
    expect(r.makeUpPay).toBe(d('20.80'));
    expect(r.warnings).toContain('tip-credit-make-up-paid');
  });

  it('FL week crossing Sept 30 at the old $10.98 cash wage: $1.00/h shortfall', () => {
    // Rules $15.00 / 3.02: 10.98 + 3.02 = 14.00 -> shortfall 1.00/h x 40 = 40.00
    const r = tippedWorkweek({ hoursWorked: '40', cashRatePerHour: d('10.98'), tipsReceived: d('400') }, workweekRules(tipped, FL, '2026-10-02').rules);
    expect(r.minimumWageShortfall).toBe(d('40.00'));
    expect(r.warnings).toContain('cash-wage-below-tipped-minimum');
  });

  it('TX: $25 tips in the month fails the federal "more than $30" test', () => {
    const r = tippedWorkweek(
      { hoursWorked: '20', cashRatePerHour: d('2.13'), tipsReceived: d('25'), tipsInCalendarMonth: d('25') },
      effectiveWageRules(tipped, TX, '2026-06-05'),
    );
    expect(r.warnings).toContain('not-tipped-employee-this-month');
  });

  it('WA server: $17.13 cash, tips do not reduce wages; OT 1.5 x 17.13 = 25.695/h', () => {
    const rules = effectiveWageRules(tipped, WA, '2026-06-05');
    const r = tippedWorkweek({ hoursWorked: '45', cashRatePerHour: d('17.13'), tipsReceived: d('500') }, rules);
    expect(r.tipCreditPerHour).toBe(0n);
    expect(r.regularRatePay).toBe(d('685.20')); // 40 x 17.13
    expect(r.overtimePay).toBe(d('128.48')); // 5 x 25.695 = 128.475 -> half up 128.48
    expect(r.makeUpPay).toBe(0n);
  });

  it('WA: $15.00 hourly is below the state minimum: $2.13/h shortfall and a warning', () => {
    const r = tippedWorkweek({ hoursWorked: '40', cashRatePerHour: d('15.00'), tipsReceived: 0n }, effectiveWageRules(tipped, WA, '2026-06-05'));
    expect(r.minimumWageShortfall).toBe(d('85.20')); // (17.13 - 15.00) x 40
    expect(r.warnings).toEqual(['rate-below-minimum-wage']);
  });

  it('NV daily overtime: 4 days x 10 h at $12.00 -> 8 daily OT hours', () => {
    const rules = effectiveWageRules(tipped, NV, '2026-06-05');
    const r = tippedWorkweek({ hoursWorked: '40', cashRatePerHour: d('12.00'), tipsReceived: 0n, hoursOverDailyLimit: '8' }, rules);
    // OT hours = max(40 - 40, 8) = 8; straight 32 x 12.00 = 384.00; OT 8 x 18.00 = 144.00
    expect(r.overtimeHours).toEqual(rat(8n));
    expect(r.regularRatePay).toBe(d('384.00'));
    expect(r.overtimePay).toBe(d('144.00'));
  });

  it('NV: daily and weekly overtime are not added together', () => {
    // 50 h with 6 hours over 8 in a day: max(10, 6) = 10 OT hours
    const r = tippedWorkweek({ hoursWorked: '50', cashRatePerHour: d('12.00'), tipsReceived: 0n, hoursOverDailyLimit: '6' }, effectiveWageRules(tipped, NV, '2026-06-05'));
    expect(r.overtimeHours).toEqual(rat(10n));
  });

  it('NV: no daily overtime at $18.00 or more (not "less than 1.5 x minimum wage")', () => {
    const r = tippedWorkweek({ hoursWorked: '40', cashRatePerHour: d('18.00'), tipsReceived: 0n, hoursOverDailyLimit: '8' }, effectiveWageRules(tipped, NV, '2026-06-05'));
    expect(r.overtimeHours).toEqual(rat(0n));
    expect(r.warnings).toEqual(['daily-overtime-not-applicable']);
  });

  it('daily hours cannot exceed hours worked', () => {
    expect(() =>
      tippedWorkweek({ hoursWorked: '10', cashRatePerHour: d('12.00'), tipsReceived: 0n, hoursOverDailyLimit: '11' }, effectiveWageRules(tipped, NV, '2026-06-05')),
    ).toThrow(/cannot exceed/);
  });
});

describe('paycheck with a state', () => {
  const base: PaycheckInput = {
    frequency: 'weekly',
    w4: { filingStatus: 'single_mfs', step2Checked: false, step3Credits: 0n, step4aOtherIncome: 0n, step4bDeductions: 0n, step4cExtra: 0n },
    ytdWagesBefore: 0n,
    workweeks: [{ hoursWorked: '40', cashRatePerHour: d('2.13'), tipsReceived: d('300'), endDate: '2026-06-05' }],
    tips: { alreadyReceived: d('300'), paidOnThisCheck: 0n },
  };

  it('Texas and Tennessee give the same paycheck as federal-only', () => {
    const fedOnly = paycheck(base, federal, tipped);
    for (const s of [TX, TN]) {
      const r = paycheck({ ...base, state: s }, federal, tipped);
      expect(r.netPay).toBe(fedOnly.netPay);
      expect(r.earnings).toEqual(fedOnly.earnings);
      expect(r.state?.incomeTax).toBe(0n);
      expect(r.state?.notIncluded).toEqual([]);
    }
  });

  it('Washington: state section lists the not-included deductions with source links', () => {
    const r = paycheck(
      { ...base, state: WA, workweeks: [{ hoursWorked: '40', cashRatePerHour: d('17.13'), tipsReceived: 0n, endDate: '2026-06-05' }], tips: { alreadyReceived: 0n, paidOnThisCheck: 0n } },
      federal,
      tipped,
    );
    expect(r.state?.code).toBe('WA');
    expect(r.state?.incomeTaxNote).toMatch(/no state income tax/);
    expect(r.state?.notIncluded).toHaveLength(3);
    for (const n of r.state!.notIncluded) expect(n.url).toMatch(/^https:\/\/.*wa\.gov\//);
    expect(r.state?.localMinimumWages?.url).toMatch(/^https:\/\/lni\.wa\.gov\//);
    expect(r.grossWages).toBe(d('685.20'));
  });

  it('a state requires workweek end dates', () => {
    expect(() => paycheck({ ...base, state: FL, workweeks: [{ hoursWorked: '40', cashRatePerHour: d('11.98'), tipsReceived: 0n }] }, federal, tipped)).toThrow(/endDate/);
  });

  it('the Florida week crossing Sept 30 warns', () => {
    const r = paycheck({ ...base, state: FL, workweeks: [{ hoursWorked: '40', cashRatePerHour: d('11.98'), tipsReceived: d('300'), endDate: '2026-10-02' }] }, federal, tipped);
    expect(r.warnings).toContain('workweek-spans-rate-change');
  });

  it('after-tax deductions reduce net pay and never take it below zero', () => {
    const wa = { ...base, state: WA, workweeks: [{ hoursWorked: '10', cashRatePerHour: d('17.13'), tipsReceived: 0n, endDate: '2026-06-05' }], tips: { alreadyReceived: 0n, paidOnThisCheck: 0n } };
    const noDed = paycheck(wa, federal, tipped);
    const withDed = paycheck({ ...wa, deductions: [{ label: 'Uniform', amount: d('20.00') }] }, federal, tipped);
    expect(withDed.netPay).toBe(noDed.netPay - d('20.00'));
    const tooMuch = paycheck({ ...wa, deductions: [{ label: 'Advance', amount: d('10000.00') }] }, federal, tipped);
    expect(tooMuch.netPay).toBe(0n);
    expect(tooMuch.deductions[0]!.taken).toBe(noDed.netPay);
    expect(tooMuch.warnings).toContain('deductions-exceed-pay');
  });
});

describe('non-tipped employee (tipCredit: false)', () => {
  it('FL $13.00 hourly cook in October: shortfall to $15.00, no tip credit or make-up', () => {
    // (15.00 - 13.00) x 40 = 80.00 shortfall; regular 13.00 x 40 = 520.00; employer pays 600.00 = 15.00 x 40
    const r = paycheck(
      {
        frequency: 'weekly',
        w4: { filingStatus: 'single_mfs', step2Checked: false, step3Credits: 0n, step4aOtherIncome: 0n, step4bDeductions: 0n, step4cExtra: 0n },
        ytdWagesBefore: 0n,
        workweeks: [{ hoursWorked: '40', cashRatePerHour: d('13.00'), tipsReceived: 0n, endDate: '2026-10-09' }],
        tips: { alreadyReceived: 0n, paidOnThisCheck: 0n },
        state: FL,
        tipCredit: false,
      },
      federal,
      tipped,
    );
    expect(r.workweeks[0]!.tipCreditPerHour).toBe(0n);
    expect(r.workweeks[0]!.minimumWageShortfall).toBe(d('80.00'));
    expect(r.workweeks[0]!.makeUpPay).toBe(0n);
    expect(r.employerPaidWages).toBe(d('600.00'));
    expect(r.warnings).toContain('rate-below-minimum-wage');
  });
});
