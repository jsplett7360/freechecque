/**
 * One paycheck, federal only: workweek pay (tipped-wage rules) + reported tips, then federal income tax,
 * Social Security, Medicare and Additional Medicare, then the Pub. 15 (2026) section 6 ordering rule
 * when the employer does not hold enough of the employee's money to withhold everything:
 *   1. withhold on regular wages and other compensation
 *   2. withhold Social Security and Medicare on tips
 *   3. withhold income tax on tips
 * Uncollected Social Security / Medicare go on Form W-2 box 12 codes A / B; uncollected Additional
 * Medicare is not reported in box 12. Net pay is never negative.
 *
 * Tips and wages are combined for income tax (tips treated as regular wages, Pub. 15 sec. 7 option).
 * With a state (data/<year>/states/XX.json), each workweek uses the combined federal + state wage rules for
 * the 7 days ending on its endDate (state.ts), and the result lists state income tax (none for the Phase 1
 * no-income-tax states) and every state deduction this tool does NOT calculate.
 * After-tax deductions come out of what is left after taxes, never making net pay negative.
 * New York (ny.ts): State, New York City and Yonkers withholding, Paid Family Leave and disability are taken
 * after the federal taxes and before after-tax deductions; wage rules follow the chosen region and job type,
 * service employees below the weekly tip threshold get no tip credit that week, and spread-of-hours pay is added.
 * Out of scope: other local taxes, pre-tax deductions, employer-side taxes, the 22% flat rate.
 */
import { type Cents, cmp, mul, parseDecimal, rat, roundToCent, fromCents, ZERO } from './money.ts';
import type { FederalData, PayFrequency, StateCode, StateData, StateNote, TippedWageData } from './data.ts';
import { assertSameYear } from './data.ts';
import { federalIncomeTax, type W4, type IncomeTaxResult } from './federal-income-tax.ts';
import { fica } from './fica.ts';
import { tippedWorkweek, type WorkweekInput, type WorkweekResult } from './tipped-wage.ts';
import { nyTipThresholdOn, stateForJob, workweekRules } from './state.ts';
import { NY_DEFAULTS, nyTaxes, weeksInPeriod, type NyOptions, type NyTaxCode, type NyTaxes } from './ny.ts';

export interface PaycheckWorkweek extends WorkweekInput {
  /** Last day of the 7-day workweek (YYYY-MM-DD). Required when a state is given. */
  endDate?: string;
  /** New York: days this workweek whose workday spanned more than 10 hours (spread of hours, 146-1.6). */
  spreadOfHoursDays?: bigint;
}

export interface Deduction {
  label: string;
  amount: Cents;
}

export interface PaycheckInput {
  frequency: PayFrequency;
  w4: W4;
  /** Social Security / Medicare wages (incl. tips) this employer paid this calendar year before this check. */
  ytdWagesBefore: Cents;
  /** Whole workweeks in this pay period. */
  workweeks: PaycheckWorkweek[];
  /** Work state. Without it, federal rules only (Item 1 behaviour). */
  state?: StateData;
  /** New York options (ignored for other states); NY_DEFAULTS when absent. */
  ny?: NyOptions;
  /** After-tax deductions (uniform, advance repayment, ...). */
  deductions?: Deduction[];
  /**
   * Does the employer take a tip credit? Default true. False for non-tipped staff: no tip credit is
   * taken, so any rate below the minimum wage shows as a minimum-wage shortfall, not tip make-up pay.
   */
  tipCredit?: boolean;
  /** Salary, bonus or other wages paid as regular wages this period, in cents. */
  otherWages?: Cents;
  tips: {
    /** Reported tips the employee already has (cash tips, charged tips paid out at the shift). */
    alreadyReceived: Cents;
    /** Reported charged tips the employer pays out on this check. */
    paidOnThisCheck: Cents;
  };
  /**
   * May taxes be withheld from the tips paid on this check? Default true (the employee makes those funds
   * available, Pub. 15 sec. 6). If false, only the employer-paid wages fund the withholding.
   */
  withholdFromTipsPaidOnCheck?: boolean;
}

export interface EarningsLine {
  code: 'regular' | 'overtime' | 'spread-of-hours' | 'minimum-wage-shortfall' | 'tip-make-up' | 'service-charges' | 'other-wages' | 'tips-received' | 'tips-on-check';
  amount: Cents;
}

export interface TaxAmounts {
  federalIncomeTax: Cents;
  socialSecurity: Cents;
  medicare: Cents;
  additionalMedicare: Cents;
}

export type PaycheckWarning =
  | 'uncollected-taxes-on-tips'
  | 'uncollected-taxes-on-wages'
  | 'workweek-tips-differ-from-reported-tips'
  | 'workweek-spans-rate-change'
  | 'deductions-exceed-pay'
  | 'uncollected-state-taxes'
  | 'ny-tips-below-service-threshold';

export interface PaycheckResult {
  taxYear: number;
  earnings: EarningsLine[]; // non-zero lines only
  employerPaidWages: Cents;
  tipsTotal: Cents;
  grossWages: Cents; // employer-paid wages + all reported tips (federal taxable and FICA wages)
  taxesDue: TaxAmounts;
  taxesWithheld: TaxAmounts;
  uncollected: TaxAmounts & { w2Box12CodeA: Cents; w2Box12CodeB: Cents };
  netPay: Cents; // employer-paid wages + tips on this check - taxes withheld - deductions taken
  deductions: (Deduction & { taken: Cents })[];
  state: PaycheckState | null;
  /** The wage rules each workweek used (federal, or federal + state). */
  workweekRules: TippedWageData[];
  incomeTax: IncomeTaxResult;
  workweeks: WorkweekResult[];
  warnings: (PaycheckWarning | WorkweekResult['warnings'][number])[];
}

export interface StateTaxLine {
  code: NyTaxCode;
  due: Cents;
  withheld: Cents;
}

export interface PaycheckState {
  code: StateCode;
  name: string;
  /** State and local income tax withheld (0 for states without one). */
  incomeTax: Cents;
  /** Each state or local tax and contribution, in the order withheld (empty for states without any). */
  taxes: StateTaxLine[];
  /** New York details for the "why" text: options used and how each amount was figured. */
  ny: (NyTaxes & { options: NyOptions }) | null;
  incomeTaxNote: string;
  incomeTaxSource: { title: string; url: string };
  notIncluded: (StateNote & { url: string })[];
  localMinimumWages: { note: string; url: string } | null;
}

const nn = (name: string, v: Cents): void => {
  if (v < 0n) throw new RangeError(`${name} cannot be negative`);
};
const minB = (a: bigint, b: bigint): bigint => (a < b ? a : b);

export function paycheck(input: PaycheckInput, federal: FederalData, tipped: TippedWageData): PaycheckResult {
  assertSameYear(federal, tipped);
  const otherWages = input.otherWages ?? 0n;
  nn('other wages', otherWages);
  nn('year-to-date wages', input.ytdWagesBefore);
  nn('tips already received', input.tips.alreadyReceived);
  nn('tips paid on this check', input.tips.paidOnThisCheck);

  const deductions = input.deductions ?? [];
  for (const d of deductions) nn(`deduction "${d.label}"`, d.amount);
  const st = input.state;
  if (st) assertSameYear(federal, st);
  const nyOpt: NyOptions | null = st?.ny ? (input.ny ?? NY_DEFAULTS) : null;
  const stJob = st && nyOpt ? stateForJob(st, nyOpt.region, nyOpt.job) : st;
  const warnings: PaycheckResult['warnings'] = [];
  const rulesUsed = input.workweeks.map((w) => {
    if (!stJob) return tipped;
    if (!w.endDate) throw new RangeError('each workweek needs an endDate when a state is given');
    const r = workweekRules(tipped, stJob, w.endDate);
    if (r.spansRateChange && !warnings.includes('workweek-spans-rate-change')) warnings.push('workweek-spans-rate-change');
    return r.rules;
  });
  const noTipCredit = (i: number): void => {
    const r = rulesUsed[i]!;
    rulesUsed[i] = { ...r, maximumTipCredit: 0n, minimumCashWageTipped: r.minimumWage };
  };
  if (input.tipCredit === false) {
    for (let i = 0; i < rulesUsed.length; i++) noTipCredit(i);
  } else if (st && nyOpt) {
    // NY service employees: no tip credit in a week whose average tips per hour are below the threshold (146-1.3(a)).
    input.workweeks.forEach((w, i) => {
      const threshold = nyTipThresholdOn(st, nyOpt.region, nyOpt.job, w.endDate!);
      const h = parseDecimal(w.hoursWorked);
      if (threshold === null || rulesUsed[i]!.maximumTipCredit === 0n || cmp(h, ZERO) <= 0) return;
      if (cmp(fromCents(w.tipsReceived), mul(h, fromCents(threshold))) < 0) {
        noTipCredit(i);
        if (!warnings.includes('ny-tips-below-service-threshold')) warnings.push('ny-tips-below-service-threshold');
      }
    });
  }
  const weeks = input.workweeks.map((w, i) => tippedWorkweek(w, rulesUsed[i]!));
  const sum = (f: (w: WorkweekResult) => Cents): Cents => weeks.reduce((s, w) => s + f(w), 0n);

  // NY spread of hours: one extra hour at the basic minimum wage per long day; not in the regular rate (146-1.6).
  let spread = 0n;
  input.workweeks.forEach((w, i) => {
    const days = w.spreadOfHoursDays ?? 0n;
    if (days === 0n) return;
    if (!st?.ny) throw new RangeError('spread-of-hours days apply to New York only');
    if (days < 0n || days > 7n) throw new RangeError('spread-of-hours days must be 0 to 7 in a workweek');
    spread += roundToCent(mul(mul(rat(days), st.ny.spreadOfHours.extraHoursAtMinimumWage), fromCents(rulesUsed[i]!.minimumWage)));
  });

  const earnings: EarningsLine[] = [
    { code: 'regular', amount: sum((w) => w.regularRatePay) },
    { code: 'overtime', amount: sum((w) => w.overtimePay) },
    { code: 'spread-of-hours', amount: spread },
    { code: 'minimum-wage-shortfall', amount: sum((w) => w.minimumWageShortfall) },
    { code: 'tip-make-up', amount: sum((w) => w.makeUpPay) },
    { code: 'service-charges', amount: sum((w) => w.serviceCharges) },
    { code: 'other-wages', amount: otherWages },
    { code: 'tips-received', amount: input.tips.alreadyReceived },
    { code: 'tips-on-check', amount: input.tips.paidOnThisCheck },
  ];
  const employerPaidWages = sum((w) => w.employerPaid) + spread + otherWages;
  const tipsTotal = input.tips.alreadyReceived + input.tips.paidOnThisCheck;
  const grossWages = employerPaidWages + tipsTotal;

  for (const w of weeks) for (const x of w.warnings) if (!warnings.includes(x)) warnings.push(x);
  if (weeks.length > 0 && input.workweeks.reduce((s, w) => s + w.tipsReceived, 0n) !== tipsTotal) {
    warnings.push('workweek-tips-differ-from-reported-tips');
  }

  // Taxes on wages alone, and on wages + tips; the difference is the tax on tips.
  const itWages = federalIncomeTax(employerPaidWages, input.frequency, input.w4, federal);
  const itAll = federalIncomeTax(grossWages, input.frequency, input.w4, federal);
  const fWages = fica({ wages: employerPaidWages, ytdWagesBefore: input.ytdWagesBefore }, federal);
  const fAll = fica({ wages: grossWages, ytdWagesBefore: input.ytdWagesBefore }, federal);

  const due = {
    wages: { fit: itWages.withholding, ss: fWages.socialSecurity, med: fWages.medicare, addl: fWages.additionalMedicare },
    tips: {
      fit: itAll.withholding > itWages.withholding ? itAll.withholding - itWages.withholding : 0n,
      ss: fAll.socialSecurity - fWages.socialSecurity,
      med: fAll.medicare - fWages.medicare,
      addl: fAll.additionalMedicare - fWages.additionalMedicare,
    },
  };

  // Ordering rule. Within step 1, FICA is taken before income tax (no IRS order stated; documented choice).
  let funds = employerPaidWages + (input.withholdFromTipsPaidOnCheck === false ? 0n : input.tips.paidOnThisCheck);
  const take = (amount: Cents): Cents => {
    const t = minB(amount, funds);
    funds -= t;
    return t;
  };
  const got = {
    wages: { ss: take(due.wages.ss), med: take(due.wages.med), addl: take(due.wages.addl), fit: take(due.wages.fit) },
    tips: { ss: 0n, med: 0n, addl: 0n, fit: 0n },
  };
  got.tips.ss = take(due.tips.ss);
  got.tips.med = take(due.tips.med);
  got.tips.addl = take(due.tips.addl);
  got.tips.fit = take(due.tips.fit);

  const taxesDue: TaxAmounts = {
    federalIncomeTax: due.wages.fit + due.tips.fit,
    socialSecurity: due.wages.ss + due.tips.ss,
    medicare: due.wages.med + due.tips.med,
    additionalMedicare: due.wages.addl + due.tips.addl,
  };
  const taxesWithheld: TaxAmounts = {
    federalIncomeTax: got.wages.fit + got.tips.fit,
    socialSecurity: got.wages.ss + got.tips.ss,
    medicare: got.wages.med + got.tips.med,
    additionalMedicare: got.wages.addl + got.tips.addl,
  };
  const uncollectedWages =
    due.wages.ss - got.wages.ss + (due.wages.med - got.wages.med) + (due.wages.addl - got.wages.addl) + (due.wages.fit - got.wages.fit);
  if (uncollectedWages > 0n) warnings.push('uncollected-taxes-on-wages');
  const uncollectedTips = due.tips.ss - got.tips.ss + (due.tips.med - got.tips.med) + (due.tips.addl - got.tips.addl) + (due.tips.fit - got.tips.fit);
  if (uncollectedTips > 0n) warnings.push('uncollected-taxes-on-tips');

  const withheldFederal = taxesWithheld.federalIncomeTax + taxesWithheld.socialSecurity + taxesWithheld.medicare + taxesWithheld.additionalMedicare;

  // State and local taxes and contributions, after the federal ones.
  let nyResult: NyTaxes | null = null;
  const stateTaxes: StateTaxLine[] = [];
  if (st && nyOpt && st.ny && st.incomeTax.type === 'ny') {
    const weeksCovered = input.workweeks.length > 0 ? rat(BigInt(input.workweeks.length)) : weeksInPeriod(st.incomeTax, input.frequency);
    nyResult = nyTaxes(st.incomeTax, st.ny, nyOpt, input.frequency, grossWages, input.ytdWagesBefore, weeksCovered);
    for (const l of nyResult.lines) stateTaxes.push({ ...l, withheld: take(l.due) });
    if (stateTaxes.some((l) => l.withheld < l.due)) warnings.push('uncollected-state-taxes');
  }
  const withheldState = stateTaxes.reduce((s, l) => s + l.withheld, 0n);
  const withheldTotal = withheldFederal + withheldState;

  // After-tax deductions from what is left (funds only shrink, so net pay cannot go negative).
  const deductionsTaken = deductions.map((d) => ({ ...d, taken: take(d.amount) }));
  const deductedTotal = deductionsTaken.reduce((s, d) => s + d.taken, 0n);
  if (deductionsTaken.some((d) => d.taken < d.amount)) warnings.push('deductions-exceed-pay');

  const srcOf = (s: StateData, id: string): { title: string; url: string } => {
    const r = s.sources[id];
    if (!r) throw new Error(`${s.state}: source ${id} missing`);
    return { title: r.title, url: r.url };
  };
  const state: PaycheckState | null = st
    ? {
        code: st.state,
        name: st.name,
        incomeTax: stateTaxes.filter((l) => l.code !== 'ny-pfl' && l.code !== 'ny-dbl').reduce((s, l) => s + l.withheld, 0n),
        taxes: stateTaxes,
        ny: nyResult && nyOpt ? { ...nyResult, options: nyOpt } : null,
        incomeTaxNote: st.incomeTax.note,
        incomeTaxSource: srcOf(st, st.incomeTax.src),
        notIncluded: st.notIncluded.map((n) => ({ ...n, url: srcOf(st, n.src).url })),
        localMinimumWages: st.localMinimumWages ? { note: st.localMinimumWages.note, url: srcOf(st, st.localMinimumWages.src).url } : null,
      }
    : null;

  return {
    taxYear: federal.taxYear,
    earnings: earnings.filter((e) => e.amount !== 0n),
    employerPaidWages,
    tipsTotal,
    grossWages,
    taxesDue,
    taxesWithheld,
    uncollected: {
      federalIncomeTax: taxesDue.federalIncomeTax - taxesWithheld.federalIncomeTax,
      socialSecurity: taxesDue.socialSecurity - taxesWithheld.socialSecurity,
      medicare: taxesDue.medicare - taxesWithheld.medicare,
      additionalMedicare: taxesDue.additionalMedicare - taxesWithheld.additionalMedicare,
      // Box 12 A/B are for uncollected SS / Medicare on tips (Pub. 15 sec. 6); Additional Medicare excluded.
      w2Box12CodeA: due.tips.ss - got.tips.ss,
      w2Box12CodeB: due.tips.med - got.tips.med,
    },
    netPay: employerPaidWages + input.tips.paidOnThisCheck - withheldTotal - deductedTotal,
    deductions: deductionsTaken,
    state,
    workweekRules: rulesUsed,
    incomeTax: itAll,
    workweeks: weeks,
    warnings,
  };
}
