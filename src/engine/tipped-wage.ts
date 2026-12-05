/**
 * Federal (FLSA) pay for one workweek, built for tipped restaurant staff.
 * Rules from DOL Fact Sheet #15 (data/2026/federal-tipped-wage.json):
 *  - tip credit per hour = min(max tip credit, minimum wage - cash rate), never below 0
 *  - the tip credit taken may not exceed tips received: the employer pays the difference (make-up pay)
 *  - overtime is based on the full minimum wage, not the cash wage; the tip credit for an overtime
 *    hour is the same as for a straight-time hour
 *  - service charges are wages, not tips, and are part of the regular rate
 * Works per workweek because FLSA minimum wage and overtime are measured per workweek.
 * State rules arrive already merged into `rules` (state.ts effectiveWageRules), including optional
 * daily overtime (Nevada) driven by the hours-over-the-daily-limit input.
 * Not handled here: the "additional overtime tip credit".
 */
import { type Cents, type Rat, add, sub, mul, div, min, max, cmp, isNegative, fromCents, parseDecimal, roundToCent, ZERO, ONE } from './money.ts';
import type { TippedWageData } from './data.ts';

export interface WorkweekInput {
  /** Hours worked in the workweek as a decimal string, e.g. "45" or "37.25". */
  hoursWorked: string;
  /** Cash (direct) wage per hour, in cents (213n = $2.13). */
  cashRatePerHour: Cents;
  /** Tips the employee received in this workweek (cash + charged, including tip-pool shares), in cents. */
  tipsReceived: Cents;
  /** Service-charge distributions paid to the employee this workweek (wages, not tips), in cents. */
  serviceCharges?: Cents;
  /** Optional: tips in the calendar month, to check the "more than $30 a month" tipped-employee test. */
  tipsInCalendarMonth?: Cents;
  /**
   * Only for states with daily overtime (Nevada): hours worked beyond the daily limit, summed over the
   * workweek's days, as a decimal string. Ignored when the rules have no daily overtime.
   */
  hoursOverDailyLimit?: string;
}

export type WorkweekWarning =
  | 'cash-wage-below-tipped-minimum'
  | 'rate-below-minimum-wage'
  | 'tip-credit-make-up-paid'
  | 'not-tipped-employee-this-month'
  | 'daily-overtime-not-applicable';

export interface WorkweekResult {
  straightHours: Rat;
  overtimeHours: Rat;
  regularRate: Rat; // cents per hour, exact (FLSA regular rate)
  tipCreditPerHour: Cents;
  regularRatePay: Cents; // cash rate x straight-time hours (rounded)
  overtimeRatePerHour: Rat; // cents per hour, exact: cash rate + shortfall + (multiplier - 1) x regular rate
  overtimePay: Cents; // rounded
  minimumWageShortfall: Cents; // cash rate below the legal minimum cash wage: employer pays the gap
  tipCreditClaimed: Cents; // tip credit per hour x all hours (rounded)
  tipCreditTaken: Cents; // limited to tips received
  makeUpPay: Cents; // tips did not cover the tip credit
  serviceCharges: Cents;
  employerPaid: Cents; // sum of everything the employer pays for this workweek
  warnings: WorkweekWarning[];
}

const nonNegative = (name: string, v: Cents): void => {
  if (v < 0n) throw new RangeError(`${name} cannot be negative`);
};

export function tippedWorkweek(input: WorkweekInput, rules: TippedWageData): WorkweekResult {
  const hours = parseDecimal(input.hoursWorked);
  if (isNegative(hours)) throw new RangeError('hours worked cannot be negative');
  nonNegative('cash rate', input.cashRatePerHour);
  nonNegative('tips received', input.tipsReceived);
  const sc = input.serviceCharges ?? 0n;
  nonNegative('service charges', sc);

  const warnings: WorkweekWarning[] = [];
  const minWage = fromCents(rules.minimumWage);
  const cash = fromCents(input.cashRatePerHour);

  // Weekly overtime; with state daily overtime, the larger of the two so no hour is counted twice
  // (hours over the daily limit, and hours over the weekly limit among the rest, add up to that maximum).
  let overtimeHours = max(sub(hours, rules.overtimeAfterHours), ZERO);
  if (input.hoursOverDailyLimit !== undefined && input.hoursOverDailyLimit.trim() !== '') {
    const daily = parseDecimal(input.hoursOverDailyLimit);
    if (isNegative(daily)) throw new RangeError('hours over the daily limit cannot be negative');
    if (cmp(daily, hours) > 0) throw new RangeError('hours over the daily limit cannot exceed hours worked');
    if (cmp(daily, ZERO) > 0) {
      if (rules.dailyOvertime && input.cashRatePerHour < rules.dailyOvertime.appliesBelowRatePerHour) {
        overtimeHours = max(overtimeHours, daily);
      } else {
        warnings.push('daily-overtime-not-applicable');
      }
    }
  }
  const straightHours = sub(hours, overtimeHours);

  // Tip credit and the minimum-wage floor, per hour.
  const tipCreditPerHourRat = min(fromCents(rules.maximumTipCredit), max(sub(minWage, cash), ZERO));
  const tipCreditPerHour = tipCreditPerHourRat.n; // whole cents: both inputs are whole cents
  const shortfallPerHour = max(sub(minWage, add(cash, tipCreditPerHourRat)), ZERO);
  if (tipCreditPerHour > 0n && input.cashRatePerHour < rules.minimumCashWageTipped) warnings.push('cash-wage-below-tipped-minimum');
  if (tipCreditPerHour === 0n && cmp(shortfallPerHour, ZERO) > 0) warnings.push('rate-below-minimum-wage');
  if (
    tipCreditPerHour > 0n &&
    input.tipsInCalendarMonth !== undefined &&
    input.tipsInCalendarMonth <= rules.tippedEmployeeMonthlyTipsMoreThan
  ) {
    warnings.push('not-tipped-employee-this-month');
  }

  // FLSA regular rate: straight-time compensation for all hours (cash + tip credit + any shortfall,
  // + service charges) divided by all hours.
  const straightTimeComp = add(mul(add(add(cash, tipCreditPerHourRat), shortfallPerHour), hours), fromCents(sc));
  const regularRate = cmp(hours, ZERO) === 0 ? ZERO : div(straightTimeComp, hours);

  // Overtime hour: base pay at the (floored) cash rate, plus the premium on the full regular rate.
  const overtimeRatePerHour = add(add(cash, shortfallPerHour), mul(sub(rules.overtimeMultiplier, ONE), regularRate));

  const regularRatePay = roundToCent(mul(cash, straightHours));
  const overtimePay = roundToCent(mul(overtimeRatePerHour, overtimeHours));
  // Straight-time hours only: the overtime rate above already includes the shortfall for overtime hours.
  const minimumWageShortfall = roundToCent(mul(shortfallPerHour, straightHours));
  const tipCreditClaimed = roundToCent(mul(tipCreditPerHourRat, hours));
  const makeUpPay = tipCreditClaimed > input.tipsReceived ? tipCreditClaimed - input.tipsReceived : 0n;
  if (makeUpPay > 0n) warnings.push('tip-credit-make-up-paid');

  return {
    straightHours,
    overtimeHours,
    regularRate,
    tipCreditPerHour,
    regularRatePay,
    overtimeRatePerHour,
    overtimePay,
    minimumWageShortfall,
    tipCreditClaimed,
    tipCreditTaken: tipCreditClaimed - makeUpPay,
    makeUpPay,
    serviceCharges: sc,
    employerPaid: regularRatePay + overtimePay + minimumWageShortfall + makeUpPay + sc,
    warnings,
  };
}
