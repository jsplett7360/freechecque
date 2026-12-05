/**
 * Form values (plain strings, as typed) -> validated engine input. Pure: no DOM, so it is unit-tested.
 * Every error names the field id it belongs to, so the page can show it next to the field and in the
 * summary at the top.
 */
import {
  dollarsToCents,
  isValidDate,
  parseDecimal,
  cmp,
  rat,
  STATE_CODES,
  FILING_STATUSES,
  PAY_FREQUENCIES,
  type Cents,
  type FilingStatus,
  type PayFrequency,
  type PaycheckInput,
  type StateCode,
  type StateData,
} from '../engine/index.ts';

export interface WeekValues {
  end: string;
  hours: string;
  daily: string;
  cashTips: string;
  cardTips: string;
  service: string;
}

export interface FormValues {
  employerName: string;
  employerAddress: string;
  employeeName: string;
  state: string;
  frequency: string;
  periodStart: string;
  periodEnd: string;
  payDate: string;
  payType: string; // 'tipped' | 'hourly'
  rate: string;
  weeks: WeekValues[];
  cardTipsPaidAtShift: boolean;
  filingStatus: string;
  step2: boolean;
  step3: string;
  step4a: string;
  step4b: string;
  step4c: string;
  exempt: boolean;
  ytd: string;
  deductions: { label: string; amount: string }[];
}

export interface FieldError {
  /** Element id, e.g. "rate" or "week-2-hours". */
  field: string;
  message: string;
}

export interface Parsed {
  input: PaycheckInput;
  meta: {
    employerName: string;
    employerAddress: string;
    employeeName: string;
    periodStart: string;
    periodEnd: string;
    payDate: string;
    payType: 'tipped' | 'hourly';
    rate: Cents;
  };
}

export const MAX_WEEKS = 6;
export const MAX_DEDUCTIONS = 5;
const MAX_MONEY = 100_000_00n; // $100,000.00 per field: a typo guard, not a tax number
const MAX_HOURS = rat(168n); // hours in a week

export const weekFieldId = (i: number, f: keyof WeekValues): string => `week-${i + 1}-${f}`;
export const deductionFieldId = (i: number, f: 'label' | 'amount'): string => `deduction-${i + 1}-${f}`;

/** Weeks a pay period usually covers, for the default number of workweek rows. */
export const DEFAULT_WEEKS: Record<PayFrequency, number> = { weekly: 1, biweekly: 2, semimonthly: 2, monthly: 4 };

export function parseForm(v: FormValues, states: Record<StateCode, StateData>, taxYear: number): { ok: true; value: Parsed } | { ok: false; errors: FieldError[] } {
  const errors: FieldError[] = [];
  const err = (field: string, message: string): void => {
    errors.push({ field, message });
  };

  const money = (field: string, raw: string, label: string, { required = false, positive = false } = {}): Cents => {
    const s = raw.trim().replace(/^\$/, '').replace(/,/g, '');
    if (s === '') {
      if (required) err(field, `Enter ${label}.`);
      return 0n;
    }
    let c: Cents;
    try {
      c = dollarsToCents(s);
    } catch {
      err(field, `${cap(label)} must be a dollar amount like 12.50 (at most 2 decimals).`);
      return 0n;
    }
    if (c < 0n) err(field, `${cap(label)} cannot be negative.`);
    else if (positive && c === 0n) err(field, `${cap(label)} must be more than 0.`);
    else if (c > MAX_MONEY) err(field, `${cap(label)} looks too large. Check the amount.`);
    return c;
  };

  const hoursStr = (field: string, raw: string, label: string, required: boolean): string => {
    const s = raw.trim();
    if (s === '') {
      if (required) err(field, `Enter ${label}.`);
      return '0';
    }
    if (!/^\d+(\.\d{1,2})?$/.test(s)) {
      err(field, `${cap(label)} must be a number like 40 or 37.5.`);
      return '0';
    }
    if (cmp(parseDecimal(s), MAX_HOURS) > 0) err(field, `${cap(label)} cannot be more than 168 in a week.`);
    return s;
  };

  const date = (field: string, raw: string, label: string): string => {
    if (!isValidDate(raw)) {
      err(field, `Enter the ${label}.`);
      return '';
    }
    return raw;
  };

  // Who
  if (!(STATE_CODES as readonly string[]).includes(v.state)) err('state', 'Choose the state where the employee works.');
  const state = (STATE_CODES as readonly string[]).includes(v.state) ? states[v.state as StateCode] : undefined;

  // Period
  const frequency = (PAY_FREQUENCIES as readonly string[]).includes(v.frequency) ? (v.frequency as PayFrequency) : undefined;
  if (!frequency) err('frequency', 'Choose how often you pay.');
  const periodStart = date('periodStart', v.periodStart, 'period start date');
  const periodEnd = date('periodEnd', v.periodEnd, 'period end date');
  const payDate = date('payDate', v.payDate, 'pay date');
  if (periodStart && periodEnd && periodEnd < periodStart) err('periodEnd', 'The period end must be on or after the period start.');
  if (payDate && Number(payDate.slice(0, 4)) !== taxYear) err('payDate', `The pay date must be in ${taxYear}. Only ${taxYear} tax tables are loaded.`);

  // Pay
  const payType = v.payType === 'hourly' ? 'hourly' : 'tipped';
  const rate = money('rate', v.rate, 'the hourly cash wage', { required: true, positive: true });

  if (v.weeks.length === 0) err('add-week', 'Add at least one workweek.');
  if (v.weeks.length > MAX_WEEKS) err('add-week', `At most ${MAX_WEEKS} workweeks.`);
  const daily = state?.overtime.daily != null;
  let cashTipsTotal = 0n;
  let cardTipsTotal = 0n;
  const ends = new Set<string>();
  const workweeks = v.weeks.map((w, i) => {
    const id = (f: keyof WeekValues): string => weekFieldId(i, f);
    const end = date(id('end'), w.end, `last day of workweek ${i + 1}`);
    if (end) {
      if (Number(end.slice(0, 4)) !== taxYear) err(id('end'), `Workweek ${i + 1} must end in ${taxYear}.`);
      else if (periodStart && end < periodStart) err(id('end'), `Workweek ${i + 1} ends before the pay period starts.`);
      if (ends.has(end)) err(id('end'), `Workweek ${i + 1} has the same last day as another workweek.`);
      ends.add(end);
    }
    const hoursWorked = hoursStr(id('hours'), w.hours, `hours worked in workweek ${i + 1}`, true);
    let hoursOverDailyLimit: string | undefined;
    if (daily) {
      hoursOverDailyLimit = hoursStr(id('daily'), w.daily, `hours over 8 in a day, workweek ${i + 1}`, false);
      if (cmp(parseDecimal(hoursOverDailyLimit), parseDecimal(hoursWorked)) > 0) err(id('daily'), `Hours over 8 in a day cannot be more than the hours worked in workweek ${i + 1}.`);
    }
    const cashTips = payType === 'tipped' ? money(id('cashTips'), w.cashTips, `cash tips in workweek ${i + 1}`) : 0n;
    const cardTips = payType === 'tipped' ? money(id('cardTips'), w.cardTips, `card tips in workweek ${i + 1}`) : 0n;
    const serviceCharges = money(id('service'), w.service, `service charges in workweek ${i + 1}`);
    cashTipsTotal += cashTips;
    cardTipsTotal += cardTips;
    return { hoursWorked, cashRatePerHour: rate, tipsReceived: cashTips + cardTips, serviceCharges, endDate: end, ...(hoursOverDailyLimit !== undefined ? { hoursOverDailyLimit } : {}) };
  });

  // W-4
  const filingStatus = (FILING_STATUSES as readonly string[]).includes(v.filingStatus) ? (v.filingStatus as FilingStatus) : undefined;
  if (!filingStatus) err('filingStatus', 'Choose the filing status from Step 1(c).');
  const w4 = {
    filingStatus: filingStatus ?? 'single_mfs',
    step2Checked: v.step2,
    step3Credits: money('step3', v.step3, 'the Step 3 amount'),
    step4aOtherIncome: money('step4a', v.step4a, 'the Step 4(a) amount'),
    step4bDeductions: money('step4b', v.step4b, 'the Step 4(b) amount'),
    step4cExtra: money('step4c', v.step4c, 'the Step 4(c) amount'),
    exempt: v.exempt,
  };
  const ytdWagesBefore = money('ytd', v.ytd, 'year-to-date wages');

  // Deductions: a row with neither label nor amount is ignored.
  if (v.deductions.length > MAX_DEDUCTIONS) err('add-deduction', `At most ${MAX_DEDUCTIONS} deductions.`);
  const deductions = v.deductions.flatMap((dd, i) => {
    if (dd.label.trim() === '' && dd.amount.trim() === '') return [];
    const label = dd.label.trim();
    if (label === '') err(deductionFieldId(i, 'label'), `Say what deduction ${i + 1} is for.`);
    const amount = money(deductionFieldId(i, 'amount'), dd.amount, `deduction ${i + 1}`, { required: true });
    return [{ label: label || `Deduction ${i + 1}`, amount }];
  });

  if (errors.length > 0 || !state || !frequency) return { ok: false, errors };

  const paidAtShift = v.cardTipsPaidAtShift;
  return {
    ok: true,
    value: {
      input: {
        frequency,
        w4,
        ytdWagesBefore,
        workweeks,
        state,
        deductions,
        tipCredit: payType === 'tipped',
        tips: {
          alreadyReceived: cashTipsTotal + (paidAtShift ? cardTipsTotal : 0n),
          paidOnThisCheck: paidAtShift ? 0n : cardTipsTotal,
        },
      },
      meta: {
        employerName: v.employerName.trim(),
        employerAddress: v.employerAddress.trim(),
        employeeName: v.employeeName.trim(),
        periodStart,
        periodEnd,
        payDate,
        payType,
        rate,
      },
    },
  };
}

function cap(s: string): string {
  const t = s.replace(/^the /, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
