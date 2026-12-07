/**
 * A tiny drawing model shared by the PDF writer and the QA SVG renderer. Pure: no DOM.
 * Units are PDF points (72 per inch); the origin is the TOP-LEFT of the page and y grows downward.
 * Text y is the baseline.
 */
import { HELVETICA, HELVETICA_BOLD, WIN_ANSI_HIGH } from './metrics.ts';

export const IN = 72;
export const PAGE_W = 8.5 * IN; // US Letter
export const PAGE_H = 11 * IN;

/** [a b c d e f]: x' = a*x + c*y + e, y' = b*x + d*y + f (same meaning as PDF `cm` and SVG matrix()). */
export type Matrix = readonly [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
export const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
/** m1 then m2 (apply m1 first). */
export function compose(m1: Matrix, m2: Matrix): Matrix {
  const [a, b, c, d, e, f] = m1;
  const [A, B, C, D, E, F] = m2;
  return [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F];
}
export function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export interface TextOp {
  k: 'text';
  x: number;
  y: number;
  size: number;
  text: string;
  bold?: boolean;
  align?: 'left' | 'right' | 'center';
  /** 0 = black, 1 = white. */
  gray?: number;
  /** Outline letters (stroke only), e.g. VOID. */
  outline?: boolean;
}
export interface LineOp {
  k: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width?: number;
  gray?: number;
  dash?: boolean;
}
export interface RectOp {
  k: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
  width?: number;
  gray?: number;
  /** Fill gray instead of stroking. */
  fill?: number;
}
/** The one image we draw (the signature), placed in the box x, y, w, h. */
export interface ImageOp {
  k: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface GroupOp {
  k: 'group';
  m: Matrix;
  ops: Op[];
}
/** A filled black outline (MICR characters). Subpaths are filled with the even-odd rule, so holes work. */
export type PathSeg = ['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];
export interface PathOp {
  k: 'path';
  d: PathSeg[];
}
export type Op = TextOp | LineOp | RectOp | ImageOp | PathOp | GroupOp;
export type Page = Op[];

/** Signature pixels as the PDF needs them: 8-bit RGB and an 8-bit alpha mask. */
export interface RasterImage {
  width: number;
  height: number;
  rgb: Uint8Array;
  alpha: Uint8Array;
}

// ---------------------------------------------------------------- text encoding and metrics

/** One WinAnsi byte for a character, or null if the built-in fonts cannot print it. */
export function winAnsiByte(ch: string): number | null {
  const cp = ch.codePointAt(0)!;
  if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) return cp;
  return WIN_ANSI_HIGH.get(cp) ?? null;
}

/** Characters in `s` that the PDF fonts cannot print (each listed once). */
export function unprintable(s: string): string[] {
  const out = new Set<string>();
  for (const ch of normalizeText(s)) if (winAnsiByte(ch) === null) out.add(ch);
  return [...out];
}

/** Tabs and line breaks become spaces; other control characters are dropped. */
export function normalizeText(s: string): string {
  return s.replace(/[\t\r\n]+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '');
}

/** WinAnsi bytes for `s`; anything unprintable becomes "?". */
export function encode(s: string): number[] {
  return [...normalizeText(s)].map((ch) => winAnsiByte(ch) ?? 0x3f);
}

export function textWidth(s: string, size: number, bold = false): number {
  const w = bold ? HELVETICA_BOLD : HELVETICA;
  let units = 0;
  for (const b of encode(s)) units += w[b - 32] ?? 0;
  return (units * size) / 1000;
}

/** Greedy word wrap to `maxWidth`. A single word longer than the line is cut. */
export function wrap(s: string, size: number, maxWidth: number, bold = false): string[] {
  const words = normalizeText(s).split(' ').filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (textWidth(next, size, bold) <= maxWidth) {
      cur = next;
      continue;
    }
    if (cur) lines.push(cur);
    cur = word;
    while (textWidth(cur, size, bold) > maxWidth && cur.length > 1) {
      let i = cur.length - 1;
      while (i > 1 && textWidth(cur.slice(0, i), size, bold) > maxWidth) i--;
      lines.push(cur.slice(0, i));
      cur = cur.slice(i);
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Cut `s` to fit `maxWidth`, ending with "..." when cut. */
export function fit(s: string, size: number, maxWidth: number, bold = false): string {
  const t = normalizeText(s);
  if (textWidth(t, size, bold) <= maxWidth) return t;
  let i = t.length;
  while (i > 0 && textWidth(`${t.slice(0, i)}...`, size, bold) > maxWidth) i--;
  return `${t.slice(0, i).trimEnd()}...`;
}

// ---------------------------------------------------------------- small builders

export const text = (x: number, y: number, size: number, s: string, opts: Partial<Omit<TextOp, 'k' | 'x' | 'y' | 'size' | 'text'>> = {}): TextOp => ({ k: 'text', x, y, size, text: s, ...opts });
export const line = (x1: number, y1: number, x2: number, y2: number, opts: Partial<Omit<LineOp, 'k' | 'x1' | 'y1' | 'x2' | 'y2'>> = {}): LineOp => ({ k: 'line', x1, y1, x2, y2, ...opts });
export const rect = (x: number, y: number, w: number, h: number, opts: Partial<Omit<RectOp, 'k' | 'x' | 'y' | 'w' | 'h'>> = {}): RectOp => ({ k: 'rect', x, y, w, h, ...opts });
export const group = (m: Matrix, ops: Op[]): GroupOp => ({ k: 'group', m, ops });

/** Every op flattened with its final page matrix (for tests and the SVG renderer). */
export function flatten(ops: Op[], m: Matrix = IDENTITY): { op: Exclude<Op, GroupOp>; m: Matrix }[] {
  const out: { op: Exclude<Op, GroupOp>; m: Matrix }[] = [];
  for (const op of ops) {
    if (op.k === 'group') out.push(...flatten(op.ops, compose(op.m, m)));
    else out.push({ op, m });
  }
  return out;
}
