/** Form parsing and validation (src/ui/form.ts): pure, no DOM. */
import { describe, expect, it } from 'vitest';
import { ASSUMPTION, parseForm, type FormValues } from '../../src/ui/form.ts';
import { paycheck } from '../../src/engine/index.ts';
import { d, federal, states, tipped } from './load.ts';

const valid = (): FormValues => ({
  employerName: 'Test Diner',
  employerAddress: '1 Main St',
  employeeName: 'A. Server',
  state: 'FL',
  frequency: 'biweekly',
  periodStart: '2026-10-03',
  periodEnd: '2026-10-16',
  payDate: '2026-10-21',
  payType: 'tipped',
  rate: '11.98',
  weeks: [
    { end: '2026-10-09', hours: '40', daily: '0', cashTips: '150', cardTips: '200', service: '0' },
    { end: '2026-10-16', hours: '38.5', daily: '0', cashTips: '120', cardTips: '180', service: '0' },
  ],
  cardTipsPaidAtShift: false,
  filingStatus: 'single_mfs',
  step2: false,
  step3: '0',
  step4a: '0',
  step4b: '0',
  step4c: '0',
  exempt: false,
  ytd: '12,500.00',
  deductions: [{ label: '', amount: '' }],
});

const errorsOf = (v: FormValues): string[] => {
  const r = parseForm(v, states, 2026);
  return r.ok ? [] : r.errors.map((e) => e.field);
};

describe('parseForm', () => {
  it('a valid tipped Florida biweekly form becomes engine input', () => {
    const r = parseForm(valid(), states, 2026);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const i = r.value.input;
    expect(i.state?.state).toBe('FL');
    expect(i.tipCredit).toBe(true);
    expect(i.ytdWagesBefore).toBe(d('12500.00')); // commas and $ are accepted
    expect(i.workweeks.map((w) => [w.endDate, w.hoursWorked, w.tipsReceived])).toEqual([
      ['2026-10-09', '40', d('350')],
      ['2026-10-16', '38.5', d('300')],
    ]);
    // cash tips are already with the employee; card tips are paid on this check
    expect(i.tips).toEqual({ alreadyReceived: d('270'), paidOnThisCheck: d('380') });
    expect(i.deductions).toEqual([]); // empty row ignored
    // and the engine accepts it
    const res = paycheck(i, federal, tipped);
    expect(res.netPay > 0n).toBe(true);
    expect(res.warnings).not.toContain('workweek-tips-differ-from-reported-tips');
  });

  it('card tips paid out at the shift count as tips already received', () => {
    const r = parseForm({ ...valid(), cardTipsPaidAtShift: true }, states, 2026);
    expect(r.ok && r.value.input.tips).toEqual({ alreadyReceived: d('650'), paidOnThisCheck: 0n });
  });

  it('hourly staff: no tip credit, tip fields ignored', () => {
    const r = parseForm({ ...valid(), payType: 'hourly', rate: '16.00' }, states, 2026);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.input.tipCredit).toBe(false);
    expect(r.value.input.tips).toEqual({ alreadyReceived: 0n, paidOnThisCheck: 0n });
  });

  it('Nevada passes the hours-over-8 field; other states do not', () => {
    const nv = parseForm({ ...valid(), state: 'NV', rate: '12.00', weeks: [{ end: '2026-10-09', hours: '40', daily: '8', cashTips: '0', cardTips: '0', service: '0' }] }, states, 2026);
    expect(nv.ok && nv.value.input.workweeks[0]!.hoursOverDailyLimit).toBe('8');
    const fl = parseForm(valid(), states, 2026);
    expect(fl.ok && 'hoursOverDailyLimit' in fl.value.input.workweeks[0]!).toBe(false);
  });

  it('reports each problem against its field', () => {
    expect(errorsOf({ ...valid(), rate: '12.345' })).toEqual(['rate']);
    expect(errorsOf({ ...valid(), payDate: '2027-01-02' })).toEqual(['payDate']);
    expect(errorsOf({ ...valid(), periodEnd: '2026-10-01' })).toEqual(['periodEnd']);
    expect(errorsOf({ ...valid(), ytd: '-5' })).toEqual(['ytd']);
    expect(errorsOf({ ...valid(), step4c: 'ten' })).toEqual(['step4c']);
    expect(errorsOf({ ...valid(), state: 'ZZ' })).toEqual(['state']);
    expect(errorsOf({ ...valid(), periodStart: '2026-02-30' })).toEqual(['periodStart']);
    expect(errorsOf({ ...valid(), deductions: [{ label: 'Uniform', amount: '-3' }] })).toEqual(['deduction-1-amount']);
    const w = valid();
    w.weeks[1]!.hours = '169';
    expect(errorsOf(w)).toEqual(['week-2-hours']);
    const w2 = valid();
    w2.weeks[1]!.end = w2.weeks[0]!.end;
    expect(errorsOf(w2)).toEqual(['week-2-end']);
    const nv = { ...valid(), state: 'NV', rate: '12.00' };
    nv.weeks[0]!.daily = '41';
    expect(errorsOf(nv)).toEqual(['week-1-daily']);
  });

  it('a filled-in form needs no assumptions', () => {
    const r = parseForm(valid(), states, 2026);
    expect(r.ok && r.value.assumptions).toEqual([]);
  });
});

const empty = (): FormValues => ({
  employerName: '',
  employerAddress: '',
  employeeName: '',
  state: '',
  frequency: '',
  periodStart: '',
  periodEnd: '',
  payDate: '',
  payType: 'tipped',
  rate: '',
  weeks: [{ end: '', hours: '', daily: '', cashTips: '', cardTips: '', service: '' }],
  cardTipsPaidAtShift: false,
  filingStatus: '',
  step2: false,
  step3: '',
  step4a: '',
  step4b: '',
  step4c: '',
  exempt: false,
  ytd: '',
  deductions: [{ label: '', amount: '' }],
});

describe('no required fields (Item 3)', () => {
  it('a completely empty form calculates and lists every default it used', () => {
    const r = parseForm(empty(), states, 2026);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.assumptions).toEqual([ASSUMPTION.noState, ASSUMPTION.noFrequency, ASSUMPTION.noPayDate(2026), ASSUMPTION.noRate, ASSUMPTION.noFilingStatus, ASSUMPTION.noYtd]);
    const i = r.value.input;
    expect(i.state).toBeUndefined();
    expect(i.frequency).toBe('biweekly');
    // Pub. 15: no W-4 = Single or Married filing separately, no entries in Steps 2-4.
    expect(i.w4).toEqual({ filingStatus: 'single_mfs', step2Checked: false, step3Credits: 0n, step4aOtherIncome: 0n, step4bDeductions: 0n, step4cExtra: 0n, exempt: false });
    expect(i.workweeks).toEqual([{ hoursWorked: '0', cashRatePerHour: 0n, tipsReceived: 0n, serviceCharges: 0n }]);
    const res = paycheck(i, federal, tipped);
    expect(res.netPay).toBe(0n);
    expect(res.state).toBeNull();
  });

  it('no workweek rows at all still works', () => {
    const r = parseForm({ ...empty(), weeks: [] }, states, 2026);
    expect(r.ok && r.value.input.workweeks.length).toBe(1);
  });

  it('a blank hourly wage counts as $0 and the employee is topped up to the minimum wage', () => {
    const v = { ...empty(), payType: 'hourly', state: 'TX' };
    v.weeks[0]!.hours = '10';
    const r = parseForm(v, states, 2026);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const res = paycheck(r.value.input, federal, tipped);
    expect(res.earnings.find((e) => e.code === 'minimum-wage-shortfall')?.amount).toBe(d('72.50')); // 10 h x $7.25
  });

  it('blank workweek dates: period end, else pay date, else the highest state minimum wage of the year', () => {
    const fl = { ...empty(), state: 'FL' };
    const a = parseForm(fl, states, 2026);
    expect(a.ok && a.value.input.workweeks[0]!.endDate).toBe('2026-12-31'); // FL $15.00 from Sep 30
    expect(a.ok && a.value.assumptions).toContain(ASSUMPTION.noWeekDate('2026-12-31'));
    const b = parseForm({ ...fl, payDate: '2026-03-06' }, states, 2026);
    expect(b.ok && b.value.input.workweeks[0]!.endDate).toBe('2026-03-06');
    const c = parseForm({ ...fl, payDate: '2026-03-06', periodEnd: '2026-02-27' }, states, 2026);
    expect(c.ok && c.value.input.workweeks[0]!.endDate).toBe('2026-02-27');
    // No state: no date is needed, none is made up.
    const n = parseForm(empty(), states, 2026);
    expect(n.ok && 'endDate' in n.value.input.workweeks[0]!).toBe(false);
  });

  it('deduction rows: a label alone counts $0; an amount alone is listed as unlabeled', () => {
    const r = parseForm({ ...valid(), deductions: [{ label: 'Uniform', amount: '' }, { label: '', amount: '20' }] }, states, 2026);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.input.deductions).toEqual([{ label: 'Uniform', amount: 0n }, { label: 'Deduction 2', amount: d('20') }]);
    expect(r.value.assumptions).toEqual([ASSUMPTION.noDeductionLabel(2)]);
  });

  it('impossible values are still rejected', () => {
    const v = empty();
    v.weeks[0]!.hours = '-1';
    expect(errorsOf(v)).toEqual(['week-1-hours']);
    expect(errorsOf({ ...empty(), rate: 'abc' })).toEqual(['rate']);
    expect(errorsOf({ ...empty(), rate: '-2' })).toEqual(['rate']);
    expect(errorsOf({ ...empty(), ytd: 'lots' })).toEqual(['ytd']);
    expect(errorsOf({ ...empty(), payDate: '2025-12-31' })).toEqual(['payDate']);
  });
});


describe('parseForm: New York', () => {
  const nyBlank = { region: '', job: '', residence: '', worksInYonkers: false, status: '', allowNys: '', allowNyc: '', extraNys: '', extraNyc: '', extraYonkers: '', pfl: true, dbl: true };

  it('an all-blank New York form uses the listed defaults', () => {
    const r = parseForm({ ...empty(), state: 'NY' }, states, 2026);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.value.input.ny).toEqual({
      region: 'nyc',
      job: 'food-service',
      residence: 'elsewhere',
      worksInYonkers: false,
      status: 'single',
      allowancesNys: 0n,
      allowancesNyc: 0n,
      extraNys: 0n,
      extraNyc: 0n,
      extraYonkers: 0n,
      deductPfl: true,
      deductDbl: true,
    });
    for (const a of [ASSUMPTION.nyRegion, ASSUMPTION.nyJob, ASSUMPTION.nyResidence, ASSUMPTION.nyStatus, ASSUMPTION.nyAllowances]) expect(r.value.assumptions).toContain(a);
    expect(r.value.assumptions).not.toContain(ASSUMPTION.nyPflYtd);
    // and the engine runs on it: blank wage counts as $0, topped up to $17.00 with no tips
    const p = paycheck(r.value.input, federal, tipped);
    expect(p.state!.taxes.map((l) => l.code)).toEqual(['ny-state', 'ny-pfl', 'ny-dbl']);
  });

  it('chosen values are used and not listed as assumptions', () => {
    const r = parseForm(
      {
        ...empty(),
        state: 'NY',
        ytd: '1000',
        weeks: [{ end: '2026-06-05', hours: '40', daily: '', cashTips: '300', cardTips: '', service: '', spread: '2' }],
        ny: { ...nyBlank, region: 'rest', job: 'service', residence: 'nyc', status: 'married', allowNys: '2', allowNyc: '1', extraNyc: '3.50', pfl: false },
      },
      states,
      2026,
    );
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.value.input.ny).toMatchObject({ region: 'rest', job: 'service', residence: 'nyc', status: 'married', allowancesNys: 2n, allowancesNyc: 1n, extraNyc: d('3.50'), deductPfl: false });
    expect(r.value.input.workweeks[0]!.spreadOfHoursDays).toBe(2n);
    expect(r.value.assumptions.filter((a) => a.startsWith('New York') || a.includes('IT-2104') || a.includes('lives'))).toEqual([]);
  });

  it('hourly staff: blank job type is "not tipped", without an assumption', () => {
    const r = parseForm({ ...empty(), state: 'NY', payType: 'hourly' }, states, 2026);
    if (!r.ok) throw new Error('invalid');
    expect(r.value.input.ny!.job).toBe('not-tipped');
    expect(r.value.assumptions).not.toContain(ASSUMPTION.nyJob);
  });

  it('PFL with earlier pay this year lists the yearly-cap assumption', () => {
    const r = parseForm({ ...empty(), state: 'NY', ytd: '50000' }, states, 2026);
    expect(r.ok && r.value.assumptions).toContain(ASSUMPTION.nyPflYtd);
  });

  it('bad New York values name their fields', () => {
    expect(errorsOf({ ...empty(), state: 'NY', ny: { ...nyBlank, allowNys: '1.5', allowNyc: '-1', extraNys: 'x' } })).toEqual(['nyAllowNys', 'nyAllowNyc', 'nyExtraNys']);
    expect(errorsOf({ ...empty(), state: 'NY', ny: { ...nyBlank, allowNys: '100' } })).toEqual(['nyAllowNys']);
    expect(errorsOf({ ...empty(), state: 'NY', weeks: [{ end: '', hours: '', daily: '', cashTips: '', cardTips: '', service: '', spread: '8' }] })).toEqual(['week-1-spread']);
  });

  it('New York fields are ignored for other states', () => {
    const r = parseForm({ ...valid(), ny: { ...nyBlank, allowNys: 'junk' }, weeks: valid().weeks.map((w) => ({ ...w, spread: '9' })) }, states, 2026);
    expect(r.ok && r.value.input.ny).toBe(undefined);
  });
});
