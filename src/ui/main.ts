/**
 * Page wiring. Reads the form, runs the engine in the page, shows results. No storage, no network:
 * nothing typed is written anywhere except the page itself, and "Clear everything" wipes it.
 */
import './styles.css';
import { effectiveWageRules, paycheck, stateForJob, STATE_CODES, formatCents, NY_DEFAULTS, NY_JOBS, NY_REGIONS, type NyJob, type NyRegion, type PayFrequency } from '../engine/index.ts';
import { federal, states, tipped, TAX_YEAR } from './data.ts';
import { DEFAULT_WEEKS, MAX_DEDUCTIONS, MAX_WEEKS, NY_FIELD, deductionFieldId, parseForm, weekFieldId, type FieldError, type FormValues, type WeekValues } from './form.ts';
import { renderResults } from './results.ts';
import { downloadForPay, fillFromPay, initCheck, resetCheck } from './check.ts';
import { dateText } from './format.ts';

const $ = <T extends HTMLElement>(sel: string, root: ParentNode = document): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const byId = <T extends HTMLElement>(id: string): T => $<T>(`#${id}`);
const form = $<HTMLFormElement>('#pay-form');
const weeksBox = $('#weeks');
const dedBox = $('#deductions');
const results = $('#results');
const summary = $('#error-summary');
const stateSel = $<HTMLSelectElement>('#state');
const freqSel = $<HTMLSelectElement>('#frequency');

for (const el of document.querySelectorAll('[data-tax-year]')) el.textContent = String(TAX_YEAR);

// State list from the data files.
for (const code of STATE_CODES) {
  const s = states[code];
  stateSel.append(new Option(s.name, code));
}

const WEEK_FIELDS: (keyof WeekValues)[] = ['end', 'hours', 'daily', 'cashTips', 'cardTips', 'service', 'spread'];

function addRow(box: HTMLElement, templateId: string, idFor: (f: string) => string, n: number): void {
  const t = $<HTMLTemplateElement>(`#${templateId}`);
  const frag = t.content.cloneNode(true) as DocumentFragment;
  for (const input of frag.querySelectorAll<HTMLInputElement>('[data-f]')) {
    input.id = idFor(input.dataset.f!);
    input.name = input.id;
    input.autocomplete = 'off';
  }
  for (const label of frag.querySelectorAll<HTMLLabelElement>('[data-for]')) label.htmlFor = idFor(label.dataset.for!);
  const num = frag.querySelector('[data-n]');
  if (num) num.textContent = String(n);
  box.append(frag);
}
const weekCount = (): number => weeksBox.querySelectorAll('.week').length;
function addWeek(): void {
  if (weekCount() >= MAX_WEEKS) return;
  const i = weekCount();
  addRow(weeksBox, 'week-template', (f) => weekFieldId(i, f as keyof WeekValues), i + 1);
  syncVisibility();
}
function setWeeks(n: number): void {
  while (weekCount() > n) weeksBox.lastElementChild?.remove();
  while (weekCount() < n) addWeek();
  syncButtons();
}
function addDeduction(): void {
  const n = dedBox.querySelectorAll('.deduction').length;
  if (n >= MAX_DEDUCTIONS) return;
  addRow(dedBox, 'deduction-template', (f) => deductionFieldId(n, f as 'label' | 'amount'), n + 1);
  syncButtons();
}
function syncButtons(): void {
  $<HTMLButtonElement>('#add-week').disabled = weekCount() >= MAX_WEEKS;
  $<HTMLButtonElement>('#remove-week').disabled = weekCount() <= 1;
  $<HTMLButtonElement>('#add-deduction').disabled = dedBox.querySelectorAll('.deduction').length >= MAX_DEDUCTIONS;
}

const payType = (): string => (form.querySelector<HTMLInputElement>('input[name="payType"]:checked')?.value ?? 'tipped');

/** Show tip fields only for tipped staff, the daily-overtime field only for states with daily overtime. */
function syncVisibility(): void {
  const s = states[stateSel.value as keyof typeof states];
  const tippedPay = payType() === 'tipped';
  for (const el of document.querySelectorAll<HTMLElement>('[data-tips-only]')) el.hidden = !tippedPay;
  $('#cardTipsPaidAtShift').closest('label')!.hidden = !tippedPay;
  const daily = s?.overtime.daily != null;
  for (const el of document.querySelectorAll<HTMLElement>('[data-nv-only]')) el.hidden = !daily;
  const isNy = s?.ny != null;
  for (const el of document.querySelectorAll<HTMLElement>('[data-ny-only]')) el.hidden = !isNy;
  const residence = byId<HTMLSelectElement>(NY_FIELD.residence).value;
  for (const el of document.querySelectorAll<HTMLElement>('[data-nyc-only]')) el.hidden = residence !== 'nyc';
  const yonkers = residence === 'yonkers' || byId<HTMLInputElement>(NY_FIELD.worksInYonkers).checked;
  for (const el of document.querySelectorAll<HTMLElement>('[data-yonkers-only]')) el.hidden = !yonkers;
  // Rate hint from the data: the minimum for the latest period of the year (New York: the chosen region and job).
  const hint = $('[data-rate-hint]');
  if (!s) {
    hint.textContent = tippedPay
      ? `Federal minimum wage $${formatCents(tipped.minimumWage)}. With a tip credit, the cash wage can be as low as $${formatCents(tipped.minimumWage - tipped.maximumTipCredit)}. Blank counts as $0 and is topped up to the minimum.`
      : `Federal minimum wage $${formatCents(tipped.minimumWage)}. Blank counts as $0 and is topped up to the minimum.`;
    return;
  }
  const region = byId<HTMLSelectElement>(NY_FIELD.region).value;
  const job = byId<HTMLSelectElement>(NY_FIELD.job).value;
  const sj = stateForJob(
    s,
    (NY_REGIONS as readonly string[]).includes(region) ? (region as NyRegion) : NY_DEFAULTS.region,
    (NY_JOBS as readonly string[]).includes(job) ? (job as NyJob) : NY_DEFAULTS.job,
  );
  const latest = sj.wagePeriods[sj.wagePeriods.length - 1]!;
  const rules = effectiveWageRules(tipped, sj, latest.to);
  const min = rules.minimumWage;
  const credit = rules.maximumTipCredit;
  const since = sj.wagePeriods.length > 1 ? ` (from ${dateText(latest.from)})` : '';
  hint.textContent =
    tippedPay && credit > 0n
      ? `${s.name} minimum wage $${formatCents(min)}${since}. With a tip credit, the cash wage can be as low as $${formatCents(min - credit)}.`
      : tippedPay
        ? `${s.name} minimum wage $${formatCents(min)}${since}. ${isNy ? 'No tip credit for this job type' : `${s.name} allows no tip credit`}: tipped staff get the full minimum wage before tips.`
        : `${s.name} minimum wage $${formatCents(min)}${since}.`;
}

function readValues(): FormValues {
  const val = (id: string): string => (document.getElementById(id) as HTMLInputElement | null)?.value ?? '';
  const chk = (id: string): boolean => (document.getElementById(id) as HTMLInputElement | null)?.checked ?? false;
  const weeks: WeekValues[] = [];
  for (let i = 0; i < weekCount(); i++) {
    const w = {} as WeekValues;
    for (const f of WEEK_FIELDS) w[f] = val(weekFieldId(i, f));
    weeks.push(w);
  }
  const deductions: FormValues['deductions'] = [];
  const nd = dedBox.querySelectorAll('.deduction').length;
  for (let i = 0; i < nd; i++) deductions.push({ label: val(deductionFieldId(i, 'label')), amount: val(deductionFieldId(i, 'amount')) });
  return {
    employerName: val('employerName'),
    employerAddress: val('employerAddress'),
    employeeName: val('employeeName'),
    state: val('state'),
    frequency: val('frequency'),
    periodStart: val('periodStart'),
    periodEnd: val('periodEnd'),
    payDate: val('payDate'),
    payType: payType(),
    rate: val('rate'),
    weeks,
    cardTipsPaidAtShift: chk('cardTipsPaidAtShift'),
    filingStatus: val('filingStatus'),
    step2: chk('step2'),
    step3: val('step3'),
    step4a: val('step4a'),
    step4b: val('step4b'),
    step4c: val('step4c'),
    exempt: chk('exempt'),
    ytd: val('ytd'),
    deductions,
    ny: {
      region: val(NY_FIELD.region),
      job: val(NY_FIELD.job),
      residence: val(NY_FIELD.residence),
      worksInYonkers: chk(NY_FIELD.worksInYonkers),
      status: val(NY_FIELD.status),
      allowNys: val(NY_FIELD.allowNys),
      allowNyc: val(NY_FIELD.allowNyc),
      extraNys: val(NY_FIELD.extraNys),
      extraNyc: val(NY_FIELD.extraNyc),
      extraYonkers: val(NY_FIELD.extraYonkers),
      pfl: chk(NY_FIELD.pfl),
      dbl: chk(NY_FIELD.dbl),
    },
  };
}

function clearErrors(): void {
  for (const el of form.querySelectorAll('.field-error')) el.remove();
  for (const el of form.querySelectorAll('[aria-invalid]')) {
    el.removeAttribute('aria-invalid');
    const ids = (el.getAttribute('aria-describedby') ?? '').split(' ').filter((x) => !x.startsWith('err-'));
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  }
  summary.hidden = true;
  $('ul', summary).replaceChildren();
}

function showErrors(errors: FieldError[]): void {
  const list = $('ul', summary);
  const seen = new Set<string>();
  for (const e of errors) {
    const field = document.getElementById(e.field);
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `#${e.field}`;
    a.textContent = e.message;
    a.addEventListener('click', (ev) => {
      ev.preventDefault();
      field?.focus();
    });
    li.append(a);
    list.append(li);
    if (field && !seen.has(e.field)) {
      seen.add(e.field);
      const msg = document.createElement('p');
      msg.className = 'field-error';
      msg.id = `err-${e.field}`;
      msg.textContent = e.message;
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', `${field.getAttribute('aria-describedby') ?? ''} err-${e.field}`.trim());
      (field.closest('.field') ?? field.parentElement)?.append(msg);
    }
  }
  summary.hidden = false;
  summary.focus();
}

form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  clearErrors();
  const parsed = parseForm(readValues(), states, TAX_YEAR);
  if (!parsed.ok) {
    results.hidden = true;
    showErrors(parsed.errors);
    return;
  }
  try {
    const p = parsed.value;
    const r = paycheck(p.input, federal, tipped);
    renderResults(results, r, p, {
      downloadFull: () => void downloadForPay(r, p, 'full'),
      downloadCheck: () => void downloadForPay(r, p, 'check'),
      fillCheck: () => fillFromPay(r, p),
    });
    results.hidden = false;
    results.focus();
  } catch (e) {
    results.hidden = true;
    showErrors([{ field: 'rate', message: `Could not calculate: ${e instanceof Error ? e.message : String(e)}` }]);
  }
});

$('#add-week').addEventListener('click', () => {
  addWeek();
  syncButtons();
});
$('#remove-week').addEventListener('click', () => {
  if (weekCount() > 1) weeksBox.lastElementChild?.remove();
  syncButtons();
});
$('#add-deduction').addEventListener('click', addDeduction);
$('#clear').addEventListener('click', () => {
  form.reset();
  clearErrors();
  results.replaceChildren();
  results.hidden = true;
  dedBox.replaceChildren();
  weeksBox.replaceChildren();
  resetCheck();
  init();
  window.scrollTo(0, 0);
});
stateSel.addEventListener('change', syncVisibility);
for (const id of [NY_FIELD.region, NY_FIELD.job, NY_FIELD.residence, NY_FIELD.worksInYonkers]) byId(id).addEventListener('change', syncVisibility);
freqSel.addEventListener('change', () => setWeeks(DEFAULT_WEEKS[freqSel.value as PayFrequency] ?? 1));
for (const r of form.querySelectorAll('input[name="payType"]')) r.addEventListener('change', syncVisibility);

function init(): void {
  setWeeks(DEFAULT_WEEKS[freqSel.value as PayFrequency] ?? 2);
  addDeduction();
  syncVisibility();
  syncButtons();
}
initCheck();
init();
