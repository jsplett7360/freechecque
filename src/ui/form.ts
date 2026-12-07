/**
 * Form values (plain strings, as typed) -> validated engine input. Pure: no DOM, so it is unit-tested.
 * No field is required (Item 3): a blank field gets a documented default, and every default that is
 * used is added to `assumptions`, which the page and the pay stub list. Impossible values (negative
 * amounts, text in number boxes, more than 168 hours, dates out of order or outside the tax year) are
 * still errors. Every error names the field id it belongs to.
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
  NY_DEFAULTS,
  NY_FILING_STATUSES,
  NY_JOBS,
  NY_REGIONS,
  NY_RESIDENCES,
  type Cents,
  type NyFilingStatus,
  type NyJob,
  type NyOptions,
  type NyRegion,
  type NyResidence,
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
  /** New York: days the workday spanned more than 10 hours. */
  spread?: string;
}

/** New York fields (shown only when New York is chosen). */
export interface NyValues {
  region: string;
  job: string;
  residence: string;
  worksInYonkers: boolean;
  status: string;
  allowNys: string;
  allowNyc: string;
  extraNys: string;
  extraNyc: string;
  extraYonkers: string;
  pfl: boolean;
  dbl: boolean;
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
  ny?: NyValues;
}

export interface FieldError {
  /** Element id, e.g. "rate" or "week-2-hours". */
  field: string;
  message: string;
}

export interface Parsed {
  input: PaycheckInput;
  /** Every default used, in plain words (shown on screen and printed on the stub). */
  assumptions: string[];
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

/** Pay frequency used when none is chosen (the most common US pay frequency). */
export const DEFAULT_FREQUENCY: PayFrequency = 'biweekly';

/** Text of each default, so tests and the page use the same words. */
export const ASSUMPTION = {
  noState: 'No state chosen: state taxes not calculated; federal wage rules only.',
  noFrequency: 'Pay frequency not chosen: biweekly (every two weeks) used for withholding.',
  noPayDate: (y: number): string => `No pay date: ${y} tax tables used.`,
  noWeekDate: (date: string): string => `Workweek last day not given: ${date} used to pick the state minimum wage.`,
  noRate: 'Hourly wage blank: counted as $0; pay is topped up to the minimum wage.',
  noFilingStatus: 'No filing status: Single or Married filing separately (IRS rule when there is no Form W-4).',
  noYtd: 'Year-to-date wages blank: $0 used (Social Security cap and Additional Medicare assume no earlier pay this year).',
  noDeductionLabel: (n: number): string => `Deduction ${n} has no label.`,
  nyRegion: 'New York work region not chosen: New York City used (the highest minimum wage, so pay is never short).',
  nyJob: 'New York job type not chosen: food service worker (wait staff, bartender, busser) used for the tip credit.',
  nyResidence: 'Where the employee lives not chosen: outside New York City and Yonkers (no city resident tax).',
  nyStatus: 'No Form IT-2104: Single used for New York withholding (our choice, as for a missing W-4).',
  nyAllowances: 'IT-2104 allowances blank: 0 used (IT-2104 instructions: with no IT-2104 the employer may use zero).',
  nyPflYtd: 'Paid Family Leave yearly maximum: earlier checks this year are assumed to have had Paid Family Leave deducted at the same rate.',
} as const;

export const MAX_WEEKS = 6;
export const MAX_DEDUCTIONS = 5;
const MAX_MONEY = 100_000_00n; // $100,000.00 per field: a typo guard, not a tax number
const MAX_HOURS = rat(168n); // hours in a week

export const weekFieldId = (i: number, f: keyof WeekValues): string => `week-${i + 1}-${f}`;
/** Element ids of the New York fields. */
export const NY_FIELD = {
  region: 'nyRegion',
  job: 'nyJob',
  residence: 'nyResidence',
  worksInYonkers: 'nyWorksInYonkers',
  status: 'nyStatus',
  allowNys: 'nyAllowNys',
  allowNyc: 'nyAllowNyc',
  extraNys: 'nyExtraNys',
  extraNyc: 'nyExtraNyc',
  extraYonkers: 'nyExtraYonkers',
  pfl: 'nyPfl',
  dbl: 'nyDbl',
} as const satisfies Record<keyof NyValues, string>;
const MAX_ALLOWANCES = 99n; // typo guard (IT-2104 has two-digit boxes)
export const deductionFieldId = (i: number, f: 'label' | 'amount'): string => `deduction-${i + 1}-${f}`;

/** Weeks a pay period usually covers, for the default number of workweek rows. */
export const DEFAULT_WEEKS: Record<PayFrequency, number> = { weekly: 1, biweekly: 2, semimonthly: 2, monthly: 4 };

export function parseForm(v: FormValues, states: Record<StateCode, StateData>, taxYear: number): { ok: true; value: Parsed } | { ok: false; errors: FieldError[] } {
  const errors: FieldError[] = [];
  const err = (field: string, message: string): void => {
    errors.push({ field, message });
  };

  /** Blank counts as $0. */
  const money = (field: string, raw: string, label: string): Cents => {
    const s = raw.trim().replace(/^\$/, '').replace(/,/g, '');
    if (s === '') return 0n;
    let c: Cents;
    try {
      c = dollarsToCents(s);
    } catch {
      err(field, `${cap(label)} must be a dollar amount like 12.50 (at most 2 decimals).`);
      return 0n;
    }
    if (c < 0n) err(field, `${cap(label)} cannot be negative.`);
    else if (c > MAX_MONEY) err(field, `${cap(label)} looks too large. Check the amount.`);
    return c;
  };

  /** Blank counts as 0 hours. */
  const hoursStr = (field: string, raw: string, label: string): string => {
    const s = raw.trim();
    if (s === '') return '0';
    if (!/^\d+(\.\d{1,2})?$/.test(s)) {
      err(field, `${cap(label)} must be a number like 40 or 37.5.`);
      return '0';
    }
    if (cmp(parseDecimal(s), MAX_HOURS) > 0) err(field, `${cap(label)} cannot be more than 168 in a week.`);
    return s;
  };

  /** Optional date: '' when blank; an error only when something unreadable was typed. */
  const date = (field: string, raw: string, label: string): string => {
    const t = raw.trim();
    if (t === '') return '';
    if (!isValidDate(t)) {
      err(field, `The ${label} is not a real date. Use the date picker or leave it blank.`);
      return '';
    }
    return t;
  };
  /** Blank counts as 0; whole numbers from 0 to max. */
  const count = (field: string, raw: string | undefined, label: string, maxN: bigint): bigint => {
    const s = (raw ?? '').trim();
    if (s === '') return 0n;
    if (!/^\d{1,3}$/.test(s)) {
      err(field, `${cap(label)} must be a whole number like 0, 1 or 2.`);
      return 0n;
    }
    const n = BigInt(s);
    if (n > maxN) err(field, `${cap(label)} cannot be more than ${maxN}.`);
    return n;
  };
  const assumptions: string[] = [];

  // Who
  const state = (STATE_CODES as readonly string[]).includes(v.state) ? states[v.state as StateCode] : undefined;
  if (v.state.trim() !== '' && !state) err('state', 'Choose a state from the list.');
  if (!state) assumptions.push(ASSUMPTION.noState);

  // Period
  let frequency = (PAY_FREQUENCIES as readonly string[]).includes(v.frequency) ? (v.frequency as PayFrequency) : undefined;
  if (!frequency) {
    frequency = DEFAULT_FREQUENCY;
    assumptions.push(ASSUMPTION.noFrequency);
  }
  const periodStart = date('periodStart', v.periodStart, 'period start date');
  const periodEnd = date('periodEnd', v.periodEnd, 'period end date');
  const payDate = date('payDate', v.payDate, 'pay date');
  if (periodStart && periodEnd && periodEnd < periodStart) err('periodEnd', 'The period end must be on or after the period start.');
  if (payDate && Number(payDate.slice(0, 4)) !== taxYear) err('payDate', `The pay date must be in ${taxYear}. Only ${taxYear} tax tables are loaded.`);
  if (!payDate) assumptions.push(ASSUMPTION.noPayDate(taxYear));

  // Pay
  const payType = v.payType === 'hourly' ? 'hourly' : 'tipped';
  const rate = money('rate', v.rate, 'the hourly cash wage');
  if (v.rate.trim() === '') assumptions.push(ASSUMPTION.noRate);

  if (v.weeks.length > MAX_WEEKS) err('add-week', `At most ${MAX_WEEKS} workweeks.`);
  const weekValues: WeekValues[] = v.weeks.length > 0 ? v.weeks : [{ end: '', hours: '', daily: '', cashTips: '', cardTips: '', service: '' }];
  // A blank workweek date (needed only to pick the state's minimum wage): the period end, else the pay
  // date, else the last day of the state's highest-minimum-wage period this year (better for the employee).
  let weekDateDefault = '';
  if (state) {
    const inYear = (dt: string): boolean => dt !== '' && Number(dt.slice(0, 4)) === taxYear;
    const best = state.wagePeriods.reduce((a, b) => (b.minimumWage >= a.minimumWage ? b : a));
    weekDateDefault = inYear(periodEnd) ? periodEnd : inYear(payDate) ? payDate : best.to;
  }
  let usedWeekDefault = false;
  const daily = state?.overtime.daily != null;
  let cashTipsTotal = 0n;
  let cardTipsTotal = 0n;
  const ends = new Set<string>();
  const workweeks = weekValues.map((w, i) => {
    const id = (f: keyof WeekValues): string => weekFieldId(i, f);
    let end = date(id('end'), w.end, `last day of workweek ${i + 1}`);
    if (end) {
      if (Number(end.slice(0, 4)) !== taxYear) err(id('end'), `Workweek ${i + 1} must end in ${taxYear}.`);
      else if (periodStart && end < periodStart) err(id('end'), `Workweek ${i + 1} ends before the pay period starts.`);
      if (ends.has(end)) err(id('end'), `Workweek ${i + 1} has the same last day as another workweek.`);
      ends.add(end);
    } else if (w.end.trim() === '' && weekDateDefault) {
      end = weekDateDefault;
      usedWeekDefault = true;
    }
    const hoursWorked = hoursStr(id('hours'), w.hours, `hours worked in workweek ${i + 1}`);
    let hoursOverDailyLimit: string | undefined;
    if (daily) {
      hoursOverDailyLimit = hoursStr(id('daily'), w.daily, `hours over 8 in a day, workweek ${i + 1}`);
      if (cmp(parseDecimal(hoursOverDailyLimit), parseDecimal(hoursWorked)) > 0) err(id('daily'), `Hours over 8 in a day cannot be more than the hours worked in workweek ${i + 1}.`);
    }
    const cashTips = payType === 'tipped' ? money(id('cashTips'), w.cashTips, `cash tips in workweek ${i + 1}`) : 0n;
    const cardTips = payType === 'tipped' ? money(id('cardTips'), w.cardTips, `card tips in workweek ${i + 1}`) : 0n;
    const serviceCharges = money(id('service'), w.service, `service charges in workweek ${i + 1}`);
    const spreadOfHoursDays = state?.ny ? count(id('spread'), w.spread, `days over 10 hours in workweek ${i + 1}`, 7n) : 0n;
    cashTipsTotal += cashTips;
    cardTipsTotal += cardTips;
    return {
      hoursWorked,
      cashRatePerHour: rate,
      tipsReceived: cashTips + cardTips,
      serviceCharges,
      ...(end ? { endDate: end } : {}),
      ...(hoursOverDailyLimit !== undefined ? { hoursOverDailyLimit } : {}),
      ...(spreadOfHoursDays > 0n ? { spreadOfHoursDays } : {}),
    };
  });
  if (usedWeekDefault) assumptions.push(ASSUMPTION.noWeekDate(weekDateDefault));

  // W-4
  // No status: Pub. 15 treats a new employee with no Form W-4 as Single or Married filing separately.
  const filingStatus = (FILING_STATUSES as readonly string[]).includes(v.filingStatus) ? (v.filingStatus as FilingStatus) : undefined;
  if (!filingStatus && !v.exempt) assumptions.push(ASSUMPTION.noFilingStatus);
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
  if (v.ytd.trim() === '') assumptions.push(ASSUMPTION.noYtd);

  // New York (IT-2104, region, job type). Each blank choice gets a listed default.
  let ny: NyOptions | undefined;
  if (state?.ny) {
    const n = v.ny ?? { region: '', job: '', residence: '', worksInYonkers: false, status: '', allowNys: '', allowNyc: '', extraNys: '', extraNyc: '', extraYonkers: '', pfl: true, dbl: true };
    const pick = <T extends string>(list: readonly T[], raw: string, dflt: T, note: string | null): T => {
      if ((list as readonly string[]).includes(raw)) return raw as T;
      if (note) assumptions.push(note);
      return dflt;
    };
    const region = pick<NyRegion>(NY_REGIONS, n.region, NY_DEFAULTS.region, ASSUMPTION.nyRegion);
    // Hourly (not tipped) staff: the job type only matters for the tip credit, which is off anyway.
    const job = pick<NyJob>(NY_JOBS, n.job, payType === 'hourly' ? 'not-tipped' : NY_DEFAULTS.job, payType === 'hourly' ? null : ASSUMPTION.nyJob);
    const residence = pick<NyResidence>(NY_RESIDENCES, n.residence, NY_DEFAULTS.residence, ASSUMPTION.nyResidence);
    const status = pick<NyFilingStatus>(NY_FILING_STATUSES, n.status, NY_DEFAULTS.status, ASSUMPTION.nyStatus);
    if (n.allowNys.trim() === '' || (residence === 'nyc' && n.allowNyc.trim() === '')) assumptions.push(ASSUMPTION.nyAllowances);
    ny = {
      region,
      job,
      residence,
      worksInYonkers: n.worksInYonkers,
      status,
      allowancesNys: count(NY_FIELD.allowNys, n.allowNys, 'New York State allowances', MAX_ALLOWANCES),
      allowancesNyc: count(NY_FIELD.allowNyc, n.allowNyc, 'New York City allowances', MAX_ALLOWANCES),
      extraNys: money(NY_FIELD.extraNys, n.extraNys, 'extra New York State withholding'),
      extraNyc: residence === 'nyc' ? money(NY_FIELD.extraNyc, n.extraNyc, 'extra New York City withholding') : 0n,
      extraYonkers: residence === 'yonkers' || n.worksInYonkers ? money(NY_FIELD.extraYonkers, n.extraYonkers, 'extra Yonkers withholding') : 0n,
      deductPfl: n.pfl,
      deductDbl: n.dbl,
    };
    if (n.pfl && ytdWagesBefore > 0n) assumptions.push(ASSUMPTION.nyPflYtd);
  }

  // Deductions: a row with neither label nor amount is ignored.
  if (v.deductions.length > MAX_DEDUCTIONS) err('add-deduction', `At most ${MAX_DEDUCTIONS} deductions.`);
  const deductions = v.deductions.flatMap((dd, i) => {
    if (dd.label.trim() === '' && dd.amount.trim() === '') return [];
    const label = dd.label.trim();
    if (label === '') assumptions.push(ASSUMPTION.noDeductionLabel(i + 1));
    const amount = money(deductionFieldId(i, 'amount'), dd.amount, `deduction ${i + 1}`);
    return [{ label: label || `Deduction ${i + 1}`, amount }];
  });

  if (errors.length > 0) return { ok: false, errors };

  const paidAtShift = v.cardTipsPaidAtShift;
  return {
    ok: true,
    value: {
      assumptions,
      input: {
        frequency,
        w4,
        ytdWagesBefore,
        workweeks,
        ...(state ? { state } : {}),
        ...(ny ? { ny } : {}),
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
