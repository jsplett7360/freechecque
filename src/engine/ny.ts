/**
 * New York withholding and payroll deductions. Pure functions; every number comes from data/<year>/states/NY.json.
 *
 *   New York State   NYS-50-T-NYS Method II (exact calculation): net = wages - (deduction allowance +
 *                    allowances x exemption allowance); tax = (net - row start) x rate + amount to add.
 *                    Method III when the annualized net reaches the top-rate threshold: net x top rate.
 *   New York City    NYS-50-T-NYC Method II, same steps with the NYC tables (residents only).
 *   Yonkers          residents: the New York State amount x 16.75% (NYS-50-T-Y). Nonresidents who work in
 *                    Yonkers: (wages - exclusion for the wage line) x 0.50%, nothing on line 1 (Method VII).
 *   Paid Family Leave 0.432% of gross wages each pay period, up to the annual maximum.
 *   Disability (DBL) 0.5% of wages, at most $0.60 a week.
 *
 * Rounding: each amount is figured exactly and rounded once to the cent, half up. This reproduces the booklets'
 * worked examples (including the Yonkers resident examples, which multiply the unrounded State amount), except
 * two State examples where the booklet itself rounds a step the other way or misprints a rate (tests/2026/ny.test.ts).
 * IT-2104 extra amounts (lines 3-5) are added on top.
 */
import { type Cents, type Rat, add, cmp, mul, rat, roundToCent, ZERO } from './money.ts';
import type { NyAllowances, NyData, NyIncomeTax, NyJob, NyMarital, NyRegion, PayFrequency } from './data.ts';

/** IT-2104 filing status. "Married, but withhold at higher single rate" uses the single tables. */
export const NY_FILING_STATUSES = ['single', 'married', 'married-single-rate'] as const;
export type NyFilingStatus = (typeof NY_FILING_STATUSES)[number];
export const NY_RESIDENCES = ['elsewhere', 'nyc', 'yonkers'] as const;
export type NyResidence = (typeof NY_RESIDENCES)[number];

export interface NyOptions {
  region: NyRegion;
  job: NyJob;
  residence: NyResidence;
  /** Works in Yonkers (matters only for employees who do not live in Yonkers). */
  worksInYonkers: boolean;
  status: NyFilingStatus;
  /** IT-2104 line 1 (New York State) and line 2 (New York City) allowances. */
  allowancesNys: bigint;
  allowancesNyc: bigint;
  /** IT-2104 lines 3-5: extra withholding each pay period. */
  extraNys: Cents;
  extraNyc: Cents;
  extraYonkers: Cents;
  /** The employer deducts the employee's Paid Family Leave / disability contribution (allowed, not required). */
  deductPfl: boolean;
  deductDbl: boolean;
}

/** Used for any blank New York field; each is listed to the user (src/ui/form.ts). */
export const NY_DEFAULTS: NyOptions = {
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
};

export interface MethodResult {
  /** Wages minus the deduction and exemption allowances (never below 0). */
  netWages: Cents;
  method: 'II' | 'III';
  /** Exact amount before rounding (cents). */
  exact: Rat;
  /** Rounded to the cent, before any IT-2104 extra amount. */
  tax: Cents;
}

const marital = (s: NyFilingStatus): NyMarital => (s === 'married' ? 'married' : 'single');

function netWages(t: NyAllowances, m: NyMarital, f: PayFrequency, allowances: bigint, wages: Cents): Cents {
  if (allowances < 0n) throw new RangeError('allowances cannot be negative');
  const net = wages - (t.deductionAllowance[m][f] + allowances * t.exemptionAllowance[f]);
  return net > 0n ? net : 0n;
}

function methodII(t: NyAllowances, m: NyMarital, f: PayFrequency, net: Cents): Rat {
  if (net === 0n) return ZERO;
  // The last row whose start is at or below net (the booklet's last row ends where Method III starts).
  const rows = t.brackets[m][f];
  let row = rows[0]!;
  for (const r of rows) if (r.atLeast <= net) row = r;
  return add(rat(row.add), mul(row.rate, rat(net - row.atLeast)));
}

/** New York State withholding (Method II, or Method III at the top rates), before the IT-2104 extra amount. */
export function nysWithholding(it: NyIncomeTax, f: PayFrequency, status: NyFilingStatus, allowances: bigint, wages: Cents): MethodResult {
  const m = marital(status);
  const net = netWages(it.nys, m, f, allowances, wages);
  const m3 = it.nys.methodIII;
  const annual = net * m3.annualFactors[f];
  if (net > 0n && annual >= m3.annualNetAtLeast[m]) {
    const row = m3.rates.find((r) => r.lessThan === null || annual < r.lessThan)!;
    // (annualized net x rate) / pay periods = net x rate
    const exact = mul(row.rate, rat(net));
    return { netWages: net, method: 'III', exact, tax: roundToCent(exact) };
  }
  const exact = methodII(it.nys, m, f, net);
  return { netWages: net, method: 'II', exact, tax: roundToCent(exact) };
}

/** New York City resident withholding (Method II), before the IT-2104 extra amount. */
export function nycWithholding(it: NyIncomeTax, f: PayFrequency, status: NyFilingStatus, allowances: bigint, wages: Cents): MethodResult {
  const m = marital(status);
  const net = netWages(it.nyc, m, f, allowances, wages);
  const exact = methodII(it.nyc, m, f, net);
  return { netWages: net, method: 'II', exact, tax: roundToCent(exact) };
}

/** Yonkers resident: the exact New York State amount x 16.75%, rounded. */
export function yonkersResident(it: NyIncomeTax, nys: MethodResult): Cents {
  return roundToCent(mul(it.yonkers.residentShareOfStateTax, nys.exact));
}

/** Yonkers nonresident earnings tax (Method VII). exclusion null = wages on line 1, no tax. */
export function yonkersNonresident(it: NyIncomeTax, f: PayFrequency, wages: Cents): { exclusion: Cents | null; tax: Cents } {
  const row = it.yonkers.nonresidentExclusions[f].find((r) => wages >= r.atLeast && (r.lessThan === null || wages < r.lessThan))!;
  if (row.exclusion === null) return { exclusion: null, tax: 0n };
  return { exclusion: row.exclusion, tax: roundToCent(mul(it.yonkers.nonresidentRate, rat(wages - row.exclusion))) };
}

/**
 * Paid Family Leave for this check: 0.432% of gross wages, but not past the annual maximum. Earlier checks this
 * year are assumed to have been deducted at the same rate (house assumption, listed on the results).
 */
export function nyPfl(ny: NyData, gross: Cents, ytdBefore: Cents): { due: Cents; capped: boolean } {
  const { rate, annualMaximum } = ny.pfl;
  const full = roundToCent(mul(rate, rat(gross)));
  const before = roundToCent(mul(rate, rat(ytdBefore)));
  const left = annualMaximum > before ? annualMaximum - before : 0n;
  return full > left ? { due: left, capped: true } : { due: full, capped: false };
}

/** Disability (DBL): 0.5% of wages, at most the weekly maximum for each week the check covers. */
export function nyDbl(ny: NyData, gross: Cents, weeks: Rat): { due: Cents; capped: boolean } {
  const full = roundToCent(mul(ny.dbl.rate, rat(gross)));
  const cap = roundToCent(mul(weeks, rat(ny.dbl.weeklyMaximum)));
  return full > cap ? { due: cap, capped: true } : { due: full, capped: false };
}

/** Weeks a pay period covers when no workweeks are entered (52 / pay periods, from the booklet's annual factors). */
export function weeksInPeriod(it: NyIncomeTax, f: PayFrequency): Rat {
  const a = it.nys.methodIII.annualFactors;
  return rat(a.weekly, a[f]);
}

export type NyTaxCode = 'ny-state' | 'nyc' | 'yonkers-resident' | 'yonkers-nonresident' | 'ny-pfl' | 'ny-dbl';

export interface NyTaxLine {
  code: NyTaxCode;
  due: Cents;
}

export interface NyTaxes {
  lines: NyTaxLine[];
  nys: MethodResult;
  nyc: MethodResult | null;
  yonkersExclusion: Cents | null;
  pflCapped: boolean;
  dblCapped: boolean;
}

/** All New York amounts due on one check, in the order they are withheld. */
export function nyTaxes(it: NyIncomeTax, ny: NyData, o: NyOptions, f: PayFrequency, gross: Cents, ytdBefore: Cents, weeks: Rat): NyTaxes {
  for (const [k, v] of [['extra New York State', o.extraNys], ['extra New York City', o.extraNyc], ['extra Yonkers', o.extraYonkers]] as const) {
    if (v < 0n) throw new RangeError(`${k} withholding cannot be negative`);
  }
  if (cmp(weeks, ZERO) < 0) throw new RangeError('weeks cannot be negative');
  const lines: NyTaxLine[] = [];
  const nys = nysWithholding(it, f, o.status, o.allowancesNys, gross);
  lines.push({ code: 'ny-state', due: nys.tax + o.extraNys });
  let nyc: MethodResult | null = null;
  if (o.residence === 'nyc') {
    nyc = nycWithholding(it, f, o.status, o.allowancesNyc, gross);
    lines.push({ code: 'nyc', due: nyc.tax + o.extraNyc });
  }
  let yonkersExclusion: Cents | null = null;
  if (o.residence === 'yonkers') {
    lines.push({ code: 'yonkers-resident', due: yonkersResident(it, nys) + o.extraYonkers });
  } else if (o.worksInYonkers) {
    const y = yonkersNonresident(it, f, gross);
    yonkersExclusion = y.exclusion;
    lines.push({ code: 'yonkers-nonresident', due: y.tax + o.extraYonkers });
  }
  let pflCapped = false;
  let dblCapped = false;
  if (o.deductPfl) {
    const p = nyPfl(ny, gross, ytdBefore);
    pflCapped = p.capped;
    lines.push({ code: 'ny-pfl', due: p.due });
  }
  if (o.deductDbl) {
    const dd = nyDbl(ny, gross, weeks);
    dblCapped = dd.capped;
    lines.push({ code: 'ny-dbl', due: dd.due });
  }
  return { lines, nys, nyc, yonkersExclusion, pflCapped, dblCapped };
}
