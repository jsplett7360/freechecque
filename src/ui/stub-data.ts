/**
 * Engine result + form -> display strings for the pay stub and the check. Pure (no DOM), so tested.
 */
import { add, ZERO, type Cents, type PaycheckResult, type Rat } from '../engine/index.ts';
import type { CheckData, StubData, StubRow } from '../pdf/index.ts';
import type { Parsed } from './form.ts';
import { STATE_TAX_LABEL, WARNING_TEXT } from './text.ts';
import { dateText, hours, usd } from './format.ts';

const STUB_LABEL: Record<PaycheckResult['earnings'][number]['code'], string> = {
  regular: 'Regular pay',
  overtime: 'Overtime pay',
  'spread-of-hours': 'Spread of hours pay',
  'minimum-wage-shortfall': 'Minimum wage top-up',
  'tip-make-up': 'Tip credit make-up',
  'service-charges': 'Service charges (wages)',
  'other-wages': 'Other wages',
  'tips-received': 'Tips already received (taxed, not paid here)',
  'tips-on-check': 'Card tips paid on this check',
};

/** 2026-10-09 -> 10/09/2026 (the usual US check date); '' stays ''. */
export function checkDate(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${m}/${d}/${y}`;
}

const shortDate = (iso: string): string => (iso ? dateText(iso) : '');

/** State and local taxes and contributions withheld (New York; 0 elsewhere). */
export function stateWithheld(r: PaycheckResult): Cents {
  return (r.state?.taxes ?? []).reduce((s, l) => s + l.withheld, 0n);
}

/** State and local amounts due but not withheld (pay too small). */
export function stateUncollected(r: PaycheckResult): Cents {
  return (r.state?.taxes ?? []).reduce((s, l) => s + (l.due - l.withheld), 0n);
}

export function withheldTotal(r: PaycheckResult): Cents {
  const t = r.taxesWithheld;
  return t.federalIncomeTax + t.socialSecurity + t.medicare + t.additionalMedicare + stateWithheld(r);
}

export function stubData(r: PaycheckResult, p: Parsed, checkNo: string): StubData {
  const { meta, input } = p;
  const sumR = (f: (w: PaycheckResult['workweeks'][number]) => Rat): Rat => r.workweeks.reduce((s, w) => add(s, f(w)), ZERO);
  const earnings: StubRow[] = r.earnings.map((e) => {
    const h = e.code === 'regular' ? hours(sumR((w) => w.straightHours)) : e.code === 'overtime' ? hours(sumR((w) => w.overtimeHours)) : undefined;
    return { label: STUB_LABEL[e.code], ...(h ? { hours: h } : {}), amount: usd(e.amount) };
  });
  const t = r.taxesWithheld;
  const taxes: StubRow[] = [
    { label: 'Federal income tax', amount: usd(t.federalIncomeTax) },
    { label: 'Social Security', amount: usd(t.socialSecurity) },
    { label: 'Medicare', amount: usd(t.medicare) },
  ];
  if (r.taxesDue.additionalMedicare > 0n) taxes.push({ label: 'Additional Medicare', amount: usd(t.additionalMedicare) });
  if (r.state && r.state.taxes.length > 0) {
    for (const l of r.state.taxes) taxes.push({ label: STATE_TAX_LABEL[l.code], amount: usd(l.withheld) });
  } else {
    taxes.push(r.state ? { label: `${r.state.name} state income tax`, amount: usd(r.state.incomeTax) } : { label: 'State taxes', amount: 'not calculated' });
  }

  const notes: string[] = [`Year-to-date gross after this check: ${usd(input.ytdWagesBefore + r.grossWages)}.`];
  // New York pay stubs must show the tip credit claimed (12 NYCRR 146-2.3).
  const tipCredit = r.workweeks.reduce((s, w) => s + w.tipCreditTaken, 0n);
  if (r.state?.ny && tipCredit > 0n) notes.push(`Tip credit claimed: ${usd(tipCredit)}.`);
  const u = r.uncollected;
  const uncollected = u.federalIncomeTax + u.socialSecurity + u.medicare + u.additionalMedicare + stateUncollected(r);
  if (uncollected > 0n) notes.push(`Taxes not withheld because the pay was too small: ${usd(uncollected)}.`);

  return {
    taxYear: r.taxYear,
    employerName: meta.employerName,
    employerAddress: meta.employerAddress.replace(/\s*\n\s*/g, ', '),
    employeeName: meta.employeeName,
    checkNo,
    periodStart: shortDate(meta.periodStart),
    periodEnd: shortDate(meta.periodEnd),
    payDate: shortDate(meta.payDate),
    earnings,
    gross: usd(r.grossWages),
    taxes,
    deductions: r.deductions.map((d) => ({ label: d.label, amount: usd(d.taken) })),
    totalTaxes: usd(withheldTotal(r)),
    net: usd(r.netPay),
    notes,
    assumptions: [...p.assumptions, ...r.warnings.map((w) => WARNING_TEXT[w])],
  };
}

/** The check for a calculated paycheck; check number, VOID and bank details come from the check panel. */
export function checkFromPay(r: PaycheckResult, p: Parsed, extra: Pick<CheckData, 'checkNo' | 'void' | 'bankName' | 'routing' | 'account'>): CheckData {
  const { meta } = p;
  return {
    payerName: meta.employerName,
    payerAddress: addressLines(meta.employerAddress),
    checkNo: extra.checkNo,
    date: checkDate(meta.payDate),
    payee: meta.employeeName,
    amount: r.netPay,
    memo: payPeriodMemo(meta.periodStart, meta.periodEnd),
    void: extra.void,
    bankName: extra.bankName,
    routing: extra.routing,
    account: extra.account,
  };
}

export function payPeriodMemo(start: string, end: string): string {
  if (!start && !end) return '';
  return `Pay period ${start ? dateText(start) : '?'} - ${end ? dateText(end) : '?'}`;
}

/** Up to 3 address lines: typed line breaks, or split after the first comma if typed on one line. */
export function addressLines(addr: string): string[] {
  const lines = addr.split(/\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 1) {
    const i = lines[0]!.indexOf(',');
    if (i > 0) return [lines[0]!.slice(0, i).trim(), lines[0]!.slice(i + 1).trim()].filter(Boolean);
  }
  return lines.slice(0, 3);
}
