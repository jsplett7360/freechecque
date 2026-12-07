/**
 * The "Print a check" fields -> check data and print options. Pure (no DOM), so tested.
 * Every field is optional; a blank prints as a blank line to fill in by hand.
 */
import { dollarsToCents, isValidDate, type Cents } from '../engine/index.ts';
import { MAX_NUDGE_MM, type Flip, type Nudge } from '../pdf/flip.ts';
import type { CheckData } from '../pdf/index.ts';
import type { FieldError } from './form.ts';
import { addressLines, checkDate } from './stub-data.ts';

export interface CheckValues {
  payerName: string;
  payerAddress: string;
  payee: string;
  amount: string;
  date: string;
  memo: string;
  checkNo: string;
  void: boolean;
  flip: string;
  nudgeX: string;
  nudgeY: string;
}

const MAX_CHECK = 1_000_000_00n; // $1,000,000.00: a typo guard

export function parseAmount(raw: string): { cents: Cents | null; error?: string } {
  const s = raw.trim().replace(/^\$/, '').replace(/,/g, '');
  if (s === '') return { cents: null };
  let c: Cents;
  try {
    c = dollarsToCents(s);
  } catch {
    return { cents: null, error: 'The amount must be a dollar amount like 1049.17 (at most 2 decimals).' };
  }
  if (c < 0n) return { cents: null, error: 'The amount cannot be negative.' };
  if (c > MAX_CHECK) return { cents: null, error: 'The amount looks too large. Check it.' };
  return { cents: c };
}

function parseNudge(raw: string, field: string, errors: FieldError[]): number {
  const s = raw.trim();
  if (s === '') return 0;
  if (!/^-?\d+(\.\d)?$/.test(s)) {
    errors.push({ field, message: 'Use a number of millimetres like 1.5 or -2 (one decimal at most).' });
    return 0;
  }
  const n = Number(s);
  if (Math.abs(n) > MAX_NUDGE_MM) {
    errors.push({ field, message: `At most ${MAX_NUDGE_MM} mm either way.` });
    return 0;
  }
  return n;
}

export interface ParsedCheck {
  check: CheckData;
  flip: Flip;
  nudge: Nudge;
}

export function parseCheck(v: CheckValues): { ok: true; value: ParsedCheck } | { ok: false; errors: FieldError[] } {
  const errors: FieldError[] = [];
  const amount = parseAmount(v.amount);
  if (amount.error) errors.push({ field: 'chk-amount', message: amount.error });
  const date = v.date.trim();
  if (date !== '' && !isValidDate(date)) errors.push({ field: 'chk-date', message: 'The date is not a real date. Use the date picker or leave it blank.' });
  const nudge = { x: parseNudge(v.nudgeX, 'nudge-x', errors), y: parseNudge(v.nudgeY, 'nudge-y', errors) };
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      check: {
        payerName: v.payerName.trim(),
        payerAddress: addressLines(v.payerAddress),
        checkNo: v.checkNo.trim(),
        date: checkDate(date),
        payee: v.payee.trim(),
        amount: amount.cents,
        memo: v.memo.trim(),
        void: v.void,
      },
      flip: v.flip === 'short' ? 'short' : 'long',
      nudge,
    },
  };
}
