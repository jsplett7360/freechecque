/**
 * Loads and validates the dated tax-data files (data/<taxYear>/*.json).
 * Every number the engine uses comes through here; nothing is hard-coded in engine code.
 * Validation fails loudly so a typo in a January refresh cannot ship silently.
 */
import { type Cents, type Rat, dollarsToCents, parseDecimal, cmp, rat, sub, mul, add, ZERO, ONE } from './money.ts';

export type FilingStatus = 'single_mfs' | 'mfj' | 'hoh';
export const FILING_STATUSES: readonly FilingStatus[] = ['single_mfs', 'mfj', 'hoh'];

/**
 * Pay frequencies the engine supports. "daily" (260) exists in Pub. 15-T Table 3 and in the data
 * file, but is not supported yet: the official daily wage-bracket table could not be reproduced
 * from the percentage method, so there is no official cross-check for it (docs/DATA-UPDATE.md).
 */
export type PayFrequency = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly';
export const PAY_FREQUENCIES: readonly PayFrequency[] = ['weekly', 'biweekly', 'semimonthly', 'monthly'];

export interface Bracket {
  atLeast: Cents; // annual, column A
  lessThan: Cents | null; // column B, null = "and up"
  base: Cents; // column C
  rate: Rat; // column D
  over: Cents; // column E
}

export type RateTable = Record<FilingStatus, readonly Bracket[]>;

export interface SourceRef {
  title: string;
  url: string;
  retrievedOn: string;
}

interface Header {
  taxYear: number;
  sourceTitle: string;
  sourceUrl: string;
  retrievedOn: string;
  sources: Record<string, SourceRef>;
}

export interface FederalData extends Header {
  kind: 'federal';
  payPeriodsPerYear: Record<PayFrequency, bigint>;
  line1g: { mfj: Cents; other: Cents; step2Checked: Cents };
  tables: { standard: RateTable; step2Checkbox: RateTable };
  fica: {
    socialSecurityRate: Rat;
    socialSecurityWageBase: Cents;
    medicareRate: Rat;
    additionalMedicareRate: Rat;
    additionalMedicareThreshold: Cents;
  };
}

export interface TippedWageData extends Header {
  kind: 'federal-tipped-wage';
  minimumWage: Cents; // per hour
  minimumCashWageTipped: Cents; // per hour
  maximumTipCredit: Cents; // per hour
  tippedEmployeeMonthlyTipsMoreThan: Cents;
  overtimeAfterHours: Rat; // hours per workweek
  overtimeMultiplier: Rat;
  /** State daily overtime (e.g. Nevada). Absent in the federal file; set by effectiveWageRules(). */
  dailyOvertime?: DailyOvertime | null;
}

export interface DailyOvertime {
  afterHoursPerDay: Rat;
  /** Daily overtime applies only when the hourly rate is below this (cents per hour). */
  appliesBelowRatePerHour: Cents;
}

export const STATE_CODES = ['FL', 'NV', 'TN', 'TX', 'WA'] as const;
export type StateCode = (typeof STATE_CODES)[number];

export interface StateWagePeriod {
  from: string; // YYYY-MM-DD, inclusive
  to: string; // YYYY-MM-DD, inclusive
  minimumWage: Cents;
  minimumCashWageTipped: Cents;
  maximumTipCredit: Cents;
  src: string;
}

export interface StateNote {
  label: string;
  detail: string;
  src: string;
}

export interface StateData extends Header {
  kind: 'state';
  state: StateCode;
  name: string;
  incomeTax: { type: 'none'; note: string; src: string };
  wagePeriods: StateWagePeriod[];
  /** null when the state allows no tip credit. */
  tippedEmployeeMonthlyTipsMoreThan: Cents | null;
  overtime: {
    weeklyAfterHours: Rat;
    multiplier: Rat;
    daily: { afterHoursPerDay: Rat; appliesBelowMinimumWageMultiple: Rat; method: string } | null;
  };
  /** Employee deductions this tool does not calculate for the state: always shown in the results. */
  notIncluded: StateNote[];
  localMinimumWages: { note: string; src: string } | null;
}

export class DataFileError extends Error {
  constructor(file: string, message: string) {
    super(`${file}: ${message}`);
    this.name = 'DataFileError';
  }
}

type Obj = Record<string, unknown>;

function obj(v: unknown, file: string, path: string): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new DataFileError(file, `${path} must be an object`);
  return v as Obj;
}
function str(o: Obj, key: string, file: string, path = key): string {
  const v = o[key];
  if (typeof v !== 'string' || v.trim() === '') throw new DataFileError(file, `${path} must be a non-empty string`);
  return v;
}
function money(o: Obj, key: string, file: string, path = key): Cents {
  const s = str(o, key, file, path);
  try {
    const c = dollarsToCents(s);
    if (c < 0n) throw new RangeError('negative');
    return c;
  } catch (e) {
    throw new DataFileError(file, `${path} is not a valid non-negative dollar string ("${s}")`);
  }
}
function fraction(o: Obj, key: string, file: string, path = key): Rat {
  const s = str(o, key, file, path);
  let r: Rat;
  try {
    r = parseDecimal(s);
  } catch {
    throw new DataFileError(file, `${path} is not a decimal string ("${s}")`);
  }
  return r;
}
function rate(o: Obj, key: string, file: string, path = key): Rat {
  const r = fraction(o, key, file, path);
  if (cmp(r, ZERO) < 0 || cmp(r, ONE) > 0) throw new DataFileError(file, `${path} must be a rate between 0 and 1`);
  return r;
}

function header(raw: unknown, file: string, kind: string): { o: Obj; h: Header } {
  const o = obj(raw, file, 'root');
  if (o.schemaVersion !== 1) throw new DataFileError(file, 'schemaVersion must be 1');
  if (o.kind !== kind) throw new DataFileError(file, `kind must be "${kind}"`);
  const taxYear = o.taxYear;
  if (typeof taxYear !== 'number' || !Number.isInteger(taxYear) || taxYear < 2020) {
    throw new DataFileError(file, 'taxYear must be an integer year >= 2020');
  }
  const sourceTitle = str(o, 'sourceTitle', file);
  const sourceUrl = str(o, 'sourceUrl', file);
  if (!sourceUrl.startsWith('https://')) throw new DataFileError(file, 'sourceUrl must be an https:// URL');
  const retrievedOn = str(o, 'retrievedOn', file);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(retrievedOn)) throw new DataFileError(file, 'retrievedOn must be YYYY-MM-DD');
  const srcObj = obj(o.sources, file, 'sources');
  const sources: Record<string, SourceRef> = {};
  for (const [id, v] of Object.entries(srcObj)) {
    const s = obj(v, file, `sources.${id}`);
    const url = str(s, 'url', file, `sources.${id}.url`);
    if (!url.startsWith('https://')) throw new DataFileError(file, `sources.${id}.url must be https://`);
    const r = str(s, 'retrievedOn', file, `sources.${id}.retrievedOn`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r)) throw new DataFileError(file, `sources.${id}.retrievedOn must be YYYY-MM-DD`);
    sources[id] = { title: str(s, 'title', file, `sources.${id}.title`), url, retrievedOn: r };
  }
  return { o, h: { taxYear, sourceTitle, sourceUrl, retrievedOn, sources } };
}

/** Every section that carries numbers must name a source listed in `sources`. */
function requireSrc(o: Obj, h: Header, file: string, path: string): void {
  const src = str(o, 'src', file, `${path}.src`);
  if (!(src in h.sources)) throw new DataFileError(file, `${path}.src "${src}" is not listed in sources`);
}

function brackets(v: unknown, file: string, path: string): Bracket[] {
  if (!Array.isArray(v) || v.length === 0) throw new DataFileError(file, `${path} must be a non-empty array`);
  const rows = v.map((row, i) => {
    const r = obj(row, file, `${path}[${i}]`);
    const p = `${path}[${i}]`;
    const lessThan = r.lessThan === null ? null : money(r, 'lessThan', file, `${p}.lessThan`);
    return {
      atLeast: money(r, 'atLeast', file, `${p}.atLeast`),
      lessThan,
      base: money(r, 'base', file, `${p}.base`),
      rate: rate(r, 'rate', file, `${p}.rate`),
      over: money(r, 'over', file, `${p}.over`),
    };
  });
  rows.forEach((r, i) => {
    const p = `${path}[${i}]`;
    if (i === 0 && r.atLeast !== 0n) throw new DataFileError(file, `${p}.atLeast must be 0`);
    if (i > 0 && r.atLeast !== rows[i - 1]!.lessThan) throw new DataFileError(file, `${p}.atLeast must equal the previous row's lessThan (gap or overlap)`);
    const last = i === rows.length - 1;
    if (last !== (r.lessThan === null)) throw new DataFileError(file, `${p}.lessThan must be null only on the last row`);
    if (r.lessThan !== null && r.lessThan <= r.atLeast) throw new DataFileError(file, `${p}.lessThan must be above atLeast`);
    if (r.over !== r.atLeast) throw new DataFileError(file, `${p}.over must equal atLeast`);
    if (i > 0) {
      const prev = rows[i - 1]!;
      if (cmp(r.rate, prev.rate) <= 0) throw new DataFileError(file, `${p}.rate must be higher than the previous row`);
      // Typo guard: base must be close to the previous bracket's tax at this row's start.
      // IRS figures bases from unrounded amounts, so allow up to $1.00 difference.
      const expected = add(rat(prev.base), mul(prev.rate, rat(r.atLeast - prev.over)));
      const diff = sub(rat(r.base), expected);
      if (cmp(diff, rat(100n)) > 0 || cmp(diff, rat(-100n)) < 0) {
        throw new DataFileError(file, `${p}.base does not follow from the previous row (check for a typo)`);
      }
    }
  });
  return rows;
}

function rateTable(v: unknown, file: string, path: string): RateTable {
  const o = obj(v, file, path);
  const t = {} as Record<FilingStatus, Bracket[]>;
  for (const fs of FILING_STATUSES) t[fs] = brackets(o[fs], file, `${path}.${fs}`);
  return t;
}

export function parseFederalData(raw: unknown, file = 'federal.json'): FederalData {
  const { o, h } = header(raw, file, 'federal');

  const pp = obj(o.payPeriodsPerYear, file, 'payPeriodsPerYear');
  requireSrc(pp, h, file, 'payPeriodsPerYear');
  const payPeriodsPerYear = {} as Record<PayFrequency, bigint>;
  for (const f of PAY_FREQUENCIES) {
    const n = pp[f];
    if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0) throw new DataFileError(file, `payPeriodsPerYear.${f} must be a positive integer`);
    payPeriodsPerYear[f] = BigInt(n);
  }

  const ws = obj(o.worksheet1A, file, 'worksheet1A');
  requireSrc(ws, h, file, 'worksheet1A');
  const g = obj(ws.line1gStep2NotChecked, file, 'worksheet1A.line1gStep2NotChecked');
  const line1g = {
    mfj: money(g, 'mfj', file, 'worksheet1A.line1gStep2NotChecked.mfj'),
    other: money(g, 'other', file, 'worksheet1A.line1gStep2NotChecked.other'),
    step2Checked: money(ws, 'line1gStep2Checked', file, 'worksheet1A.line1gStep2Checked'),
  };

  const apt = obj(o.annualPercentageTables, file, 'annualPercentageTables');
  requireSrc(apt, h, file, 'annualPercentageTables');
  const tables = {
    standard: rateTable(apt.standard, file, 'annualPercentageTables.standard'),
    step2Checkbox: rateTable(apt.step2Checkbox, file, 'annualPercentageTables.step2Checkbox'),
  };

  const f = obj(o.fica, file, 'fica');
  requireSrc(f, h, file, 'fica');
  const fica = {
    socialSecurityRate: rate(f, 'socialSecurityRate', file, 'fica.socialSecurityRate'),
    socialSecurityWageBase: money(f, 'socialSecurityWageBase', file, 'fica.socialSecurityWageBase'),
    medicareRate: rate(f, 'medicareRate', file, 'fica.medicareRate'),
    additionalMedicareRate: rate(f, 'additionalMedicareRate', file, 'fica.additionalMedicareRate'),
    additionalMedicareThreshold: money(f, 'additionalMedicareThreshold', file, 'fica.additionalMedicareThreshold'),
  };

  const r = obj(o.rounding, file, 'rounding');
  if (r.incomeTax !== 'nearest-dollar-half-up') throw new DataFileError(file, 'rounding.incomeTax must be "nearest-dollar-half-up" (the only rule the engine implements)');
  if (r.fica !== 'nearest-cent-half-up') throw new DataFileError(file, 'rounding.fica must be "nearest-cent-half-up" (the only rule the engine implements)');

  return { ...h, kind: 'federal', payPeriodsPerYear, line1g, tables, fica };
}

export function parseTippedWageData(raw: unknown, file = 'federal-tipped-wage.json'): TippedWageData {
  const { o, h } = header(raw, file, 'federal-tipped-wage');
  const value = (key: string): Cents => {
    const s = obj(o[key], file, key);
    requireSrc(s, h, file, key);
    return money(s, 'value', file, `${key}.value`);
  };
  const ot = obj(o.overtime, file, 'overtime');
  requireSrc(ot, h, file, 'overtime');
  const overtimeAfterHours = fraction(ot, 'hoursPerWorkweekBeforeOvertime', file, 'overtime.hoursPerWorkweekBeforeOvertime');
  const overtimeMultiplier = fraction(ot, 'multiplier', file, 'overtime.multiplier');
  if (cmp(overtimeMultiplier, ONE) < 0) throw new DataFileError(file, 'overtime.multiplier must be at least 1');
  const r = obj(o.rounding, file, 'rounding');
  if (r.earnings !== 'nearest-cent-half-up') throw new DataFileError(file, 'rounding.earnings must be "nearest-cent-half-up"');

  const d: TippedWageData = {
    ...h,
    kind: 'federal-tipped-wage',
    minimumWage: value('minimumWage'),
    minimumCashWageTipped: value('minimumCashWageTipped'),
    maximumTipCredit: value('maximumTipCredit'),
    tippedEmployeeMonthlyTipsMoreThan: value('tippedEmployeeMonthlyTipsMoreThan'),
    overtimeAfterHours,
    overtimeMultiplier,
  };
  if (d.minimumCashWageTipped + d.maximumTipCredit !== d.minimumWage) {
    throw new DataFileError(file, 'minimumCashWageTipped + maximumTipCredit must equal minimumWage');
  }
  return d;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar day after `iso` (YYYY-MM-DD), in UTC so time zones cannot shift it. */
export function nextDay(iso: string): string {
  return addDays(iso, 1);
}

/** `iso` shifted by `days` calendar days (UTC). */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isValidDate(iso: string): boolean {
  if (!DATE_RE.test(iso)) return false;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === iso;
}

export function parseStateData(raw: unknown, file = 'state.json'): StateData {
  const { o, h } = header(raw, file, 'state');
  const code = str(o, 'state', file);
  if (!(STATE_CODES as readonly string[]).includes(code)) throw new DataFileError(file, `state "${code}" is not supported`);
  const name = str(o, 'name', file);

  const it = obj(o.incomeTax, file, 'incomeTax');
  requireSrc(it, h, file, 'incomeTax');
  if (it.type !== 'none') throw new DataFileError(file, 'incomeTax.type must be "none" (other types come in later items)');
  const incomeTax = { type: 'none' as const, note: str(it, 'note', file, 'incomeTax.note'), src: it.src as string };

  if (!Array.isArray(o.wagePeriods) || o.wagePeriods.length === 0) throw new DataFileError(file, 'wagePeriods must be a non-empty array');
  const wagePeriods: StateWagePeriod[] = o.wagePeriods.map((v, i) => {
    const p = `wagePeriods[${i}]`;
    const w = obj(v, file, p);
    requireSrc(w, h, file, p);
    const from = str(w, 'from', file, `${p}.from`);
    const to = str(w, 'to', file, `${p}.to`);
    if (!isValidDate(from) || !isValidDate(to) || to < from) throw new DataFileError(file, `${p} must have valid dates with from <= to`);
    const period = {
      from,
      to,
      minimumWage: money(w, 'minimumWage', file, `${p}.minimumWage`),
      minimumCashWageTipped: money(w, 'minimumCashWageTipped', file, `${p}.minimumCashWageTipped`),
      maximumTipCredit: money(w, 'maximumTipCredit', file, `${p}.maximumTipCredit`),
      src: w.src as string,
    };
    if (period.minimumCashWageTipped + period.maximumTipCredit !== period.minimumWage) {
      throw new DataFileError(file, `${p}: minimumCashWageTipped + maximumTipCredit must equal minimumWage`);
    }
    return period;
  });
  // The periods must cover the whole tax year, in order, with no gap or overlap.
  if (wagePeriods[0]!.from !== `${h.taxYear}-01-01`) throw new DataFileError(file, 'wagePeriods must start on January 1 of the tax year');
  if (wagePeriods[wagePeriods.length - 1]!.to !== `${h.taxYear}-12-31`) throw new DataFileError(file, 'wagePeriods must end on December 31 of the tax year');
  for (let i = 1; i < wagePeriods.length; i++) {
    if (wagePeriods[i]!.from !== nextDay(wagePeriods[i - 1]!.to)) throw new DataFileError(file, `wagePeriods[${i}] must start the day after the previous period ends`);
  }
  const anyTipCredit = wagePeriods.some((w) => w.maximumTipCredit > 0n);

  let tippedEmployeeMonthlyTipsMoreThan: Cents | null = null;
  if (o.tippedEmployeeMonthlyTipsMoreThan !== null) {
    const t = obj(o.tippedEmployeeMonthlyTipsMoreThan, file, 'tippedEmployeeMonthlyTipsMoreThan');
    requireSrc(t, h, file, 'tippedEmployeeMonthlyTipsMoreThan');
    tippedEmployeeMonthlyTipsMoreThan = money(t, 'value', file, 'tippedEmployeeMonthlyTipsMoreThan.value');
  }
  if (anyTipCredit !== (tippedEmployeeMonthlyTipsMoreThan !== null)) {
    throw new DataFileError(file, 'tippedEmployeeMonthlyTipsMoreThan must be set exactly when the state allows a tip credit');
  }

  const ot = obj(o.overtime, file, 'overtime');
  requireSrc(ot, h, file, 'overtime');
  const multiplier = fraction(ot, 'multiplier', file, 'overtime.multiplier');
  if (cmp(multiplier, ONE) < 0) throw new DataFileError(file, 'overtime.multiplier must be at least 1');
  let daily: StateData['overtime']['daily'] = null;
  if (ot.daily !== null) {
    const dl = obj(ot.daily, file, 'overtime.daily');
    daily = {
      afterHoursPerDay: fraction(dl, 'afterHoursPerDay', file, 'overtime.daily.afterHoursPerDay'),
      appliesBelowMinimumWageMultiple: fraction(dl, 'appliesBelowMinimumWageMultiple', file, 'overtime.daily.appliesBelowMinimumWageMultiple'),
      method: str(dl, 'method', file, 'overtime.daily.method'),
    };
  }

  const notes = (v: unknown, path: string): StateNote[] => {
    if (!Array.isArray(v)) throw new DataFileError(file, `${path} must be an array`);
    return v.map((n, i) => {
      const p = `${path}[${i}]`;
      const no = obj(n, file, p);
      requireSrc(no, h, file, p);
      return { label: str(no, 'label', file, `${p}.label`), detail: str(no, 'detail', file, `${p}.detail`), src: no.src as string };
    });
  };
  let localMinimumWages: StateData['localMinimumWages'] = null;
  if (o.localMinimumWages !== null) {
    const l = obj(o.localMinimumWages, file, 'localMinimumWages');
    requireSrc(l, h, file, 'localMinimumWages');
    localMinimumWages = { note: str(l, 'note', file, 'localMinimumWages.note'), src: l.src as string };
  }

  return {
    ...h,
    kind: 'state',
    state: code as StateCode,
    name,
    incomeTax,
    wagePeriods,
    tippedEmployeeMonthlyTipsMoreThan,
    overtime: {
      weeklyAfterHours: fraction(ot, 'weeklyAfterHours', file, 'overtime.weeklyAfterHours'),
      multiplier,
      daily,
    },
    notIncluded: notes(o.notIncluded, 'notIncluded'),
    localMinimumWages,
  };
}

/** Both data files for one tax year must agree on the year. */
export function assertSameYear(a: { taxYear: number }, b: { taxYear: number }): void {
  if (a.taxYear !== b.taxYear) throw new Error(`Tax year mismatch: ${a.taxYear} vs ${b.taxYear}`);
}
