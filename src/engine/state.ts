/**
 * State rules on top of the federal floor. Pure functions, no tax numbers (all come from data files).
 *
 * Where federal and state law both apply, the employee gets whichever is better (FLSA sec. 18 does not
 * excuse a higher state standard, and a state law cannot lower the federal one):
 *   minimum wage            = the higher of federal and state
 *   maximum tip credit      = the lower of federal and state (0 when the state allows none)
 *   minimum tipped cash wage = minimum wage - tip credit
 *   "tipped employee" test  = the higher monthly-tips threshold
 *   weekly overtime after   = the lower number of hours; multiplier = the higher
 * The result has the same shape as the federal tipped-wage data, so tippedWorkweek() needs no state code.
 */
import { type Cents, type Rat, cmp, mul, fromCents, roundToCent } from './money.ts';
import type { StateData, StateWagePeriod, TippedWageData } from './data.ts';
import { addDays, isValidDate } from './data.ts';

const maxC = (a: Cents, b: Cents): Cents => (a > b ? a : b);
const minC = (a: Cents, b: Cents): Cents => (a < b ? a : b);
const minR = (a: Rat, b: Rat): Rat => (cmp(a, b) <= 0 ? a : b);
const maxR = (a: Rat, b: Rat): Rat => (cmp(a, b) >= 0 ? a : b);

/** The state wage period in force on `date`. Dates before Jan 1 of the tax year use the first period. */
export function wagePeriodOn(state: StateData, date: string): StateWagePeriod {
  if (!isValidDate(date)) throw new RangeError(`not a valid date: "${date}"`);
  const first = state.wagePeriods[0]!;
  if (date < first.from) return first;
  const p = state.wagePeriods.find((w) => date >= w.from && date <= w.to);
  if (!p) throw new RangeError(`${date} is after the ${state.taxYear} ${state.name} data; a newer data file is needed`);
  return p;
}

/** Combined federal + state rules for a workweek ending on `endDate`. */
export function effectiveWageRules(federal: TippedWageData, state: StateData, date: string): TippedWageData {
  if (federal.taxYear !== state.taxYear) throw new Error(`Tax year mismatch: ${federal.taxYear} vs ${state.taxYear}`);
  const p = wagePeriodOn(state, date);
  const minimumWage = maxC(federal.minimumWage, p.minimumWage);
  const maximumTipCredit = minC(federal.maximumTipCredit, p.maximumTipCredit);
  const daily = state.overtime.daily;
  return {
    ...federal,
    minimumWage,
    maximumTipCredit,
    minimumCashWageTipped: minimumWage - maximumTipCredit,
    tippedEmployeeMonthlyTipsMoreThan: maxC(federal.tippedEmployeeMonthlyTipsMoreThan, state.tippedEmployeeMonthlyTipsMoreThan ?? 0n),
    overtimeAfterHours: minR(federal.overtimeAfterHours, state.overtime.weeklyAfterHours),
    overtimeMultiplier: maxR(federal.overtimeMultiplier, state.overtime.multiplier),
    dailyOvertime: daily
      ? {
          afterHoursPerDay: daily.afterHoursPerDay,
          appliesBelowRatePerHour: roundToCent(mul(daily.appliesBelowMinimumWageMultiple, fromCents(minimumWage))),
        }
      : null,
  };
}

/** Field-by-field the better of two rule sets for the employee (used when a workweek spans a rate change). */
function better(a: TippedWageData, b: TippedWageData): TippedWageData {
  const minimumWage = maxC(a.minimumWage, b.minimumWage);
  const maximumTipCredit = minC(a.maximumTipCredit, b.maximumTipCredit);
  const da = a.dailyOvertime, db = b.dailyOvertime;
  return {
    ...b,
    minimumWage,
    maximumTipCredit,
    minimumCashWageTipped: minimumWage - maximumTipCredit,
    tippedEmployeeMonthlyTipsMoreThan: maxC(a.tippedEmployeeMonthlyTipsMoreThan, b.tippedEmployeeMonthlyTipsMoreThan),
    dailyOvertime:
      da && db ? { afterHoursPerDay: minR(da.afterHoursPerDay, db.afterHoursPerDay), appliesBelowRatePerHour: maxC(da.appliesBelowRatePerHour, db.appliesBelowRatePerHour) } : (db ?? da ?? null),
  };
}

export interface WorkweekRules {
  rules: TippedWageData;
  /** The 7-day workweek ending on endDate crosses a state rate change; the better rules were used for all of it. */
  spansRateChange: boolean;
}

/** Rules for the 7-day workweek that ends on `endDate`. */
export function workweekRules(federal: TippedWageData, state: StateData, endDate: string): WorkweekRules {
  const start = addDays(endDate, -6);
  const atEnd = effectiveWageRules(federal, state, endDate);
  const atStart = effectiveWageRules(federal, state, start);
  const spansRateChange = wagePeriodOn(state, start) !== wagePeriodOn(state, endDate);
  return { rules: spansRateChange ? better(atStart, atEnd) : atEnd, spansRateChange };
}
