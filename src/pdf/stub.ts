/**
 * Pay stub layout: the employee copy (middle of page 1) and the employer copy (bottom). The stub data
 * arrive as display strings (built in src/ui/stub-data.ts), so this file only places them.
 * Every stub carries the tax year and the disclaimer; the check face carries neither.
 */
import { CHECK_H } from './check.ts';
import { IN, PAGE_W, fit, line, text, wrap, type Op } from './draw.ts';

export const STUB_H = 3.75 * IN;
export const EMPLOYEE_STUB_Y = CHECK_H;
export const EMPLOYER_STUB_Y = CHECK_H + STUB_H;

export interface StubRow {
  label: string;
  hours?: string;
  amount: string;
}

export interface StubData {
  taxYear: number;
  employerName: string;
  employerAddress: string;
  employeeName: string;
  checkNo: string;
  /** Display strings; '' prints a blank line. */
  periodStart: string;
  periodEnd: string;
  payDate: string;
  earnings: StubRow[];
  gross: string;
  taxes: StubRow[];
  deductions: StubRow[];
  totalTaxes: string;
  net: string;
  /** Extra facts printed under the tables (YTD, taxes not withheld, ...). */
  notes: string[];
  /** Every default used. Never empty-handed: the caller lists each one. */
  assumptions: string[];
}

export const DISCLAIMER = 'Estimates only, not tax or legal advice. Check with a payroll professional. For real payroll records only.';

const L = 0.4 * IN;
const R = PAGE_W - 0.4 * IN;
const MID = 4.35 * IN;

function field(x: number, y: number, label: string, value: string, width: number): Op[] {
  const ops: Op[] = [text(x, y, 6.5, label.toUpperCase(), { gray: 0.35 })];
  if (value.trim()) ops.push(text(x, y + 10, 8.5, fit(value, 8.5, width)));
  else ops.push(line(x, y + 11, x + width, y + 11, { gray: 0.6 }));
  return ops;
}

function table(x0: number, x1: number, y: number, title: string, rows: StubRow[], withHours: boolean, total?: [string, string]): { ops: Op[]; y: number } {
  const ops: Op[] = [text(x0, y, 7.5, title, { bold: true })];
  if (withHours) ops.push(text(x1 - 62, y, 6.5, 'HOURS', { align: 'right', gray: 0.35 }));
  ops.push(text(x1, y, 6.5, 'AMOUNT', { align: 'right', gray: 0.35 }), line(x0, y + 3, x1, y + 3, { width: 0.5 }));
  let yy = y + 13;
  const labelW = x1 - x0 - (withHours ? 110 : 64);
  for (const r of rows) {
    ops.push(text(x0, yy, 7.5, fit(r.label, 7.5, labelW)));
    if (withHours && r.hours) ops.push(text(x1 - 62, yy, 7.5, r.hours, { align: 'right' }));
    ops.push(text(x1, yy, 7.5, r.amount, { align: 'right' }));
    yy += 10;
  }
  if (total) {
    ops.push(line(x0, yy - 7, x1, yy - 7, { width: 0.4, gray: 0.4 }), text(x0, yy + 2, 7.5, total[0], { bold: true }), text(x1, yy + 2, 7.5, total[1], { bold: true, align: 'right' }));
    yy += 12;
  }
  return { ops, y: yy };
}

/** Lines of assumptions/notes wrapped to the stub width. */
export function assumptionLines(d: Pick<StubData, 'assumptions'>): string[] {
  return d.assumptions.flatMap((a) => wrap(`- ${a}`, 6.5, R - L));
}

/**
 * One stub at vertical offset `top`. Returns the ops and the assumption lines that did not fit
 * (printed on the back of that stub by the caller).
 */
export function stub(d: StubData, top: number, copy: 'employee' | 'employer'): { ops: Op[]; overflow: string[] } {
  const y = (v: number): number => top + v;
  const ops: Op[] = [
    text(L, y(20), 10, copy === 'employee' ? 'EMPLOYEE PAY STUB - keep for your records' : 'EMPLOYER COPY - keep with your payroll records', { bold: true }),
    text(R, y(20), 9, `Tax year ${d.taxYear}`, { bold: true, align: 'right' }),
    ...field(L, y(34), 'Employer', d.employerName, 2.6 * IN),
    ...field(L, y(58), 'Employer address', d.employerAddress, 2.6 * IN),
    ...field(3.2 * IN, y(34), 'Employee', d.employeeName, 2.3 * IN),
    ...field(3.2 * IN, y(58), 'Check no.', d.checkNo, 1.2 * IN),
    ...field(5.75 * IN, y(34), 'Pay period', d.periodStart || d.periodEnd ? `${d.periodStart || '____'} to ${d.periodEnd || '____'}` : '', 2.35 * IN),
    ...field(5.75 * IN, y(58), 'Pay date', d.payDate, 1.4 * IN),
  ];

  const left = table(L, MID - 0.15 * IN, y(92), 'EARNINGS', d.earnings, true, ['Gross pay', d.gross]);
  const right = table(MID + 0.15 * IN, R, y(92), 'TAXES WITHHELD', d.taxes, false, ['Total taxes', d.totalTaxes]);
  ops.push(...left.ops, ...right.ops);
  let leftY = left.y;
  let rightY = right.y;
  // Deductions go under the shorter column (net pay always stays under the taxes), so a long New York
  // tax list plus deductions still leaves room above the disclaimer.
  if (d.deductions.length > 0) {
    const underLeft = leftY + 4 < rightY + 4 + 14;
    const ded = underLeft
      ? table(L, MID - 0.15 * IN, leftY + 4, 'OTHER DEDUCTIONS (AFTER TAX)', d.deductions, false)
      : table(MID + 0.15 * IN, R, rightY + 4, 'OTHER DEDUCTIONS (AFTER TAX)', d.deductions, false);
    ops.push(...ded.ops);
    if (underLeft) leftY = ded.y;
    else rightY = ded.y;
  }
  // Net pay, under the right column.
  const netY = rightY + 6;
  ops.push(text(MID + 0.15 * IN, netY, 10, 'NET PAY', { bold: true }), text(R, netY, 11, d.net, { bold: true, align: 'right' }));

  // Notes, then assumptions: as many lines as fit at least 6 pt above the disclaimer, the rest on the back.
  // When not even the "Continued" line fits, the heading (or the disclaimer line) says so.
  const disclaimerY = y(STUB_H - 10);
  let yy = Math.max(leftY, netY + 4) + 6;
  const noteLines = d.notes.flatMap((n) => wrap(n, 7, R - L));
  let nShown = 0;
  for (; nShown < noteLines.length && yy <= disclaimerY - 6; nShown++) {
    ops.push(text(L, yy, 7, noteLines[nShown]!));
    yy += 9;
  }
  const lines = [...noteLines.slice(nShown), ...assumptionLines(d)];
  let overflow: string[] = [];
  let disclaimer = `${DISCLAIMER} Tax year ${d.taxYear}.`;
  if (lines.length > 0) {
    yy += 2;
    const heading = 'ASSUMPTIONS AND NOTES (fill in the form to change the assumptions)';
    if (yy > disclaimerY - 8) {
      overflow = lines;
      disclaimer = `Notes and assumptions: see the back. ${disclaimer}`;
    } else {
      const room = Math.max(0, Math.floor((disclaimerY - 6 - (yy + 9)) / 8));
      if (room === 0) {
        overflow = lines;
        ops.push(text(L, yy, 7, `${heading}: continued on the back of this stub.`, { bold: true }));
      } else {
        ops.push(text(L, yy, 7, heading, { bold: true }));
        yy += 9;
        const shown = lines.length <= room ? lines : lines.slice(0, room - 1);
        for (const l of shown) {
          ops.push(text(L, yy, 6.5, l));
          yy += 8;
        }
        if (shown.length < lines.length) {
          overflow = lines.slice(shown.length);
          ops.push(text(L, yy, 6.5, 'Continued on the back of this stub.', { bold: true }));
        }
      }
    }
  }
  ops.push(text(L, disclaimerY, 6.5, disclaimer, { gray: 0.25 }));
  if (copy === 'employee') ops.push(line(0, top + STUB_H, PAGE_W, top + STUB_H, { dash: true, gray: 0.5 }));
  return { ops, overflow };
}

/** The back of a stub (long-edge frame: same height on the sheet), only when assumptions overflow. */
export function stubBack(d: Pick<StubData, 'taxYear'>, top: number, overflow: string[]): Op[] {
  if (overflow.length === 0) return [];
  const ops: Op[] = [text(L, top + 20, 9, 'Assumptions and notes (continued)', { bold: true })];
  let yy = top + 34;
  for (const l of overflow) {
    ops.push(text(L, yy, 7, l));
    yy += 9;
  }
  ops.push(text(L, top + STUB_H - 10, 6.5, `${DISCLAIMER} Tax year ${d.taxYear}.`, { gray: 0.25 }));
  return ops;
}
