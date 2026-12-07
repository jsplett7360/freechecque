/**
 * The three PDFs: full (check + employee stub + employer copy, 2 pages), check only (2 pages) and the
 * alignment test (2 pages). Page 2 is always drawn in the long-edge frame and turned for the chosen flip.
 */
import { group, type Page } from './draw.ts';
import { alignmentBack, alignmentFront, checkBack, checkFront, type CheckData } from './check.ts';
import { backPageMatrix, type Flip, type Nudge } from './flip.ts';
import { EMPLOYEE_STUB_Y, EMPLOYER_STUB_Y, stub, stubBack, type StubData } from './stub.ts';
import { writePdf, type PdfImageData } from './writer.ts';

export interface PrintOptions {
  flip: Flip;
  nudge: Nudge;
}

const back = (o: PrintOptions, ops: Page): Page => [group(backPageMatrix(o.flip, o.nudge), ops)];

export function checkPages(c: CheckData, sig: { width: number; height: number } | null, o: PrintOptions): Page[] {
  return [checkFront(c, sig), back(o, checkBack(c))];
}

export function fullPages(c: CheckData, s: StubData, sig: { width: number; height: number } | null, o: PrintOptions): Page[] {
  const emp = stub(s, EMPLOYEE_STUB_Y, 'employee');
  const er = stub(s, EMPLOYER_STUB_Y, 'employer');
  return [
    [...checkFront(c, sig), ...emp.ops, ...er.ops],
    back(o, [...checkBack(c), ...stubBack(s, EMPLOYEE_STUB_Y, emp.overflow), ...stubBack(s, EMPLOYER_STUB_Y, er.overflow)]),
  ];
}

export function alignmentPages(o: PrintOptions): Page[] {
  return [alignmentFront(), back(o, alignmentBack())];
}

export function toPdf(pages: Page[], title: string, image: PdfImageData | null = null): Uint8Array {
  return writePdf(pages, { title, image });
}

export type { CheckData } from './check.ts';
export type { StubData, StubRow } from './stub.ts';
export type { Flip, Nudge } from './flip.ts';
export type { PdfImageData } from './writer.ts';
