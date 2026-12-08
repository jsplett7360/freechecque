/**
 * Constants and helpers shared by the account page (browser) and the Worker (/api/*).
 * Design: docs/PLAN-ITEM-6.md sections 3 and 5. Nothing here touches the network or storage.
 */

export const KDF = 'pbkdf2-sha256';
/** OWASP Password Storage Cheat Sheet (read 2026-12-07): PBKDF2-HMAC-SHA256, 600,000 iterations. */
export const KDF_ITERATIONS = 600_000;
export const SALT_BYTES = 16;
export const PROOF_BYTES = 32;
export const TOKEN_BYTES = 32;
export const RECOVERY_KEY_BYTES = 20; // 160 bits
export const IV_BYTES = 12;
export const GCM_TAG_BYTES = 16;
/** A wrapped 256-bit data key: IV + 32-byte key + GCM tag. */
export const WRAPPED_KEY_BYTES = IV_BYTES + 32 + GCM_TAG_BYTES;
export const MIN_PASSWORD_LENGTH = 15;

export const INFO_WRAP = 'freechecque v1 wrap';
export const INFO_AUTH = 'freechecque v1 auth';
export const INFO_RECOVERY_WRAP = 'freechecque v1 recovery wrap';
export const INFO_RECOVERY_AUTH = 'freechecque v1 recovery auth';

export const MAX_RECORD_BYTES = 64 * 1024;
export const MAX_RECORDS = 500;
/** Record kinds Item 6 accepts. Item 7 adds 'employee' and 'pay-period'. */
export const RECORD_KINDS = ['business'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export const SESSION_IDLE_MS = 30 * 60_000;
export const SESSION_MAX_MS = 12 * 3_600_000;
export const LOCK_AFTER_FAILURES = 5;
export const LOCK_MS = 15 * 60_000;
export const VERIFY_TTL_MS = 24 * 3_600_000;
export const DELETE_TTL_MS = 3_600_000;
export const RECOVERY_TTL_MS = 10 * 60_000;
/** The page locks itself (forgets the data key) after this long without input. */
export const AUTO_LOCK_MS = 15 * 60_000;

/** Header every /api request must carry (CSRF defence together with Origin and SameSite=Strict). */
export const API_HEADER = 'X-FreeChecque';

/** Additional authenticated data for a wrapped data key. */
export const keyWrapAad = (userId: string, purpose: 'password' | 'recovery'): string =>
  `freechecque v1 | ${userId} | data key | ${purpose}`;
/** Additional authenticated data for a saved record. */
export const recordAad = (userId: string, recordId: string, kind: string, version: number): string =>
  `freechecque v1 | ${userId} | ${recordId} | ${kind} | ${version}`;

const B64URL = /^[A-Za-z0-9_-]*$/;

export function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decodes base64url; returns null for anything malformed. */
export function fromBase64Url(text: string): Uint8Array | null {
  if (!B64URL.test(text) || text.length % 4 === 1) return null;
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  let raw: string;
  try {
    raw = atob(padded);
  } catch {
    return null;
  }
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Lower-cases and trims; returns null unless it looks like one plain email address. */
export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const email = input.trim().toLowerCase();
  if (email.length < 3 || email.length > 254) return null;
  if (!/^[^\s@<>()",;:\\[\]]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email)) return null;
  return email;
}
