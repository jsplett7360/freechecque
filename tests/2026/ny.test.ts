/**
 * New York (data/2026/states/NY.json, src/engine/ny.ts). Expectations come from:
 *  - NYS-50-T-NYS (1/26) Method II worked examples, pages 16 and 18; Table A, page 14; Method III, page 22
 *  - NYS-50-T-NYC (1/26) worked examples, page 27; Table A, page 24
 *  - NYS-50-T-Y (1/26) Yonkers resident examples (pages 16, 18) and nonresident Method VII examples (page 24)
 *  - 12 NYCRR 146-1.3 (2026 cash wages, credits, tip thresholds), 146-1.4 example 2, 146-1.6
 *  - WCB: PFL 0.432% up to $411.91 a year; disability 0.5% up to $0.60 a week
 * Daily-payroll examples are not tested: daily pay is not supported (data.ts).
 * Other amounts are worked by hand in the comments.
 */
import { describe, expect, it } from 'vitest';
import {
  effectiveWageRules,
  NY_DEFAULTS,
  nyDbl,
  nycWithholding,
  nyPfl,
  nysWithholding,
  paycheck,
  rat,
  stateForJob,
  tippedWorkweek,
  yonkersNonresident,
  yonkersResident,
  type NyAllowances,
  type NyOptions,
  type PaycheckInput,
  type TippedWageData,
} from '../../src/engine/index.ts';
import { d, federal, rawState, states, tipped } from './load.ts';
import { DataFileError, parseStateData } from '../../src/engine/index.ts';

const NY = states.NY;
if (NY.incomeTax.type !== 'ny' || !NY.ny) throw new Error('NY data missing');
const IT = NY.incomeTax;
const NYD = NY.ny;

describe('NY data file', () => {
  it('loads with sources, 12 wage schedules and the NYC food service default', () => {
    expect(NY.taxYear).toBe(2026);
    expect(NY.ny!.wageSchedules).toHaveLength(12);
    expect(NY.wagePeriods.map((w) => [w.minimumWage, w.minimumCashWageTipped, w.maximumTipCredit])).toEqual([[d('17.00'), d('11.35'), d('5.65')]]);
    for (const id of Object.keys(NY.sources)) expect(NY.sources[id]!.url).toMatch(/^https:\/\/[a-z.]*ny\.gov\//);
    expect(NY.notIncluded.length).toBeGreaterThanOrEqual(6);
  });

  it('Table A (page 14 / page 24) = Table B + n x Table C, n = 0..10', () => {
    const row = (t: NyAllowances, m: 'single' | 'married', f: 'weekly' | 'biweekly' | 'semimonthly' | 'monthly'): bigint[] =>
      Array.from({ length: 11 }, (_, n) => t.deductionAllowance[m][f] + BigInt(n) * t.exemptionAllowance[f]);
    const dl = (s: string): bigint[] => s.split(' ').map(d);
    expect(row(IT.nys, 'single', 'weekly')).toEqual(dl('142.30 161.55 180.80 200.05 219.30 238.55 257.80 277.05 296.30 315.55 334.80'));
    expect(row(IT.nys, 'single', 'semimonthly')).toEqual(dl('308.35 350.00 391.65 433.30 474.95 516.60 558.25 599.90 641.55 683.20 724.85'));
    expect(row(IT.nys, 'married', 'biweekly')).toEqual(dl('305.80 344.30 382.80 421.30 459.80 498.30 536.80 575.30 613.80 652.30 690.80'));
    expect(row(IT.nys, 'married', 'monthly')).toEqual(dl('662.50 745.80 829.10 912.40 995.70 1079.00 1162.30 1245.60 1328.90 1412.20 1495.50'));
    expect(row(IT.nyc, 'married', 'weekly')).toEqual(dl('105.75 125.00 144.25 163.50 182.75 202.00 221.25 240.50 259.75 279.00 298.25'));
    expect(row(IT.nyc, 'single', 'monthly')).toEqual(dl('416.70 500.00 583.30 666.60 749.90 833.20 916.50 999.80 1083.10 1166.40 1249.70'));
  });

  it('rejects typos', () => {
    const bad = (mutate: (o: Record<string, any>) => void, msg: RegExp): void => {
      const o = rawState('NY');
      mutate(o);
      expect(() => parseStateData(o, 'NY.json')).toThrow(DataFileError);
      expect(() => parseStateData(o, 'NY.json')).toThrow(msg);
    };
    bad((o) => (o.incomeTax.nys.brackets.single.weekly[3][3] = '12.27'), /does not follow from the previous row/);
    bad((o) => (o.incomeTax.nys.brackets.single.weekly[4][0] = '1550'), /must start where the previous row ends/);
    bad((o) => (o.incomeTax.nys.brackets.married.monthly[11][1] = '170000'), /where Method III starts/);
    bad((o) => (o.incomeTax.nyc.bracketsSingleAndMarried.weekly[5][1] = '2000'), /must be open-ended/);
    bad((o) => (o.ny.wageSchedules[0].minimumCashWageTipped = '11.30'), /must equal minimumWage/);
    bad((o) => o.ny.wageSchedules.pop(), /no rest \/ fast-food rows/);
    bad((o) => (o.ny.wageSchedules[3].maximumTipCredit = '1.00'), /no tip credit for fast-food|must equal minimumWage/);
    bad((o) => (o.ny.wageSchedules[0].tipThresholdPerHour = '3.65'), /service employees only/);
    bad((o) => (o.wagePeriods = []), /no top-level wagePeriods/);
  });
});

describe('New York State withholding, NYS-50-T-NYS examples', () => {
  const nys = (f: 'weekly' | 'semimonthly' | 'monthly', status: 'single' | 'married', n: bigint, wages: string): bigint => nysWithholding(IT, f, status, n, d(wages)).tax;

  it('single (page 16)', () => {
    expect(nys('weekly', 'single', 3n, '400')).toBe(d('8.01'));
    // Booklet: $165.00 x 0.0753 = "$12.43" (exactly 12.4245, which rounds to 12.42), so it prints $258.51.
    expect(nys('semimonthly', 'single', 1n, '5000')).toBe(d('258.50'));
    expect(nys('monthly', 'single', 3n, '50000')).toBe(d('3576.63'));
  });

  it('married (page 18)', () => {
    expect(nys('weekly', 'married', 4n, '400')).toBe(d('6.69'));
    // Booklet misprints line 7's rate as 0.070 ($58.80 x 0.070 = $4.15 -> $248.11); its table says 0.0707:
    // 58.80 x 0.0707 = 4.15716, + 243.96 = 248.11716 -> $248.12.
    expect(nys('semimonthly', 'married', 3n, '5000')).toBe(d('248.12'));
    expect(nys('monthly', 'married', 3n, '50000')).toBe(d('3622.09'));
  });

  it('"Married, but withhold at higher single rate" uses the single tables', () => {
    expect(nysWithholding(IT, 'weekly', 'married-single-rate', 3n, d('400')).tax).toBe(d('8.01'));
  });

  it('wages below the allowances: no tax', () => {
    expect(nysWithholding(IT, 'weekly', 'single', 0n, d('100')).tax).toBe(0n);
  });

  it('Method III (page 22) at the top rates', () => {
    // weekly single $25,000: net 24,857.70; x 52 = 1,292,600.40 >= 1,077,550 -> 10.45%: 2,597.62965 -> 2,597.63
    const r = nysWithholding(IT, 'weekly', 'single', 0n, d('25000'));
    expect([r.method, r.netWages, r.tax]).toEqual(['III', d('24857.70'), d('2597.63')]);
    // weekly single $100,000: net 99,857.70; x 52 = 5,192,600.40 >= 5,000,000 -> 11.10%: 11,084.2047 -> 11,084.20
    expect(nysWithholding(IT, 'weekly', 'single', 0n, d('100000')).tax).toBe(d('11084.20'));
    // semimonthly single net 44,897.95 is still in Method II's last row ($44,898), but x 24 = 1,077,550.80
    // reaches the Method III threshold: 44,897.95 x 0.1045 = 4,691.835775 -> 4,691.84
    const edge = nysWithholding(IT, 'semimonthly', 'single', 0n, d('45206.30'));
    expect([edge.method, edge.netWages, edge.tax]).toEqual(['III', d('44897.95'), d('4691.84')]);
    // married monthly $50,000 stays in Method II (annualized 589,051.20 < 2,155,350)
    expect(nysWithholding(IT, 'monthly', 'married', 3n, d('50000')).method).toBe('II');
  });
});

describe('New York City withholding, NYS-50-T-NYC page 27', () => {
  const nyc = (f: 'weekly' | 'semimonthly' | 'monthly', status: 'single' | 'married', n: bigint, wages: string): bigint => nycWithholding(IT, f, status, n, d(wages)).tax;
  it('single', () => {
    expect(nyc('weekly', 'single', 3n, '400')).toBe(d('6.11'));
    expect(nyc('semimonthly', 'single', 1n, '5000')).toBe(d('188.80'));
    expect(nyc('monthly', 'single', 3n, '50000')).toBe(d('2070.50'));
  });
  it('married', () => {
    expect(nyc('weekly', 'married', 4n, '400')).toBe(d('5.17'));
    expect(nyc('semimonthly', 'married', 3n, '5000')).toBe(d('184.37'));
    expect(nyc('monthly', 'married', 3n, '50000')).toBe(d('2068.73'));
  });
});

describe('Yonkers, NYS-50-T-Y', () => {
  it('resident: State amount x 16.75% (pages 16 and 18)', () => {
    const y = (f: 'weekly' | 'semimonthly' | 'monthly', status: 'single' | 'married', n: bigint, wages: string): bigint => yonkersResident(IT, nysWithholding(IT, f, status, n, d(wages)));
    expect(y('weekly', 'single', 3n, '400')).toBe(d('1.34'));
    expect(y('semimonthly', 'single', 1n, '5000')).toBe(d('43.30'));
    // The booklet multiplies the unrounded State amount: 3,576.6254 x 0.1675 = 599.0798 -> 599.08
    expect(y('monthly', 'single', 3n, '50000')).toBe(d('599.08'));
    expect(y('weekly', 'married', 4n, '400')).toBe(d('1.12'));
    expect(y('semimonthly', 'married', 3n, '5000')).toBe(d('41.56'));
    expect(y('monthly', 'married', 3n, '50000')).toBe(d('606.70'));
  });

  it('nonresident earnings tax, Method VII (page 24)', () => {
    expect(yonkersNonresident(IT, 'weekly', d('75'))).toEqual({ exclusion: null, tax: 0n });
    expect(yonkersNonresident(IT, 'weekly', d('200'))).toEqual({ exclusion: d('38'), tax: d('0.81') });
    expect(yonkersNonresident(IT, 'semimonthly', d('400'))).toEqual({ exclusion: d('125'), tax: d('1.38') });
    // weekly $854 is past the last line ($577): no exclusion, 854 x 0.005 = 4.27
    expect(yonkersNonresident(IT, 'weekly', d('854')).tax).toBe(d('4.27'));
  });
});

describe('Paid Family Leave and disability', () => {
  it('PFL: 0.432% a check, capped at $411.91 a year', () => {
    // 854 x 0.00432 = 3.68928 -> 3.69
    expect(nyPfl(NYD, d('854'), 0n)).toEqual({ due: d('3.69'), capped: false });
    // earlier this year 95,000 x 0.00432 = 410.40; 411.91 - 410.40 = 1.51 left (4.32 due)
    expect(nyPfl(NYD, d('1000'), d('95000'))).toEqual({ due: d('1.51'), capped: true });
    // 100,000 x 0.00432 = 432.00, already past the cap
    expect(nyPfl(NYD, d('1000'), d('100000'))).toEqual({ due: 0n, capped: true });
  });

  it('DBL: 0.5%, at most $0.60 a week', () => {
    expect(nyDbl(NYD, d('100'), rat(2n))).toEqual({ due: d('0.50'), capped: false });
    expect(nyDbl(NYD, d('1000'), rat(2n))).toEqual({ due: d('1.20'), capped: true });
    // no workweeks, semimonthly: 52 / 24 weeks x 0.60 = 1.30
    expect(nyDbl(NYD, d('1000'), rat(52n, 24n))).toEqual({ due: d('1.30'), capped: true });
  });
});

describe('NY wage rules (12 NYCRR Part 146)', () => {
  const rules = (region: NyOptions['region'], job: NyOptions['job']): TippedWageData => effectiveWageRules(tipped, stateForJob(NY, region, job), '2026-06-05');

  it('146-1.3: cash wage and tip credit by region and job type (state credit, not the federal $5.12)', () => {
    const row = (r: TippedWageData): bigint[] => [r.minimumWage, r.minimumCashWageTipped, r.maximumTipCredit];
    expect(row(rules('nyc', 'food-service'))).toEqual([d('17.00'), d('11.35'), d('5.65')]);
    expect(row(rules('li-westchester', 'food-service'))).toEqual([d('17.00'), d('11.35'), d('5.65')]);
    expect(row(rules('rest', 'food-service'))).toEqual([d('16.00'), d('10.70'), d('5.30')]);
    expect(row(rules('nyc', 'service'))).toEqual([d('17.00'), d('14.15'), d('2.85')]);
    expect(row(rules('rest', 'service'))).toEqual([d('16.00'), d('13.30'), d('2.70')]);
    expect(row(rules('nyc', 'fast-food'))).toEqual([d('17.00'), d('17.00'), 0n]);
    expect(row(rules('rest', 'not-tipped'))).toEqual([d('16.00'), d('16.00'), 0n]);
  });

  it('146-1.4 example 2: $7.25 regular rate, $2.25 credit, 50 hours = $286.25', () => {
    const r = tippedWorkweek(
      { hoursWorked: '50', cashRatePerHour: d('5.00'), tipsReceived: d('500') },
      { ...tipped, minimumWage: d('7.25'), minimumCashWageTipped: d('5.00'), maximumTipCredit: d('2.25') },
    );
    expect(r.overtimeRatePerHour).toEqual(rat(8625n, 10n)); // 1.5 x 7.25 - 2.25 = 8.625
    expect(r.regularRatePay + r.overtimePay).toBe(d('286.25'));
  });

  it('NYC food service worker, 45 hours: overtime 1.5 x 17.00 - 5.65 = 19.85', () => {
    const r = tippedWorkweek({ hoursWorked: '45', cashRatePerHour: d('11.35'), tipsReceived: d('400') }, rules('nyc', 'food-service'));
    expect(r.overtimeRatePerHour).toEqual(rat(1985n));
    expect([r.regularRatePay, r.overtimePay, r.minimumWageShortfall, r.makeUpPay]).toEqual([d('454.00'), d('99.25'), 0n, 0n]);
    expect(r.warnings).toEqual([]);
  });
});

describe('NY paycheck', () => {
  const ny = (o: Partial<NyOptions>): NyOptions => ({ ...NY_DEFAULTS, ...o });
  const base: PaycheckInput = {
    frequency: 'weekly',
    w4: { filingStatus: 'single_mfs', step2Checked: false, step3Credits: 0n, step4aOtherIncome: 0n, step4bDeductions: 0n, step4cExtra: 0n },
    ytdWagesBefore: 0n,
    state: NY,
    workweeks: [{ hoursWorked: '40', cashRatePerHour: d('11.35'), tipsReceived: d('400'), endDate: '2026-06-05' }],
    tips: { alreadyReceived: d('400'), paidOnThisCheck: 0n },
  };
  const lines = (r: ReturnType<typeof paycheck>): [string, bigint][] => r.state!.taxes.map((l) => [l.code, l.withheld]);

  it('defaults: NYC food service worker, lives elsewhere, single, 0 allowances, PFL and DBL on', () => {
    const r = paycheck(base, federal, tipped);
    // wages 40 x 11.35 = 454.00; tip credit 40 x 5.65 = 226.00 <= 400 tips; gross 854.00
    expect(r.grossWages).toBe(d('854.00'));
    // NYS: 854 - 142.30 = 711.70; (711.70 - 267) x 0.054 + 11.27 = 35.2838 -> 35.28. PFL 3.69. DBL 4.27 -> 0.60.
    expect(lines(r)).toEqual([
      ['ny-state', d('35.28')],
      ['ny-pfl', d('3.69')],
      ['ny-dbl', d('0.60')],
    ]);
    expect(r.state!.incomeTax).toBe(d('35.28'));
    const fed = r.taxesWithheld.federalIncomeTax + r.taxesWithheld.socialSecurity + r.taxesWithheld.medicare + r.taxesWithheld.additionalMedicare;
    expect(r.netPay).toBe(d('454.00') - fed - d('35.28') - d('3.69') - d('0.60'));
    expect(r.warnings).toEqual([]);
  });

  it('NYC resident adds NYC tax; Yonkers resident adds 16.75%; Yonkers nonresident adds 0.50%', () => {
    // NYC: 854 - 96.15 = 757.85; (757.85 - 481) x 0.0415 + 15.06 = 26.549275 -> 26.55
    expect(lines(paycheck({ ...base, ny: ny({ residence: 'nyc' }) }, federal, tipped))[1]).toEqual(['nyc', d('26.55')]);
    // Yonkers resident: 35.2838 x 0.1675 = 5.9100365 -> 5.91
    expect(lines(paycheck({ ...base, ny: ny({ residence: 'yonkers', worksInYonkers: true }) }, federal, tipped))[1]).toEqual(['yonkers-resident', d('5.91')]);
    // Works in Yonkers, lives elsewhere: 854 x 0.005 = 4.27
    expect(lines(paycheck({ ...base, ny: ny({ worksInYonkers: true }) }, federal, tipped))[1]).toEqual(['yonkers-nonresident', d('4.27')]);
  });

  it('IT-2104 extra amounts are added; PFL and DBL can be turned off', () => {
    const r = paycheck({ ...base, ny: ny({ residence: 'nyc', extraNys: d('5'), extraNyc: d('2'), deductPfl: false, deductDbl: false }) }, federal, tipped);
    expect(lines(r)).toEqual([
      ['ny-state', d('40.28')],
      ['nyc', d('28.55')],
    ]);
  });

  it('service employee below the weekly tip threshold gets no tip credit that week', () => {
    const svc = ny({ job: 'service' });
    // $100 / 40 h = $2.50 an hour < $3.65: top-up 40 x (17.00 - 14.15) = 114.00
    const low = paycheck({ ...base, ny: svc, workweeks: [{ hoursWorked: '40', cashRatePerHour: d('14.15'), tipsReceived: d('100'), endDate: '2026-06-05' }], tips: { alreadyReceived: d('100'), paidOnThisCheck: 0n } }, federal, tipped);
    expect(low.warnings).toContain('ny-tips-below-service-threshold');
    expect(low.workweeks[0]!.tipCreditPerHour).toBe(0n);
    expect(low.earnings.find((e) => e.code === 'minimum-wage-shortfall')?.amount).toBe(d('114.00'));
    // $146 / 40 h = $3.65 an hour: exactly the threshold, credit $2.85 allowed
    const ok = paycheck({ ...base, ny: svc, workweeks: [{ hoursWorked: '40', cashRatePerHour: d('14.15'), tipsReceived: d('146'), endDate: '2026-06-05' }], tips: { alreadyReceived: d('146'), paidOnThisCheck: 0n } }, federal, tipped);
    expect(ok.warnings).not.toContain('ny-tips-below-service-threshold');
    expect(ok.workweeks[0]!.tipCreditPerHour).toBe(d('2.85'));
  });

  it('fast food: no tip credit, so $11.35 is topped up to $17.00', () => {
    const r = paycheck({ ...base, ny: ny({ job: 'fast-food' }) }, federal, tipped);
    expect(r.workweeks[0]!.tipCreditPerHour).toBe(0n);
    expect(r.earnings.find((e) => e.code === 'minimum-wage-shortfall')?.amount).toBe(d('226.00'));
    expect(r.warnings).toContain('rate-below-minimum-wage');
  });

  it('rest of state: $10.70 cash is enough; minimum wage $16.00', () => {
    const r = paycheck({ ...base, ny: ny({ region: 'rest' }), workweeks: [{ hoursWorked: '40', cashRatePerHour: d('10.70'), tipsReceived: d('400'), endDate: '2026-06-05' }] }, federal, tipped);
    expect(r.workweekRules[0]!.minimumWage).toBe(d('16.00'));
    expect(r.warnings).toEqual([]);
  });

  it('spread of hours: one hour at the basic minimum per long day, outside the regular rate', () => {
    const wk = { hoursWorked: '40', cashRatePerHour: d('11.35'), tipsReceived: d('400'), endDate: '2026-06-05', spreadOfHoursDays: 2n };
    const r = paycheck({ ...base, workweeks: [wk] }, federal, tipped);
    expect(r.earnings.find((e) => e.code === 'spread-of-hours')?.amount).toBe(d('34.00'));
    expect(r.grossWages).toBe(d('888.00'));
    expect(r.workweeks[0]!.regularRate).toEqual(paycheck(base, federal, tipped).workweeks[0]!.regularRate);
    const rest = paycheck({ ...base, ny: ny({ region: 'rest' }), workweeks: [wk] }, federal, tipped);
    expect(rest.earnings.find((e) => e.code === 'spread-of-hours')?.amount).toBe(d('32.00'));
    expect(() => paycheck({ ...base, state: states.FL, workweeks: [wk] }, federal, tipped)).toThrow(/New York only/);
  });

  it('pay too small for the NY amounts: taken in order, the rest flagged', () => {
    // 1 hour at 11.35 with no tips: credit not covered -> make-up 5.65; wages 17.00
    const r = paycheck({ ...base, ny: ny({ extraNys: d('50') }), workweeks: [{ hoursWorked: '1', cashRatePerHour: d('11.35'), tipsReceived: 0n, endDate: '2026-06-05' }], tips: { alreadyReceived: 0n, paidOnThisCheck: 0n } }, federal, tipped);
    expect(r.warnings).toContain('uncollected-state-taxes');
    expect(r.netPay).toBe(0n);
    const ny0 = r.state!.taxes[0]!;
    expect(ny0.withheld).toBeLessThan(ny0.due);
  });

  it('other states have no state tax lines', () => {
    const r = paycheck({ ...base, state: states.TX, workweeks: [{ hoursWorked: '40', cashRatePerHour: d('2.13'), tipsReceived: d('400'), endDate: '2026-06-05' }] }, federal, tipped);
    expect(r.state!.taxes).toEqual([]);
    expect(r.state!.ny).toBeNull();
  });
});
