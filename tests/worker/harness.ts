/**
 * Drives the real Worker API (handleApi) the way the account page does, with the real browser-side
 * crypto (src/account/crypto.ts). Email, rate limits and the Turnstile check are stubbed; the clock
 * is controlled. All emails, passwords and business details here are invented.
 */
import { handleApi, SESSION_COOKIE } from '../../src/worker/api.ts';
import type { EmailMessage, Env } from '../../src/worker/types.ts';
import { API_HEADER, fromBase64Url, toBase64Url } from '../../src/shared/account.ts';
import {
  newDataKey, newRecoveryKey, passwordKeys, randomBytes, recoveryKeys, unwrapDataKey, wrapDataKey, type PasswordKeys,
} from '../../src/account/crypto.ts';
import { testDb, type TestDb } from './d1.ts';

export const ORIGIN = 'https://freechecque.com';
/** Turnstile stub: this token passes, 'wrong-host' passes for another site, anything else fails. */
export const PASS = 'turnstile-pass';

export interface World {
  env: Env;
  db: TestDb;
  mail: EmailMessage[];
  turnstileCalls: URLSearchParams[];
  limits: { auth: boolean; api: boolean };
  clock: { now: number };
  call(path: string, body?: Record<string, unknown>, opts?: CallOptions): Promise<Res>;
}

export interface CallOptions {
  cookie?: string | null;
  origin?: string | null;
  header?: string | null;
  contentType?: string;
  method?: string;
  rawBody?: string;
  ip?: string;
}

export interface Res {
  status: number;
  json: Record<string, unknown>;
  headers: Headers;
  /** The session cookie value set by this reply: a token, '' when cleared, undefined when untouched. */
  cookie: string | undefined;
  setCookie: string | null;
}

export function world(over: Partial<Env> = {}): World {
  const db = testDb();
  const mail: EmailMessage[] = [];
  const turnstileCalls: URLSearchParams[] = [];
  const limits = { auth: true, api: true };
  const clock = { now: Date.UTC(2026, 11, 8, 15, 0, 0) };
  const env: Env = {
    DB: db,
    ASSETS: { fetch: async () => new Response('static') },
    EMAIL: { send: async (m) => void mail.push(m) },
    AUTH_LIMIT: { limit: async () => ({ success: limits.auth }) },
    API_LIMIT: { limit: async () => ({ success: limits.api }) },
    APP_ORIGIN: ORIGIN,
    MAIL_FROM: 'no-reply@freechecque.com',
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    TURNSTILE_HOSTNAME: 'freechecque.com',
    FREECHECQUE_CLOUDFLARE_SERVER_HMAC_SECRET: 'test-only-server-secret-0123456789abcdef',
    FREECHECQUE_CLOUDFLARE_TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
    ...over,
  };
  const deps = {
    now: () => clock.now,
    fetch: async (input: string, init: RequestInit): Promise<Response> => {
      if (input !== 'https://challenges.cloudflare.com/turnstile/v0/siteverify') throw new Error(`unexpected fetch ${input}`);
      const form = init.body as URLSearchParams;
      turnstileCalls.push(form);
      const token = form.get('response');
      if (token === PASS) return Response.json({ success: true, hostname: 'freechecque.com' });
      if (token === 'wrong-host') return Response.json({ success: true, hostname: 'example.com' });
      return Response.json({ success: false, 'error-codes': ['invalid-input-response'] });
    },
  };

  async function call(path: string, body?: Record<string, unknown>, opts: CallOptions = {}): Promise<Res> {
    const method = opts.method ?? (body || opts.rawBody !== undefined ? 'POST' : 'GET');
    const headers = new Headers();
    if (opts.header !== null) headers.set(API_HEADER, opts.header ?? '1');
    const origin = opts.origin === undefined ? (method === 'POST' ? ORIGIN : null) : opts.origin;
    if (origin !== null) headers.set('Origin', origin);
    if (method === 'POST') headers.set('Content-Type', opts.contentType ?? 'application/json');
    if (opts.cookie) headers.set('Cookie', `${SESSION_COOKIE}=${opts.cookie}`);
    headers.set('CF-Connecting-IP', opts.ip ?? '192.0.2.10');
    const request = new Request(`${ORIGIN}/api/${path}`, {
      method,
      headers,
      body: method === 'POST' ? (opts.rawBody ?? JSON.stringify(body ?? {})) : undefined,
    });
    const res = await handleApi(request, env, deps);
    const setCookie = res.headers.get('Set-Cookie');
    const m = setCookie ? new RegExp(`^${SESSION_COOKIE}=([^;]*)`).exec(setCookie) : null;
    return { status: res.status, json: (await res.json()) as Record<string, unknown>, headers: res.headers, cookie: m?.[1], setCookie };
  }

  return { env, db, mail, turnstileCalls, limits, clock, call };
}

// ------------------------------------------------------------------------------------------ browser side

const b64 = toBase64Url;
export function unb64(value: unknown): Uint8Array {
  const out = typeof value === 'string' ? fromBase64Url(value) : null;
  if (!out) throw new Error('not base64url');
  return out;
}

/** PBKDF2 at 600,000 rounds is slow; the same password and salt always give the same keys. */
const keyCache = new Map<string, Promise<PasswordKeys>>();
export function keysFor(password: string, salt: Uint8Array): Promise<PasswordKeys> {
  const k = `${password}|${b64(salt)}`;
  let p = keyCache.get(k);
  if (!p) keyCache.set(k, (p = passwordKeys(password, salt)));
  return p;
}

export interface Account {
  email: string;
  password: string;
  userId: string;
  salt: Uint8Array;
  recoveryKey: Uint8Array;
  dataKey: CryptoKey;
}

/** What the page sends to /api/signup, plus what the browser keeps. */
export async function signupBody(email: string, password: string): Promise<{ body: Record<string, unknown>; account: Account }> {
  const userId = crypto.randomUUID();
  const salt = randomBytes(16);
  const pw = await keysFor(password, salt);
  const recoveryKey = newRecoveryKey();
  const rec = await recoveryKeys(recoveryKey);
  const dataKey = await newDataKey();
  const body = {
    email, userId, salt: b64(salt), authProof: b64(pw.authProof), recoveryProof: b64(rec.authProof),
    dkPw: b64(await wrapDataKey(dataKey, pw.wrapKey, userId, 'password')),
    dkRec: b64(await wrapDataKey(dataKey, rec.wrapKey, userId, 'recovery')),
    turnstile: PASS,
  };
  return { body, account: { email, password, userId, salt, recoveryKey, dataKey } };
}

/** The link token from the last email of one kind to one address. */
export function tokenFrom(w: World, to: string, kind: 'verify' | 'delete'): string {
  const m = [...w.mail].reverse().find((x) => x.to === to && x.text.includes(`#${kind}=`));
  const t = m && new RegExp(`#${kind}=([A-Za-z0-9_-]+)`).exec(m.text)?.[1];
  if (!t) throw new Error(`no ${kind} email to ${to}`);
  return t;
}

/** Signs up and follows the email link. */
export async function createAccount(w: World, email: string, password = 'invented correct horse battery'): Promise<Account> {
  const { body, account } = await signupBody(email, password);
  const r = await w.call('signup', body);
  if (r.status !== 200) throw new Error(`signup ${r.status}`);
  const v = await w.call('verify', { token: tokenFrom(w, email, 'verify') });
  if (v.status !== 200) throw new Error(`verify ${v.status}`);
  return account;
}

/** Login as the page does it: prelogin for the salt, derive, send the proof. Returns the session cookie. */
export async function login(w: World, email: string, password: string, ip?: string): Promise<{ res: Res; cookie?: string }> {
  const pre = await w.call('prelogin', { email }, { ip });
  const keys = await keysFor(password, unb64(pre.json.salt));
  const res = await w.call('login', { email, authProof: b64(keys.authProof), turnstile: PASS }, { ip });
  return { res, cookie: res.cookie };
}

export async function signIn(w: World, a: Account): Promise<string> {
  const { res, cookie } = await login(w, a.email, a.password);
  if (res.status !== 200 || !cookie) throw new Error(`login ${res.status} ${String(res.json.error)}`);
  const dataKey = await unwrapDataKey(unb64(res.json.dkPw), (await keysFor(a.password, a.salt)).wrapKey, a.userId, 'password', true);
  // The unwrapped key must be the very key made at sign-up.
  const [x, y] = await Promise.all([crypto.subtle.exportKey('raw', dataKey), crypto.subtle.exportKey('raw', a.dataKey)]);
  if (b64(new Uint8Array(x)) !== b64(new Uint8Array(y))) throw new Error('data key changed');
  return cookie;
}

export { b64 };
