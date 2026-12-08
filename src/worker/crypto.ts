/**
 * Server-side crypto: HKDF, HMAC-SHA256 and SHA-256 only (fast; all slow work happens in the browser).
 * Works in Cloudflare Workers and in Node (tests): both provide globalThis.crypto.subtle.
 */
import { SALT_BYTES } from '../shared/account.ts';

const enc = new TextEncoder();

/** Copies into a fresh ArrayBuffer-backed array (WebCrypto and D1 want plain ArrayBuffers). */
export const ab = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer;

export function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', ab(bytes)));
}

export async function hkdf(ikm: Uint8Array, info: string, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ab(ikm), 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new ArrayBuffer(0), info: ab(enc.encode(info)) },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

export async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', ab(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, ab(data)));
}

/** Constant-time comparison for equal-length secrets (length itself is not secret here). */
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** Keys derived from the one server secret (FREECHECQUE_CLOUDFLARE_SERVER_HMAC_SECRET). */
export interface ServerKeys {
  /** HMAC key for login proofs and recovery proofs. */
  proofKey: Uint8Array;
  /** HMAC key for fake salts handed out for unknown emails. */
  fakeSaltKey: Uint8Array;
}

export async function serverKeys(secret: string | undefined): Promise<ServerKeys> {
  if (!secret || secret.length < 32) throw new Error('server secret missing or too short');
  const ikm = enc.encode(secret);
  return {
    proofKey: await hkdf(ikm, 'freechecque v1 server proof hmac', 32),
    fakeSaltKey: await hkdf(ikm, 'freechecque v1 server fake salt', 32),
  };
}

/** Stable, secret-dependent salt for an email that has no account. */
export async function fakeSalt(keys: ServerKeys, email: string): Promise<Uint8Array> {
  return (await hmac(keys.fakeSaltKey, enc.encode(email))).slice(0, SALT_BYTES);
}

/** D1 returns BLOBs as arrays of numbers; node:sqlite as Uint8Array. Normalise both. */
export function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  throw new Error('not a blob');
}
