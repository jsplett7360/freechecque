/**
 * The MICR line (bank numbers) at the bottom of the check, drawn as filled outlines: no font file.
 *
 * Character shapes: E-13B, from the dimensioned drawings in AusPayNet "Magnetic Ink Character
 * Recognition (MICR) Technical Specifications" v3.3.2 (Sept. 2017), Appendix 1, pages 54-56, and its
 * Table 1 (page 14: height 0.117 in; widths 0.052-0.091 in), cross-checked with Payments Canada
 * Standard 006, Appendix I. Every dimension there is a multiple of 0.0065 in (half of the 0.013 in grid),
 * so outlines below are in that unit U, measured from each drawing's centre lines (x right, y UP).
 * Corners are rounded with radius 0.0065 in (zero: 0.026 in outside, 0.013 in inside), as stated.
 *
 * Placement (US): ASC X9 TR 100-2013 glossary: 0.625 in clear band, 0.250 in print band, amount
 * field positions 1-12, routing field 33-43, On-Us field between them, auxiliary On-Us field to the
 * left of the routing field (check serial number on checks of sufficient length). Pitch 0.125 in
 * (AusPayNet 2.1.3: spacing measured between the RIGHT average edges of adjacent characters, so each
 * character's right edge sits on its position). Position 1's right edge 5/16 in from the right edge and
 * the print band from 3/16 in above the bottom edge: Payments Canada Standard 006, 4.4 and 4.4.1 (the
 * US text, ANSI X9.100-160-1, is not free; vendor guides give the same numbers).
 *
 * Printing with ordinary toner is NOT magnetic; the page says so.
 */
import { IN, type PathOp, type PathSeg } from './draw.ts';

/** Our names for the four symbols. */
export const TRANSIT = 'T';
export const AMOUNT = 'A';
export const ON_US = 'U';
export const DASH = 'D';
export type MicrChar = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'A' | 'U' | 'D';

/** Half a grid square, in inches. */
export const U = 0.0065;
/** Character pitch. */
export const PITCH = 0.125 * IN;
/** Right edge of position 1, from the check's right edge. */
export const POS1_FROM_RIGHT = (5 / 16) * IN;
/** Print band, above the check's bottom edge. */
export const BAND_BOTTOM = (3 / 16) * IN;
export const BAND_TOP = (7 / 16) * IN;

type Pt = readonly [number, number];
interface Contour {
  pts: Pt[];
  /** Corner radius in U. */
  r: number;
}
const c = (r: number, ...pts: Pt[]): Contour => ({ pts, r });

/** Outlines in U from the drawings' centre lines. Holes are separate contours (even-odd fill). */
const RAW: Record<MicrChar, Contour[]> = {
  '0': [c(4, [-13, 9], [1, 9], [1, -9], [-13, -9]), c(2, [-11, 7], [-1, 7], [-1, -7], [-11, -7])],
  '1': [c(1, [-4, 9], [0, 9], [0, -1], [4, -1], [4, -9], [-4, -9], [-4, -1], [-2, -1], [-2, 6], [-4, 6])],
  '2': [c(1, [-7, 9], [1, 9], [1, -1], [-5, -1], [-5, -7], [1, -7], [1, -9], [-7, -9], [-7, 1], [-1, 1], [-1, 7], [-7, 7])],
  '3': [c(1, [-8, 9], [0, 9], [0, 0], [2, 0], [2, -9], [-8, -9], [-8, -7], [-2, -7], [-2, -1], [-8, -1], [-8, 1], [-2, 1], [-2, 7], [-8, 7])],
  '4': [c(1, [-10, 9], [-6, 9], [-6, -3], [-2, -3], [-2, -1], [2, -1], [2, -9], [-2, -9], [-2, -5], [-10, -5])],
  '5': [c(1, [-9, 9], [1, 9], [1, 7], [-7, 7], [-7, 1], [1, 1], [1, -9], [-9, -9], [-9, -7], [-1, -7], [-1, -1], [-9, -1])],
  '6': [c(1, [-11, 9], [-3, 9], [-3, 4], [-5, 4], [-5, 7], [-9, 7], [-9, -1], [1, -1], [1, -9], [-11, -9]), c(1, [-9, -3], [-1, -3], [-1, -7], [-9, -7])],
  // The diagonal: outer edge from (1, 0.0110 in) to the stem at 0.0085 in below the centre line.
  '7': [c(1, [-9, 9], [1, 9], [1, 0.011 / U], [-3, -0.0085 / U], [-3, -9], [-5, -9], [-5, -0.31], [-1, 2.69], [-1, 7], [-7, 7], [-7, 3], [-9, 3])],
  '8': [c(1, [-10, 9], [0, 9], [0, 0], [2, 0], [2, -9], [-12, -9], [-12, 0], [-10, 0]), c(1, [-8, 0.045 / U], [-2, 0.045 / U], [-2, 1], [-8, 1]), c(1, [-8, -1], [-2, -1], [-2, -0.045 / U], [-8, -0.045 / U])],
  '9': [c(1, [-10, 9], [2, 9], [2, -9], [-2, -9], [-2, -1], [-10, -1]), c(1, [-8, 7], [0, 7], [0, 1], [-8, 1])],
  T: [c(1, [-11, 6], [-7, 6], [-7, -6], [-11, -6]), c(1, [-3, 9], [3, 9], [3, 3], [-3, 3]), c(1, [-3, -3], [3, -3], [3, -9], [-3, -9])],
  A: [c(1, [-2, 9], [2, 9], [2, 1], [-2, 1]), c(1, [-6, 4.5], [-4, 4.5], [-4, -4.5], [-6, -4.5]), c(1, [-12, -1], [-8, -1], [-8, -9], [-12, -9])],
  U: [c(1, [-11, 6], [-9, 6], [-9, -6], [-11, -6]), c(1, [-7, 6], [-5, 6], [-5, -6], [-7, -6]), c(1, [-3, 8], [3, 8], [3, 0], [-3, 0])],
  D: [c(1, [-13, 4], [-9, 4], [-9, -4], [-13, -4]), c(1, [-7, 4], [-3, 4], [-3, -4], [-7, -4]), c(1, [-1, 4], [1, 4], [1, -4], [-1, -4])],
};

/** Outlines with each character's right edge at x = 0 (still in U, y up). */
export const GLYPHS: Record<MicrChar, Contour[]> = Object.fromEntries(
  Object.entries(RAW).map(([k, cs]) => {
    const right = Math.max(...cs.flatMap((ct) => ct.pts.map((p) => p[0])));
    return [k, cs.map((ct) => ({ r: ct.r, pts: ct.pts.map(([x, y]) => [x - right, y] as Pt) }))];
  }),
) as Record<MicrChar, Contour[]>;

/** Size of a character in inches: [width, height]. */
export function glyphSize(ch: MicrChar): [number, number] {
  const pts = GLYPHS[ch].flatMap((ct) => ct.pts);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [(Math.max(...xs) - Math.min(...xs)) * U, (Math.max(...ys) - Math.min(...ys)) * U];
}

const K = 0.5523; // circle-to-Bezier constant

/** One contour as path segments, with rounded corners. `tx` maps glyph units (U, y up) to the page. */
function contourPath(ct: Contour, tx: (p: Pt) => Pt): PathSeg[] {
  const pts = ct.pts;
  const n = pts.length;
  const segs: PathSeg[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[(i + n - 1) % n]!;
    const v = pts[i]!;
    const q = pts[(i + 1) % n]!;
    const toward = (a: Pt, b: Pt, d: number): Pt => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len];
    };
    // Never round more than half of a side.
    const r = Math.min(ct.r, Math.hypot(p[0] - v[0], p[1] - v[1]) / 2, Math.hypot(q[0] - v[0], q[1] - v[1]) / 2);
    const a = toward(v, p, r);
    const b = toward(v, q, r);
    const c1: Pt = [a[0] + (v[0] - a[0]) * K, a[1] + (v[1] - a[1]) * K];
    const c2: Pt = [b[0] + (v[0] - b[0]) * K, b[1] + (v[1] - b[1]) * K];
    segs.push(i === 0 ? ['M', ...tx(a)] : ['L', ...tx(a)]);
    segs.push(['C', ...tx(c1), ...tx(c2), ...tx(b)]);
  }
  segs.push(['Z']);
  return segs;
}

/** Characters by position (1 = rightmost). */
export type MicrLine = Map<number, MicrChar>;

/** Draw a MICR line. `checkRight` and `checkBottom` are the check's right and bottom edges (page points). */
export function micrPath(line: MicrLine, checkRight: number, checkBottom: number): PathOp {
  const centerY = checkBottom - (BAND_BOTTOM + BAND_TOP) / 2;
  const d: PathSeg[] = [];
  for (const [pos, ch] of line) {
    const right = checkRight - POS1_FROM_RIGHT - (pos - 1) * PITCH;
    const tx = ([x, y]: Pt): Pt => [right + x * U * IN, centerY - y * U * IN];
    for (const ct of GLYPHS[ch]) d.push(...contourPath(ct, tx));
  }
  return { k: 'path', d };
}

// ---------------------------------------------------------------- what goes on the line

export const ROUTING_LEN = 9;
export const ACCOUNT_MAX = 17;
export const SERIAL_MAX = 15;

/** Routing number check digit: weights 3, 7, 1 repeated; the weighted sum is a multiple of 10. */
export function routingChecksumOk(routing: string): boolean {
  if (!/^\d{9}$/.test(routing)) return false;
  const w = [3, 7, 1, 3, 7, 1, 3, 7, 1];
  return [...routing].reduce((s, ch, i) => s + Number(ch) * w[i]!, 0) % 10 === 0;
}

export const validRouting = (s: string): boolean => /^\d{9}$/.test(s);
/** Digits and dashes, starting and ending with a digit. */
export const validAccount = (s: string): boolean => s.length <= ACCOUNT_MAX && /^\d(?:[\d-]*\d)?$/.test(s);
export const validSerial = (s: string): boolean => /^\d{1,15}$/.test(s);

/**
 * Field layout (positions from the right):
 *   1-12 amount: left blank (the bank encodes it);  13: blank;
 *   14 On-Us symbol, account to its left (On-Us field, ends by 32);
 *   33 and 43 transit symbols, routing digits 34-42;  44: blank;
 *   45 On-Us symbol, serial (check number), On-Us symbol (auxiliary On-Us), only if the serial is digits.
 * Returns null unless both the routing and account numbers are valid.
 */
export function micrLine(routing: string, account: string, serial: string): MicrLine | null {
  if (!validRouting(routing) || !validAccount(account)) return null;
  const m: MicrLine = new Map();
  m.set(14, ON_US);
  [...account].reverse().forEach((ch, i) => m.set(15 + i, ch === '-' ? DASH : (ch as MicrChar)));
  m.set(33, TRANSIT);
  [...routing].reverse().forEach((ch, i) => m.set(34 + i, ch as MicrChar));
  m.set(43, TRANSIT);
  if (validSerial(serial)) {
    m.set(45, ON_US);
    [...serial].reverse().forEach((ch, i) => m.set(46 + i, ch as MicrChar));
    m.set(46 + serial.length, ON_US);
  }
  return m;
}
