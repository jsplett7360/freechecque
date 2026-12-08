/**
 * Browser-side encryption for optional accounts (docs/PLAN-ITEM-6.md section 3). All slow and secret work
 * happens here: the server only ever sees salts, login proofs, wrapped keys and encrypted records.
 *
 * Password -> PBKDF2-SHA256 (600,000 rounds) -> master key -> HKDF -> { wrap key, login proof }.
 * Recovery key (160 random bits) -> HKDF -> { recovery wrap key, recovery proof }.
 * Data key: random AES-256-GCM key, kept non-extractable in memory; stored only wrapped (IV + key + tag).
 */
import {
  INFO_AUTH, INFO_RECOVERY_AUTH, INFO_RECOVERY_WRAP, INFO_WRAP, IV_BYTES, KDF, KDF_ITERATIONS, MIN_PASSWORD_LENGTH,
  RECOVERY_KEY_BYTES, SALT_BYTES, WRAPPED_KEY_BYTES, keyWrapAad, recordAad,
} from '../shared/account.ts';

const enc = new TextEncoder();
const dec = new TextDecoder();

/** Copies into a fresh ArrayBuffer (WebCrypto wants plain ArrayBuffers). */
const ab = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer;

export function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}

export interface PasswordKeys {
  /** AES-GCM key that wraps the data key. Never leaves the browser. */
  wrapKey: CryptoKey;
  /** 32 bytes sent at login; the server stores only an HMAC of it. */
  authProof: Uint8Array;
}

async function hkdfBits(ikm: CryptoKey, info: string): Promise<ArrayBuffer> {
  return crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new ArrayBuffer(0), info: ab(enc.encode(info)) }, ikm, 256);
}

async function splitKey(ikmBytes: Uint8Array, infoWrap: string, infoAuth: string): Promise<PasswordKeys> {
  const ikm = await crypto.subtle.importKey('raw', ab(ikmBytes), 'HKDF', false, ['deriveBits']);
  const wrapKey = await crypto.subtle.importKey('raw', await hkdfBits(ikm, infoWrap), 'AES-GCM', false, ['wrapKey', 'unwrapKey']);
  const authProof = new Uint8Array(await hkdfBits(ikm, infoAuth));
  return { wrapKey, authProof };
}

/** The password as used everywhere: NFKC-normalized, nothing else changed. */
export const normalizePassword = (password: string): string => password.normalize('NFKC');

/** Slow step (about 0.3-1 s). `iterations` comes from the server's prelogin reply and is checked. */
export async function passwordKeys(password: string, salt: Uint8Array, kdf = KDF, iterations = KDF_ITERATIONS): Promise<PasswordKeys> {
  if (kdf !== KDF || iterations !== KDF_ITERATIONS || salt.length !== SALT_BYTES) throw new Error('unsupported key settings');
  const base = await crypto.subtle.importKey('raw', ab(enc.encode(normalizePassword(password))), 'PBKDF2', false, ['deriveBits']);
  const master = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: ab(salt), iterations }, base, 256),
  );
  try {
    return await splitKey(master, INFO_WRAP, INFO_AUTH);
  } finally {
    master.fill(0);
  }
}

export function recoveryKeys(recoveryKey: Uint8Array): Promise<PasswordKeys> {
  if (recoveryKey.length !== RECOVERY_KEY_BYTES) throw new Error('recovery key wrong size');
  return splitKey(recoveryKey, INFO_RECOVERY_WRAP, INFO_RECOVERY_AUTH);
}

// ------------------------------------------------------------------------------------------ data key

/** A fresh data key. Extractable only so it can be wrapped twice at sign-up; then dropped. */
export function newDataKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

export async function wrapDataKey(dataKey: CryptoKey, wrapKey: CryptoKey, userId: string, purpose: 'password' | 'recovery'): Promise<Uint8Array> {
  const iv = randomBytes(IV_BYTES);
  const wrapped = new Uint8Array(
    await crypto.subtle.wrapKey('raw', dataKey, wrapKey, { name: 'AES-GCM', iv: ab(iv), additionalData: ab(enc.encode(keyWrapAad(userId, purpose))) }),
  );
  const out = new Uint8Array(IV_BYTES + wrapped.length);
  out.set(iv);
  out.set(wrapped, IV_BYTES);
  return out;
}

/**
 * Unwraps the data key. Throws if the key or user ID is wrong (GCM checks the tag and extra data).
 * `extractable` is true only for a moment during a password change or recovery, to re-wrap it.
 */
export async function unwrapDataKey(
  wrapped: Uint8Array, wrapKey: CryptoKey, userId: string, purpose: 'password' | 'recovery', extractable = false,
): Promise<CryptoKey> {
  if (wrapped.length !== WRAPPED_KEY_BYTES) throw new Error('wrapped key wrong size');
  return crypto.subtle.unwrapKey(
    'raw', ab(wrapped.subarray(IV_BYTES)), wrapKey,
    { name: 'AES-GCM', iv: ab(wrapped.subarray(0, IV_BYTES)), additionalData: ab(enc.encode(keyWrapAad(userId, purpose))) },
    { name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt'],
  );
}

// ------------------------------------------------------------------------------------------ records

export async function encryptRecord(dataKey: CryptoKey, userId: string, recordId: string, kind: string, version: number, value: unknown): Promise<Uint8Array> {
  const iv = randomBytes(IV_BYTES);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: ab(iv), additionalData: ab(enc.encode(recordAad(userId, recordId, kind, version))) },
      dataKey,
      ab(enc.encode(JSON.stringify(value))),
    ),
  );
  const out = new Uint8Array(IV_BYTES + ct.length);
  out.set(iv);
  out.set(ct, IV_BYTES);
  return out;
}

/** Throws if the blob was changed, or moved to another user, record, kind or version. */
export async function decryptRecord(dataKey: CryptoKey, userId: string, recordId: string, kind: string, version: number, blob: Uint8Array): Promise<unknown> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ab(blob.subarray(0, IV_BYTES)), additionalData: ab(enc.encode(recordAad(userId, recordId, kind, version))) },
    dataKey,
    ab(blob.subarray(IV_BYTES)),
  );
  return JSON.parse(dec.decode(plain)) as unknown;
}

// ------------------------------------------------------------------------------------------ recovery key text

/** Crockford base32: no I, L, O or U, so the key is easy to read and type. 32 symbols x 5 bits = 160 bits. */
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 20 bytes -> "XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX". */
export function formatRecoveryKey(key: Uint8Array): string {
  if (key.length !== RECOVERY_KEY_BYTES) throw new Error('recovery key wrong size');
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of key) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  return out.match(/.{4}/g)!.join('-');
}

/** Reads a typed or pasted recovery key; forgives case, spaces, dashes and O/I/L look-alikes. */
export function parseRecoveryKey(text: string): Uint8Array | null {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (clean.length !== 32) return null;
  const out = new Uint8Array(RECOVERY_KEY_BYTES);
  let bits = 0;
  let value = 0;
  let i = 0;
  for (const ch of clean) {
    const v = B32.indexOf(ch);
    if (v < 0) return null;
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out[i++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
      value &= (1 << bits) - 1;
    }
  }
  return out;
}

export const newRecoveryKey = (): Uint8Array => randomBytes(RECOVERY_KEY_BYTES);

// ------------------------------------------------------------------------------------------ password checks

/** Common long passwords (15+ characters), compared after lower-casing and removing spaces. */
const COMMON = new Set([
  'passwordpassword', 'password12345678', 'password123456789', '123456789012345', '1234567890123456',
  '12345678901234567890', '111111111111111', '000000000000000', 'qwertyuiopasdfg', 'qwertyuiopasdfghjkl',
  'qwertyuiopasdfghjklzxcvbnm', 'abcdefghijklmnop', 'abcdefghijklmnopqrstuvwxyz', 'iloveyouiloveyou',
  'letmeinletmein1', 'welcomewelcome1', 'adminadminadmin', 'correcthorsebatterystaple', 'thequickbrownfox',
  'thequickbrownfoxjumpsoverthelazydog', 'freechecquefreechecque', 'freechecque12345', 'freechecquepassword',
]);

export type Strength = 'too-short' | 'weak' | 'fair' | 'strong';

/**
 * A rough guide for the meter, not a guarantee. Returns 'weak' for common or very repetitive passwords,
 * which the page refuses; otherwise grades by length and variety.
 */
export function passwordStrength(password: string, email = ''): Strength {
  const p = normalizePassword(password);
  const chars = [...p];
  if (chars.length < MIN_PASSWORD_LENGTH) return 'too-short';
  const squashed = p.toLowerCase().replace(/\s+/g, '');
  const local = email.toLowerCase().split('@')[0] ?? '';
  if (COMMON.has(squashed)) return 'weak';
  if (local.length >= 4 && squashed.includes(local) && squashed.length - local.length < 10) return 'weak';
  const distinct = new Set(chars).size;
  if (distinct < 6) return 'weak';
  // A short repeated chunk ("abcabcabc...") is weak whatever its length.
  for (let n = 1; n <= 6; n++) {
    const chunk = squashed.slice(0, n);
    if (chunk.repeat(Math.ceil(squashed.length / n)).startsWith(squashed)) return 'weak';
  }
  let classes = 0;
  if (/[a-z]/.test(p)) classes++;
  if (/[A-Z]/.test(p)) classes++;
  if (/[0-9]/.test(p)) classes++;
  if (/[^A-Za-z0-9]/.test(p)) classes++;
  if (chars.length >= 20 || (chars.length >= 16 && classes >= 3 && distinct >= 10)) return 'strong';
  return 'fair';
}

/** Null when the password may be used; otherwise a short reason to show. */
export function passwordProblem(password: string, email = ''): string | null {
  const s = passwordStrength(password, email);
  if (s === 'too-short') return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (s === 'weak') return 'This password is too common or too easy to guess. Try a few unrelated words.';
  return null;
}

