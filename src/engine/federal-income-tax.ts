/**
 * Federal income tax withholding: IRS Pub. 15-T (2026), Worksheet 1A
 * ("Employer's Withholding Worksheet for Percentage Method Tables for Automated Payroll Systems"),
 * for Forms W-4 from 2020 or later. Every line of the worksheet is returned for audit.
 */
import { type Cents, type Rat, rat, add, sub, mul, div, max, cmp, fromCents, roundToDollar, ZERO } from './money.ts';
import type { FederalData, FilingStatus, PayFrequency, Bracket } from './data.ts';

/** A 2020-or-later Form W-4. Money fields are annual amounts in cents, except step4cExtra (per pay period). */
export interface W4 {
  filingStatus: FilingStatus;
  step2Checked: boolean;
  step3Credits: Cents; // Step 3 total (annual)
  step4aOtherIncome: Cents; // Step 4(a) (annual)
  step4bDeductions: Cents; // Step 4(b) (annual)
  step4cExtra: Cents; // Step 4(c) extra withholding per pay period
  /** Box for exemption from withholding below Step 4(c) checked (Pub. 15-T, "Exemption from withholding"). */
  exempt?: boolean;
}

/** Worksheet 1A lines, all money values in cents (exact, unrounded). */
export interface Worksheet1ALines {
  table: 'standard' | 'step2Checkbox';
  line1a: Rat; // taxable wages this payroll period
  line1b: bigint; // pay periods per year
  line1c: Rat; // 1a x 1b
  line1d: Rat; // Step 4(a)
  line1e: Rat; // 1c + 1d
  line1f: Rat; // Step 4(b)
  line1g: Rat; // $12,900 MFJ / $8,600 otherwise, or 0 if Step 2 checked
  line1h: Rat; // 1f + 1g
  line1i: Rat; // 1e - 1h, floor 0: Adjusted Annual Wage Amount
  bracket: Bracket;
  line2a: Rat;
  line2b: Rat; // column A
  line2c: Rat; // column C
  line2d: Rat; // column D (rate)
  line2e: Rat; // 2a - 2b
  line2f: Rat; // 2e x 2d
  line2g: Rat; // 2c + 2f
  line2h: Rat; // 2g / 1b: Tentative Withholding Amount
  line3a: Rat; // Step 3
  line3b: Rat; // 3a / 1b
  line3c: Rat; // 2h - 3b, floor 0
  line4a: Rat; // Step 4(c)
  line4b: Rat; // 3c + 4a: amount to withhold (before rounding)
}

export interface IncomeTaxResult {
  /** Amount to withhold this pay period, rounded to the nearest whole dollar (Pub. 15-T "Rounding"). */
  withholding: Cents;
  exempt: boolean;
  lines: Worksheet1ALines | null; // null when exempt
}

function nonNegative(name: string, v: Cents): void {
  if (v < 0n) throw new RangeError(`${name} cannot be negative`);
}

export function findBracket(brackets: readonly Bracket[], annual: Rat): Bracket {
  for (const b of brackets) {
    if (cmp(annual, fromCents(b.atLeast)) >= 0 && (b.lessThan === null || cmp(annual, fromCents(b.lessThan)) < 0)) return b;
  }
  throw new RangeError('No bracket matches (data file is invalid)');
}

export function federalIncomeTax(wages: Cents, frequency: PayFrequency, w4: W4, data: FederalData): IncomeTaxResult {
  nonNegative('wages', wages);
  nonNegative('Step 3 credits', w4.step3Credits);
  nonNegative('Step 4(a)', w4.step4aOtherIncome);
  nonNegative('Step 4(b)', w4.step4bDeductions);
  nonNegative('Step 4(c)', w4.step4cExtra);
  if (w4.exempt) return { withholding: 0n, exempt: true, lines: null };

  // Step 1. Adjust the employee's payment amount.
  const line1a = fromCents(wages);
  const line1b = data.payPeriodsPerYear[frequency];
  const n = rat(line1b);
  const line1c = mul(line1a, n);
  const line1d = fromCents(w4.step4aOtherIncome);
  const line1e = add(line1c, line1d);
  const line1f = fromCents(w4.step4bDeductions);
  const line1g = fromCents(
    w4.step2Checked ? data.line1g.step2Checked : w4.filingStatus === 'mfj' ? data.line1g.mfj : data.line1g.other,
  );
  const line1h = add(line1f, line1g);
  const line1i = max(sub(line1e, line1h), ZERO);

  // Step 2. Figure the Tentative Withholding Amount.
  const table = w4.step2Checked ? 'step2Checkbox' : 'standard';
  const bracket = findBracket(data.tables[table][w4.filingStatus], line1i);
  const line2a = line1i;
  const line2b = fromCents(bracket.atLeast);
  const line2c = fromCents(bracket.base);
  const line2d = bracket.rate;
  const line2e = sub(line2a, line2b);
  const line2f = mul(line2e, line2d);
  const line2g = add(line2c, line2f);
  const line2h = div(line2g, n);

  // Step 3. Account for tax credits.
  const line3a = fromCents(w4.step3Credits);
  const line3b = div(line3a, n);
  const line3c = max(sub(line2h, line3b), ZERO);

  // Step 4. Figure the final amount to withhold.
  const line4a = fromCents(w4.step4cExtra);
  const line4b = add(line3c, line4a);

  return {
    withholding: roundToDollar(line4b),
    exempt: false,
    lines: {
      table, line1a, line1b, line1c, line1d, line1e, line1f, line1g, line1h, line1i, bracket,
      line2a, line2b, line2c, line2d, line2e, line2f, line2g, line2h, line3a, line3b, line3c, line4a, line4b,
    },
  };
}
