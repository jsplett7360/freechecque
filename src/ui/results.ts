/**
 * Results screen. Built with createElement/textContent only (never innerHTML), so typed names cannot
 * inject markup. Every tax line says the rule behind it.
 */
import { fica, add, ZERO, type NyTaxCode, type PaycheckResult, type Rat } from '../engine/index.ts';
import type { Parsed } from './form.ts';
import { federal } from './data.ts';
import { EARNINGS_LABEL, EARNINGS_NOTE, FILING_LABEL, FREQUENCY_LABEL, NY_STATUS_LABEL, STATE_TAX_LABEL, WARNING_TEXT } from './text.ts';
import { stateWithheld, stateUncollected } from './stub-data.ts';
import { dateText, hours, percent, usd, usdRate } from './format.ts';

type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}
const ext = (href: string, text: string): HTMLAnchorElement => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);

function table(caption: string, head: string[], rows: Child[][], foot?: Child[]): HTMLTableElement {
  return h(
    'table',
    {},
    h('caption', {}, caption),
    h('thead', {}, h('tr', {}, ...head.map((c, i) => h('th', { scope: 'col', class: i === 1 ? 'num' : '' }, c)))),
    h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c, i) => (i === 0 ? h('th', { scope: 'row' }, c) : h('td', { class: i === 1 ? 'num' : 'why' }, c)))))),
    foot ? h('tfoot', {}, h('tr', {}, ...foot.map((c, i) => (i === 0 ? h('th', { scope: 'row' }, c) : h('td', { class: i === 1 ? 'num' : 'why' }, c))))) : null,
  );
}

export interface ResultActions {
  downloadFull: () => void;
  downloadCheck: () => void;
  fillCheck: () => void;
}

export function renderResults(target: HTMLElement, r: PaycheckResult, p: Parsed, actions: ResultActions): void {
  const { meta, input } = p;
  const st = r.state;
  const sumR = (f: (w: PaycheckResult['workweeks'][number]) => Rat): Rat => r.workweeks.reduce((s, w) => add(s, f(w)), ZERO);
  const straight = sumR((w) => w.straightHours);
  const ot = sumR((w) => w.overtimeHours);
  const otRates = [...new Set(r.workweeks.filter((w) => w.overtimeHours.n > 0n).map((w) => usdRate(w.overtimeRatePerHour)))];

  const earningsWhy = (code: string): string => {
    if (code === 'regular') return `${hours(straight)} h × ${usd(meta.rate)}`;
    if (code === 'overtime') return `${hours(ot)} h × ${otRates.length === 1 ? otRates[0] : 'rates by week (see details)'}`;
    return EARNINGS_NOTE[code as keyof typeof EARNINGS_NOTE] ?? '';
  };

  // Social Security / Medicare wage bases for the "why" column.
  const f = fica({ wages: r.grossWages, ytdWagesBefore: input.ytdWagesBefore }, federal);
  const fd = federal.fica;
  const ssWhy =
    f.socialSecurityWages < r.grossWages
      ? `${percent(fd.socialSecurityRate)} of ${usd(f.socialSecurityWages)}: only wages up to the ${usd(fd.socialSecurityWageBase)} yearly limit count`
      : `${percent(fd.socialSecurityRate)} of ${usd(r.grossWages)} (wages + tips)`;
  const w4 = input.w4;
  const fitWhy = w4.exempt
    ? 'W-4 says Exempt: no federal income tax withheld'
    : `IRS Pub. 15-T (2026) Worksheet 1A · W-4: ${FILING_LABEL[w4.filingStatus]}${w4.step2Checked ? ', Step 2 checked' : ''} · paid ${FREQUENCY_LABEL[input.frequency]}`;

  const taxRows: Child[][] = [
    ['Federal income tax', usd(r.taxesWithheld.federalIncomeTax), fitWhy],
    ['Social Security', usd(r.taxesWithheld.socialSecurity), ssWhy],
    ['Medicare', usd(r.taxesWithheld.medicare), `${percent(fd.medicareRate)} of ${usd(r.grossWages)} (wages + tips)`],
  ];
  if (r.taxesDue.additionalMedicare > 0n) {
    taxRows.push(['Additional Medicare', usd(r.taxesWithheld.additionalMedicare), `${percent(fd.additionalMedicareRate)} of ${usd(f.additionalMedicareWages)}: wages over ${usd(fd.additionalMedicareThreshold)} this year`]);
  }
  if (st && st.taxes.length > 0) {
    for (const l of st.taxes) taxRows.push([STATE_TAX_LABEL[l.code], usd(l.withheld), stateTaxWhy(r, p, l.code)]);
  } else {
    taxRows.push(
      st
        ? [`${st.name} state income tax`, usd(st.incomeTax), h('span', {}, `${st.incomeTaxNote} `, ext(st.incomeTaxSource.url, 'Source'))]
        : ['State taxes', 'not calculated', 'No state chosen: only federal taxes and federal wage rules are used.'],
    );
  }

  const withheld = r.taxesWithheld.federalIncomeTax + r.taxesWithheld.socialSecurity + r.taxesWithheld.medicare + r.taxesWithheld.additionalMedicare + stateWithheld(r);
  const unc = r.uncollected;
  const uncTotal = unc.federalIncomeTax + unc.socialSecurity + unc.medicare + unc.additionalMedicare + stateUncollected(r);

  const paid = r.employerPaidWages + (input.tips.paidOnThisCheck ?? 0n);

  const who = meta.employeeName || 'this employee';
  const subtitle = [meta.employerName, st ? st.name : 'No state chosen', meta.periodStart || meta.periodEnd ? `Pay period ${dateText(meta.periodStart)} – ${dateText(meta.periodEnd)}` : '', meta.payDate ? `Pay date ${dateText(meta.payDate)}` : '', `Tax year ${r.taxYear}`]
    .filter(Boolean)
    .join(' · ');

  const nodes: Child[] = [
    h('h2', { id: 'results-h' }, `Paycheck for ${who}`),
    h('p', { class: 'sub' }, subtitle),
    meta.employerAddress ? h('p', { class: 'small addr' }, meta.employerAddress) : null,
    h(
      'div',
      { class: 'net' },
      h('p', { class: 'net-label' }, 'Net pay (the check amount)'),
      h('p', { class: 'net-amount' }, usd(r.netPay)),
      input.tips.alreadyReceived > 0n ? h('p', { class: 'small' }, `The employee also kept ${usd(input.tips.alreadyReceived)} in tips they already received.`) : null,
    ),
    pdfButtons(actions),
  ];

  if (p.assumptions.length > 0) {
    nodes.push(
      h(
        'div',
        { class: 'assumptions', role: 'note' },
        h('h3', {}, 'What we assumed'),
        h('p', { class: 'small' }, 'These fields were left blank, so these values were used. They are printed on the pay stub too. Fill in the form to change them.'),
        h('ul', {}, ...p.assumptions.map((a) => h('li', {}, a))),
      ),
    );
  }

  if (r.warnings.length > 0) {
    nodes.push(h('div', { class: 'warnings', role: 'note' }, h('h3', {}, 'Check these'), h('ul', {}, ...r.warnings.map((w) => h('li', {}, WARNING_TEXT[w])))));
  }

  nodes.push(
    table(
      'Earnings',
      ['Item', 'Amount', 'How'],
      r.earnings.map((e) => [EARNINGS_LABEL[e.code], usd(e.amount), earningsWhy(e.code)]),
      ['Gross pay (wages + all tips)', usd(r.grossWages), ''],
    ),
    table('Taxes withheld', ['Tax', 'Amount', 'Why'], taxRows, ['Total taxes withheld', usd(withheld), '']),
  );

  if (uncTotal > 0n) {
    const lines: Child[][] = [];
    if (unc.federalIncomeTax > 0n) lines.push(['Federal income tax', usd(unc.federalIncomeTax), 'The employee may owe this when filing.']);
    if (unc.socialSecurity > 0n) lines.push(['Social Security', usd(unc.socialSecurity), unc.w2Box12CodeA > 0n ? `On tips: report ${usd(unc.w2Box12CodeA)} on Form W-2, box 12, code A.` : '']);
    if (unc.medicare > 0n) lines.push(['Medicare', usd(unc.medicare), unc.w2Box12CodeB > 0n ? `On tips: report ${usd(unc.w2Box12CodeB)} on Form W-2, box 12, code B.` : '']);
    if (unc.additionalMedicare > 0n) lines.push(['Additional Medicare', usd(unc.additionalMedicare), 'Not reported in box 12.']);
    for (const l of st?.taxes ?? []) {
      if (l.withheld < l.due) lines.push([STATE_TAX_LABEL[l.code], usd(l.due - l.withheld), 'Not enough pay left after federal taxes. Collect it later or pay it yourself; check with the state.']);
    }
    nodes.push(
      h('div', { class: 'callout' }, h('p', {}, `The pay on this check was not enough to withhold every tax. The IRS order is: taxes on wages first, then Social Security and Medicare on tips, then income tax on tips (Pub. 15, section 6).${st && st.taxes.length > 0 ? ' State and local amounts are taken after the federal ones.' : ''}`)),
      table('Taxes not withheld', ['Tax', 'Amount', 'What to do'], lines),
    );
  }

  if (r.deductions.length > 0) {
    nodes.push(
      table(
        'Other deductions (after tax)',
        ['Deduction', 'Amount', ''],
        r.deductions.map((d) => [d.label, usd(d.taken), d.taken < d.amount ? `Only ${usd(d.taken)} of ${usd(d.amount)} could be taken.` : '']),
      ),
    );
  }

  nodes.push(
    table('Net pay', ['', 'Amount', ''], [
      ['Paid by you this period (wages + card tips on this check)', usd(paid), ''],
      ['Minus taxes withheld', `−${usd(withheld)}`, ''],
      ...(r.deductions.length > 0 ? [['Minus other deductions', `−${usd(r.deductions.reduce((s, d) => s + d.taken, 0n))}`, ''] as Child[]] : []),
    ], ['Net pay', usd(r.netPay), '']),
  );

  // State extras: always shown.
  const notInc: Child[] = st ? st.notIncluded.map((n) => h('li', {}, h('strong', {}, `${n.label}: `), `${n.detail} `, ext(n.url, 'Source'))) : [h('li', {}, 'State income tax, state minimum wage and other state rules: no state was chosen.')];
  if (st?.localMinimumWages) notInc.push(h('li', {}, h('strong', {}, 'City minimum wages: '), `${st.localMinimumWages.note} `, ext(st.localMinimumWages.url, 'Source')));
  notInc.push(h('li', {}, 'Employer-side taxes (federal and state unemployment, your share of Social Security and Medicare) are not shown.'));
  nodes.push(h('section', { class: 'notincluded', 'aria-labelledby': 'ni-h' }, h('h3', { id: 'ni-h' }, st ? `Not included for ${st.name}` : 'Not included'), h('ul', {}, ...notInc)));

  // Per-workweek detail.
  nodes.push(
    h(
      'details',
      { class: 'weeks-detail' },
      h('summary', {}, 'Workweek details (minimum wage, tip credit, overtime rate)'),
      ...r.workweeks.map((w, i) => {
        const rules = r.workweekRules[i]!;
        const end = input.workweeks[i]!.endDate ?? '';
        return h(
          'dl',
          {},
          h('dt', {}, end ? `Workweek ending ${dateText(end)}` : `Workweek ${i + 1}`),
          h('dd', {}, `Hours: ${hours(w.straightHours)} regular, ${hours(w.overtimeHours)} overtime`),
          h('dd', {}, `Minimum wage used: ${usd(rules.minimumWage)} per hour`),
          h('dd', {}, w.tipCreditPerHour > 0n ? `Tip credit: ${usd(w.tipCreditPerHour)} per hour (${usd(w.tipCreditTaken)} taken this week)` : 'Tip credit: none'),
          h('dd', {}, `Regular rate for overtime: ${usdRate(w.regularRate)} per hour; overtime rate ${usdRate(w.overtimeRatePerHour)} per hour`),
        );
      }),
    ),
    h('p', { class: 'disclaimer' }, h('strong', {}, 'Estimates only, not tax or legal advice. '), `Check with a payroll professional before paying. Tax year ${r.taxYear}. Pay stubs are only for real payroll records.`),
  );

  target.replaceChildren(...nodes.filter((n): n is Node | string => n !== null && n !== undefined && n !== false));
}

/** The "why" text for one state or local tax line (New York). */
function stateTaxWhy(r: PaycheckResult, p: Parsed, code: NyTaxCode): Child {
  const sd = p.input.state;
  const d = r.state?.ny;
  if (!sd || !d || sd.incomeTax.type !== 'ny' || !sd.ny) return '';
  const it = sd.incomeTax;
  const o = d.options;
  const f = p.input.frequency;
  const src = (id: string): Child => {
    const s = sd.sources[id];
    return s ? ext(s.url, 'Source') : null;
  };
  const m = o.status === 'married' ? 'married' : 'single';
  const extra = (c: bigint): string => (c > 0n ? ` + ${usd(c)} extra (IT-2104)` : '');
  const gross = r.grossWages;
  if (code === 'ny-state') {
    const allow = it.nys.deductionAllowance[m][f] + o.allowancesNys * it.nys.exemptionAllowance[f];
    const how = d.nys.method === 'III' ? 'top-rate method (Method III)' : 'exact calculation (Method II)';
    return h('span', {}, `NYS-50-T-NYS (2026) ${how}: ${usd(gross)} wages + tips − ${usd(allow)} allowances = ${usd(d.nys.netWages)} · IT-2104: ${NY_STATUS_LABEL[o.status]}, ${o.allowancesNys} allowances${extra(o.extraNys)} `, src(it.nys.src));
  }
  if (code === 'nyc' && d.nyc) {
    const allow = it.nyc.deductionAllowance[m][f] + o.allowancesNyc * it.nyc.exemptionAllowance[f];
    return h('span', {}, `New York City resident, NYS-50-T-NYC (2026): ${usd(gross)} − ${usd(allow)} allowances = ${usd(d.nyc.netWages)} · ${o.allowancesNyc} NYC allowances${extra(o.extraNyc)} `, src(it.nyc.src));
  }
  if (code === 'yonkers-resident') {
    return h('span', {}, `Yonkers resident: ${percent(it.yonkers.residentShareOfStateTax)} of the New York State amount${extra(o.extraYonkers)} `, src(it.yonkers.src));
  }
  if (code === 'yonkers-nonresident') {
    const rate = percent(it.yonkers.nonresidentRate);
    const t =
      d.yonkersExclusion === null
        ? 'Works in Yonkers: pay too low this period for the nonresident tax'
        : d.yonkersExclusion === 0n
          ? `Works in Yonkers: ${rate} of ${usd(gross)} (no exclusion at this pay)`
          : `Works in Yonkers: ${rate} of ${usd(gross)} − ${usd(d.yonkersExclusion)} exclusion`;
    return h('span', {}, `${t}${extra(o.extraYonkers)} `, src(it.yonkers.src));
  }
  if (code === 'ny-pfl') {
    const cap = d.pflCapped ? ` · reached the ${usd(sd.ny.pfl.annualMaximum)} yearly maximum` : '';
    return h('span', {}, `${percent(sd.ny.pfl.rate)} of ${usd(gross)} (wages + tips)${cap} `, src(sd.ny.pfl.src));
  }
  if (code === 'ny-dbl') {
    const t = d.dblCapped
      ? `${percent(sd.ny.dbl.rate)} of ${usd(gross)} is more than the ${usd(sd.ny.dbl.weeklyMaximum)}-a-week maximum, so the maximum was used`
      : `${percent(sd.ny.dbl.rate)} of ${usd(gross)} (at most ${usd(sd.ny.dbl.weeklyMaximum)} a week)`;
    return h('span', {}, `${t} `, src(sd.ny.dbl.src));
  }
  return '';
}

function pdfButtons(a: ResultActions): HTMLElement {
  const btn = (label: string, cls: string, fn: () => void): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: cls }, label);
    b.addEventListener('click', fn);
    return b;
  };
  return h(
    'div',
    { class: 'pdf-actions' },
    h('div', { class: 'btns' }, btn('Download pay stubs + check (PDF)', 'primary', a.downloadFull), btn('Download check only', 'secondary', a.downloadCheck), btn('Put this pay on the check', 'secondary', a.fillCheck)),
    h('p', { class: 'small' }, 'The PDF uses the check number, signature, VOID and printing settings in "Print a check" at the top of the page. Print at 100% / Actual size.'),
  );
}
