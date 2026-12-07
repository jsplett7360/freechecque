/**
 * The check: front, back and the alignment test. Check size 8.5 x 3.5 in at the top of a US Letter
 * sheet (standard business voucher size). If the bank routing and account numbers are given, the MICR
 * line is drawn in the bottom band (micr.ts); otherwise that band stays empty.
 *
 * Back of the check (Reg CC, 12 CFR 229.35 and its former Appendix D): the trailing edge is "the left
 * side of the check looking at it from the front"; the depositary bank's area runs from 3.0 in from the
 * leading edge to 1.5 in from the trailing edge. So the payee endorses within 1.5 in of the trailing
 * edge, and nothing else is printed in the bank's area. The endorsement is never pre-signed.
 */
import type { Cents } from '../engine/index.ts';
import { IN, PAGE_W, fit, group, line, rect, text, textWidth, type Op } from './draw.ts';
import { BAND_BOTTOM, BAND_TOP, PITCH, POS1_FROM_RIGHT, micrLine, micrPath } from './micr.ts';
import { amountForBox, amountInWords } from './words.ts';

export const CHECK_H = 3.5 * IN;
/** Width of the payee endorsement strip at the trailing edge. */
export const ENDORSE_W = 1.5 * IN;
/** Bottom band: only the MICR line goes here (X9 TR 100: MICR clear band, 0.625 in). */
export const MICR_BAND = 0.625 * IN;

export interface CheckData {
  payerName: string;
  /** Lines of the payer address (up to 3 are printed). */
  payerAddress: string[];
  checkNo: string;
  /** Display date, e.g. 12/07/2026; '' prints a blank line. */
  date: string;
  payee: string;
  /** null prints an empty box and words line to fill in by hand. */
  amount: Cents | null;
  memo: string;
  void: boolean;
  /** Bank name, printed small above the memo; '' prints nothing. */
  bankName: string;
  /** 9 digits, or '' (no MICR line). */
  routing: string;
  /** Digits and dashes, or '' (no MICR line). */
  account: string;
}

/** Signature box on the front: above the signature line, aspect ratio kept, never stretched. */
export const SIG_BOX = { x: 4.8 * IN, y: 2.1 * IN, w: 3.3 * IN, h: 0.6 * IN };
export function signaturePlacement(imgW: number, imgH: number): { x: number; y: number; w: number; h: number } {
  const s = Math.min(SIG_BOX.w / imgW, SIG_BOX.h / imgH);
  const w = imgW * s;
  const h = imgH * s;
  return { x: SIG_BOX.x + (SIG_BOX.w - w) / 2, y: SIG_BOX.y + SIG_BOX.h - h, w, h };
}

const L = 0.4 * IN; // left margin
const R = 8.1 * IN; // right edge of fields

function voidMark(): Op {
  // Outline letters only, light gray: the writing underneath stays readable.
  return text(PAGE_W / 2, CHECK_H / 2 + 43, 120, 'VOID', { bold: true, align: 'center', outline: true, gray: 0.55 });
}

export function checkFront(c: CheckData, signature: { width: number; height: number } | null): Op[] {
  const ops: Op[] = [];
  // Payer
  if (c.payerName.trim()) ops.push(text(L, 0.45 * IN, 11, fit(c.payerName, 11, 4.2 * IN, true), { bold: true }));
  else ops.push(line(L, 0.47 * IN, 3.6 * IN, 0.47 * IN, { gray: 0.6 }));
  c.payerAddress.slice(0, 3).forEach((a, i) => ops.push(text(L, 0.62 * IN + i * 11, 9, fit(a, 9, 4.2 * IN))));

  // Check number
  if (c.checkNo.trim()) ops.push(text(R, 0.45 * IN, 11, `No. ${fit(c.checkNo, 11, 1.4 * IN, true)}`, { bold: true, align: 'right' }));
  else ops.push(text(R - 0.8 * IN - 3, 0.45 * IN, 9, 'No.', { align: 'right' }), line(R - 0.8 * IN, 0.47 * IN, R, 0.47 * IN, { gray: 0.6 }));

  // Date
  ops.push(text(5.55 * IN, 0.98 * IN, 7, 'DATE'), line(5.95 * IN, 0.98 * IN, R, 0.98 * IN));
  if (c.date) ops.push(text(6.05 * IN, 0.93 * IN, 11, c.date));

  // Payee and amount box
  ops.push(text(L, 1.33 * IN, 7, 'PAY TO THE'), text(L, 1.46 * IN, 7, 'ORDER OF'), line(1.15 * IN, 1.5 * IN, 6.3 * IN, 1.5 * IN));
  if (c.payee.trim()) ops.push(text(1.22 * IN, 1.44 * IN, 12, fit(c.payee, 12, 5.0 * IN)));
  ops.push(rect(6.5 * IN, 1.22 * IN, R - 6.5 * IN, 0.36 * IN, { width: 0.75 }));
  if (c.amount !== null) ops.push(text(R - 6, 1.46 * IN, 12, amountForBox(c.amount), { bold: true, align: 'right' }));
  else ops.push(text(6.5 * IN + 5, 1.46 * IN, 12, '$'));

  // Amount in words, filled to the end of the line with stars
  const wordsEnd = 7.35 * IN;
  ops.push(line(L, 1.98 * IN, wordsEnd, 1.98 * IN), text(7.42 * IN, 1.97 * IN, 8, 'DOLLARS', { bold: true }));
  if (c.amount !== null) {
    const words = fit(amountInWords(c.amount), 11, wordsEnd - L - 8);
    let filled = words;
    const starW = textWidth('*', 11);
    const room = wordsEnd - L - 6 - textWidth(words, 11);
    if (room > starW * 2) filled = `${words} ${'*'.repeat(Math.floor((room - textWidth(' ', 11)) / starW))}`;
    ops.push(text(L + 3, 1.93 * IN, 11, filled));
  }

  // Bank
  if (c.bankName.trim()) ops.push(text(L, 2.35 * IN, 8, fit(c.bankName, 8, 4.0 * IN, true), { bold: true }));

  // Memo and signature
  ops.push(text(L, 2.73 * IN, 7, 'MEMO'), line(0.82 * IN, 2.74 * IN, 4.2 * IN, 2.74 * IN));
  if (c.memo.trim()) ops.push(text(0.86 * IN, 2.69 * IN, 10, fit(c.memo, 10, 3.3 * IN)));
  ops.push(line(SIG_BOX.x, 2.72 * IN, R, 2.72 * IN), text((SIG_BOX.x + R) / 2, 2.84 * IN, 6.5, 'AUTHORIZED SIGNATURE', { align: 'center' }));
  if (signature) ops.push({ k: 'image', ...signaturePlacement(signature.width, signature.height) });

  // Bank numbers (MICR line), only when both are given and valid
  const micr = micrLine(c.routing, c.account, c.checkNo);
  if (micr) ops.push(micrPath(micr, PAGE_W, CHECK_H));

  // Cut line under the check
  ops.push(line(0, CHECK_H, PAGE_W, CHECK_H, { dash: true, gray: 0.5, width: 0.5 }));
  if (c.void) ops.push(voidMark());
  return ops;
}

/**
 * The back, drawn in the long-edge frame (flip.ts): the front's trailing (left) edge is at the right
 * edge of page 2. The endorsement text reads with that edge at the top, the usual way a check back is
 * read: local u runs along the edge (0-3.5 in), local v goes in from it (0-1.5 in is the payee strip).
 */
export function checkBack(c: Pick<CheckData, 'void'>): Op[] {
  const u0 = 0.2 * IN;
  const u1 = CHECK_H - 0.2 * IN;
  const strip: Op[] = [
    text(u0, 13, 8, 'ENDORSE HERE', { bold: true }),
    text(u0, 36, 12, 'X'),
    line(u0 + 11, 38, u1, 38, { width: 0.6 }),
    line(u0, 60, u1, 60, { width: 0.6 }),
    line(u0, 82, u1, 82, { width: 0.6 }),
    line(0, ENDORSE_W - 2, CHECK_H, ENDORSE_W - 2, { width: 1 }),
    text(CHECK_H / 2, ENDORSE_W + 7, 6, 'DO NOT WRITE, STAMP, OR SIGN BELOW THIS LINE', { bold: true, align: 'center' }),
    text(CHECK_H / 2, ENDORSE_W + 14, 6, 'RESERVED FOR FINANCIAL INSTITUTION USE', { align: 'center' }),
  ];
  const ops: Op[] = [group([0, 1, -1, 0, PAGE_W, 0], strip)];
  if (c.void) ops.push(voidMark());
  return ops;
}

// ---------------------------------------------------------------- alignment test

/** Points on the check area used by the alignment test (front coordinates). */
export const ALIGN_POINTS: [number, number][] = [
  [0.5 * IN, 0.5 * IN],
  [PAGE_W - 0.5 * IN, 0.5 * IN],
  [PAGE_W / 2, CHECK_H / 2],
  [0.5 * IN, CHECK_H - 0.5 * IN],
  [PAGE_W - 0.5 * IN, CHECK_H - 0.5 * IN],
];

function cross(x: number, y: number, label: string): Op[] {
  const a = 0.25 * IN;
  return [line(x - a, y, x + a, y, { width: 0.5 }), line(x, y - a, x, y + a, { width: 0.5 }), { k: 'rect', x: x - 6, y: y - 6, w: 12, h: 12, width: 0.5 }, text(x + 8, y - 8, 7, label)];
}

export function alignmentFront(): Op[] {
  return [
    text(L, 4.3 * IN, 16, 'Alignment test: FRONT (page 1)', { bold: true }),
    text(L, 4.65 * IN, 10, 'This side faces you. The top of this page is the top of the check.'),
    text(L, 4.9 * IN, 10, 'Hold the printed sheet up to a light: each mark should sit right on top of the mark on the back.'),
    text(L, 5.15 * IN, 10, 'If the back marks are off, note how many mm, set "Move the back" on the page and test again.'),
    rect(L, 5.6 * IN, 2 * IN, 1 * IN, { width: 0.75 }),
    text(L, 6.85 * IN, 9, 'The box above should measure exactly 2 in x 1 in. If it does not, print again at'),
    text(L, 7.03 * IN, 9, '100% / Actual size (not "Fit to page").'),
    line(0, CHECK_H, PAGE_W, CHECK_H, { dash: true, gray: 0.5 }),
    ...ALIGN_POINTS.flatMap(([x, y], i) => cross(x, y, `F${i + 1}`)),
    ...micrRuler(),
  ];
}

/**
 * Where the bank number line goes: the top of the 5/8 in band and a tick at each character position
 * 14-43 (On-Us symbol to the last transit symbol), 1/8 in apart, in the print band.
 */
function micrRuler(): Op[] {
  const top = CHECK_H - BAND_TOP;
  const bottom = CHECK_H - BAND_BOTTOM;
  const at = (pos: number): number => PAGE_W - POS1_FROM_RIGHT - (pos - 1) * PITCH;
  const ops: Op[] = [line(1.2 * IN, CHECK_H - MICR_BAND, 7.3 * IN, CHECK_H - MICR_BAND, { dash: true, gray: 0.6 })];
  for (let pos = 14; pos <= 43; pos++) ops.push(line(at(pos), pos % 5 === 0 ? top : top + 6, at(pos), bottom, { width: 0.4 }));
  ops.push(
    text(1.2 * IN, CHECK_H - MICR_BAND - 3, 7, 'Bank number line: bottom 5/8 in. Ticks = character positions 14 to 43, 1/8 in apart.', { gray: 0.3 }),
    text(at(14) + 3, bottom - 1, 6, '14'),
    text(at(43) - 3, bottom - 1, 6, '43', { align: 'right' }),
  );
  return ops;
}

/** The back marks, drawn in the long-edge frame behind each front mark. */
export function alignmentBack(): Op[] {
  return [
    text(L, 4.3 * IN, 16, 'Alignment test: BACK (page 2)', { bold: true }),
    text(L, 4.65 * IN, 10, 'Mark B1 should be behind F1, B2 behind F2, and so on.'),
    ...ALIGN_POINTS.flatMap(([x, y], i) => cross(PAGE_W - x, y, `B${i + 1}`)),
  ];
}
