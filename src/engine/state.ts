/**
 * State rules on top of the federal floor. Pure functions, no tax numbers (all come from data files).
 *
 * Where federal and state law both apply, the employee gets whichever is better (FLSA sec. 18 does not
 * excuse a higher state standard, and a state law cannot lower the federal one):
 *   minimum wage            = the higher of federal and state
 *   minimum tipped cash wage = the higher of federal ($2.13) and state cash wages
 *   maximum tip credit      = minimum wage - minimum tipped cash wage (0 when the state allows none)
 * (The federal $5.12 tip credit is measured against the federal $7.25; where the state minimum is higher, the
 * state's own credit applies, e.g. New York's $5.65 against $17.00. For FL, TX, TN, NV and WA this gives the
 * same result as taking the lower of the two credits.)
 *   "tipped employee" test  = the higher monthly-tips threshold
 *   weekly overtime after   = the lower number of hours; multiplier = the higher
 * The result has the same shape as the federal tipped-wage data, so tippedWorkweek() needs no state code.
 */
import { type Cents, type Rat, cmp, mul, fromCents, roundToCent } from './money.ts';
import type { NyJob, NyRegion, NyWageSchedule, StateData, StateWagePeriod, TippedWageData } from './data.ts';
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
  const minimumCashWageTipped = maxC(federal.minimumCashWageTipped, p.minimumCashWageTipped);
  const daily = state.overtime.daily;
  return {
    ...federal,
    minimumWage,
    maximumTipCredit: minimumWage - minimumCashWageTipped,
    minimumCashWageTipped,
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

/**
 * New York: the same state data with the wage schedule for one work region and job type as its wage periods,
 * so effectiveWageRules() and workweekRules() work unchanged. Other states are returned as they are.
 */
export function stateForJob(state: StateData, region: NyRegion, job: NyJob): StateData {
  if (!state.ny) return state;
  const wagePeriods = state.ny.wageSchedules.filter((w) => w.region === region && w.job === job);
  if (wagePeriods.length === 0) throw new RangeError(`no New York wage schedule for ${region} / ${job}`);
  return { ...state, wagePeriods };
}

/** New York service employees: weekly average tips per hour needed to take any tip credit that week (null = no test). */
export function nyTipThresholdOn(state: StateData, region: NyRegion, job: NyJob, date: string): Cents | null {
  if (!state.ny) return null;
  const p = wagePeriodOn(stateForJob(state, region, job), date) as NyWageSchedule;
  return p.tipThresholdPerHour;
}
