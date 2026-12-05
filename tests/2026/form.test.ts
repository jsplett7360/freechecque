/** Form parsing and validation (src/ui/form.ts): pure, no DOM. */
import { describe, expect, it } from 'vitest';
import { parseForm, type FormValues } from '../../src/ui/form.ts';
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
    expect(errorsOf({ ...valid(), state: '' })).toEqual(['state']);
    expect(errorsOf({ ...valid(), rate: '' })).toEqual(['rate']);
    expect(errorsOf({ ...valid(), rate: '12.345' })).toEqual(['rate']);
    expect(errorsOf({ ...valid(), rate: '0' })).toEqual(['rate']);
    expect(errorsOf({ ...valid(), payDate: '2027-01-02' })).toEqual(['payDate']);
    expect(errorsOf({ ...valid(), periodEnd: '2026-10-01' })).toEqual(['periodEnd']);
    expect(errorsOf({ ...valid(), ytd: '-5' })).toEqual(['ytd']);
    expect(errorsOf({ ...valid(), step4c: 'ten' })).toEqual(['step4c']);
    const w = valid();
    w.weeks[1]!.hours = '169';
    expect(errorsOf(w)).toEqual(['week-2-hours']);
    const w2 = valid();
    w2.weeks[1]!.end = w2.weeks[0]!.end;
    expect(errorsOf(w2)).toEqual(['week-2-end']);
    const w3 = valid();
    w3.weeks[0]!.end = '';
    expect(errorsOf(w3)).toEqual(['week-1-end']);
    expect(errorsOf({ ...valid(), deductions: [{ label: '', amount: '20' }] })).toEqual(['deduction-1-label']);
    expect(errorsOf({ ...valid(), deductions: [{ label: 'Uniform', amount: '' }] })).toEqual(['deduction-1-amount']);
    const nv = { ...valid(), state: 'NV', rate: '12.00' };
    nv.weeks[0]!.daily = '41';
    expect(errorsOf(nv)).toEqual(['week-1-daily']);
  });
});
