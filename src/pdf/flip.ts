/**
 * Where the back page lands behind the front.
 *
 * Everything on page 2 is drawn in the "long-edge frame": the sheet turned over like a book page, so a
 * point (x, y) on the back sits behind (PAGE_W - x, y) on the front. For short-edge printing (the sheet
 * turned over its top edge) the printer expects page 2 the other way up, so the long-edge drawing is
 * turned 180 degrees: a point (x, y) on page 2 then sits behind (x, PAGE_H - y) on the front.
 * An optional nudge in millimetres moves page 2 for printers that feed slightly off.
 */
import { PAGE_H, PAGE_W, compose, translate, type Matrix } from './draw.ts';

export type Flip = 'long' | 'short';
export const FLIPS: readonly Flip[] = ['long', 'short'];
export const MM = 72 / 25.4;
/** Largest nudge allowed, in mm (a typo guard). */
export const MAX_NUDGE_MM = 10;

export interface Nudge {
  /** Move the back to the right (mm, as you look at page 2). */
  x: number;
  /** Move the back down (mm, as you look at page 2). */
  y: number;
}
export const NO_NUDGE: Nudge = { x: 0, y: 0 };

/** Matrix from the long-edge frame to page 2 as it must be printed. */
export function backPageMatrix(flip: Flip, nudge: Nudge = NO_NUDGE): Matrix {
  const turn: Matrix = flip === 'short' ? [-1, 0, 0, -1, PAGE_W, PAGE_H] : [1, 0, 0, 1, 0, 0];
  return compose(turn, translate(nudge.x * MM, nudge.y * MM));
}

/** The front point that a point drawn at (x, y) in the long-edge frame sits behind (no nudge). */
export function frontPointBehind(x: number, y: number): [number, number] {
  return [PAGE_W - x, y];
}
