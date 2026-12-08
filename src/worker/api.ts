/**
 * /api/* handlers (docs/PLAN-ITEM-6.md section 5). The server never receives a password, a key or
 * plain saved data: only salts, login proofs (stored as HMACs), wrapped keys and encrypted records.
 *
 * Rules every route follows:
 * - Every request carries `X-FreeChecque: 1`; every POST also carries the exact site Origin and a JSON body.
 * - Every query on saved data is filtered by the signed-in user's ID.
 * - Sign-up, login, recovery and reset replies look the same whether or not the email has an account.
 */
import {
  DELETE_TTL_MS, GCM_TAG_BYTES, IV_BYTES, KDF, KDF_ITERATIONS, LOCK_AFTER_FAILURES, LOCK_MS, MAX_RECORD_BYTES,
  MAX_RECORDS, PROOF_BYTES, RECORD_KINDS, RECOVERY_TTL_MS, SALT_BYTES, SESSION_IDLE_MS, SESSION_MAX_MS, TOKEN_BYTES,
  UUID_RE, VERIFY_TTL_MS, WRAPPED_KEY_BYTES, API_HEADER, fromBase64Url, normalizeEmail, toBase64Url,
} from '../shared/account.ts';
import { ab, equalBytes, fakeSalt, hmac, randomBytes, serverKeys, sha256, toBytes, type ServerKeys } from './crypto.ts';
import { sendEmail } from './email.ts';
import type { D1PreparedStatement, Env } from './types.ts';

export interface Deps {
  now(): number;
  fetch(input: string, init: RequestInit): Promise<Response>;
}

export const SESSION_COOKIE = '__Host-fc_session';
const MAX_BODY = 96 * 1024;
const TURNSTILE_VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Headers for every /api response (public/_headers does not apply to responses made by Worker code). */
export const API_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
};

type Body = Record<string, unknown>;
type Json = Record<string, unknown>;

function reply(status: number, body: Json, cookie?: string): Response {
  const headers = new Headers(API_HEADERS);
  if (cookie) headers.append('Set-Cookie', cookie);
  return new Response(JSON.stringify(body), { status, headers });
}
const fail = (status: number, error: string, cookie?: string): Response => reply(status, { ok: false, error }, cookie);

/** Thrown for malformed input; turned into a 400. Messages are fixed strings, never user data. */
class BadRequest extends Error {}

function bytes(body: Body, name: string, length?: number, max?: number): Uint8Array {
  const v = body[name];
  const out = typeof v === 'string' ? fromBase64Url(v) : null;
  if (!out) throw new BadRequest(`${name} missing`);
  if (length !== undefined && out.length !== length) throw new BadRequest(`${name} wrong size`);
  if (max !== undefined && out.length > max) throw new BadRequest(`${name} too large`);
  return out;
}
function email(body: Body): string {
  const e = normalizeEmail(body.email);
  if (!e) throw new BadRequest('email invalid');
  return e;
}
function uuid(body: Body, name: string): string {
  const v = body[name];
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw new BadRequest(`${name} invalid`);
  return v;
}

const sessionCookie = (token: Uint8Array): string =>
  `${SESSION_COOKIE}=${toBase64Url(token)}; Path=/; Secure; HttpOnly; SameSite=Strict`;
const clearCookie = `${SESSION_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`;

function readCookie(request: Request): Uint8Array | null {
  const header = request.headers.get('Cookie') ?? '';
  for (const part of header.split(';')) {
    const [k, v] = part.trim().split('=', 2);
    if (k === SESSION_COOKIE && v) {
      const b = fromBase64Url(v);
      return b && b.length === TOKEN_BYTES ? b : null;
    }
  }
  return null;
}

interface Ctx {
  request: Request;
  env: Env;
  deps: Deps;
  now: number;
  ip: string;
  keys: ServerKeys;
}

interface UserRow {
  id: string;
  email: string;
  email_verified_at: number | null;
  auth_hash: unknown;
  dk_pw: unknown;
  recovery_hash: unknown;
  dk_rec: unknown;
  failed_logins: number;
  locked_until: number | null;
  created_at: number;
}

async function turnstileOk(c: Ctx, body: Body): Promise<boolean> {
  const token = body.turnstile;
  const secret = c.env.FREECHECQUE_CLOUDFLARE_TURNSTILE_SECRET_KEY;
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return false;
  if (!secret) {
    console.error('turnstile secret missing');
    return false;
  }
  try {
    const form = new URLSearchParams({ secret, response: token });
    if (c.ip) form.set('remoteip', c.ip);
    const res = await c.deps.fetch(TURNSTILE_VERIFY, { method: 'POST', body: form });
    const data = (await res.json()) as { success?: unknown; hostname?: unknown };
    return data.success === true && data.hostname === c.env.TURNSTILE_HOSTNAME;
  } catch {
    return false;
  }
}

async function newToken(): Promise<{ token: Uint8Array; hash: Uint8Array }> {
  const token = randomBytes(TOKEN_BYTES);
  return { token, hash: await sha256(token) };
}

/** Looks up a single-use email token of one purpose; expired tokens are deleted and refused. */
async function takeToken(c: Ctx, body: Body, purpose: string): Promise<{ userId: string; hash: Uint8Array } | null> {
  const hash = await sha256(bytes(body, 'token', TOKEN_BYTES));
  const row = await c.env.DB.prepare('SELECT user_id, expires_at FROM email_tokens WHERE token_hash = ? AND purpose = ?')
    .bind(ab(hash), purpose)
    .first<{ user_id: string; expires_at: number }>();
  if (!row) return null;
  if (row.expires_at <= c.now) {
    await c.env.DB.prepare('DELETE FROM email_tokens WHERE token_hash = ?').bind(ab(hash)).run();
    return null;
  }
  return { userId: row.user_id, hash };
}

async function signedIn(c: Ctx): Promise<{ userId: string; tokenHash: Uint8Array } | null> {
  const token = readCookie(c.request);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await c.env.DB.prepare('SELECT user_id, created_at, last_seen_at FROM sessions WHERE token_hash = ?')
    .bind(ab(tokenHash))
    .first<{ user_id: string; created_at: number; last_seen_at: number }>();
  if (!row) return null;
  if (c.now - row.last_seen_at > SESSION_IDLE_MS || c.now - row.created_at > SESSION_MAX_MS) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(ab(tokenHash)).run();
    return null;
  }
  await c.env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').bind(c.now, ab(tokenHash)).run();
  return { userId: row.user_id, tokenHash };
}

const userById = (c: Ctx, id: string): Promise<UserRow | null> =>
  c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>();
const userByEmail = (c: Ctx, e: string): Promise<UserRow | null> =>
  c.env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(e).first<UserRow>();

/**
 * Checks a login proof against a user, applying the lock: 5 failures lock the account for 15 minutes,
 * and a locked account refuses even the right proof. Returns true only for the right proof, unlocked.
 */
async function checkProof(c: Ctx, user: UserRow, proof: Uint8Array): Promise<boolean> {
  const given = await hmac(c.keys.proofKey, proof);
  if (user.locked_until !== null && user.locked_until > c.now) return false;
  if (equalBytes(given, toBytes(user.auth_hash))) {
    if (user.failed_logins !== 0 || user.locked_until !== null) {
      await c.env.DB.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?').bind(user.id).run();
    }
    return true;
  }
  const row = await c.env.DB.prepare('UPDATE users SET failed_logins = failed_logins + 1 WHERE id = ? RETURNING failed_logins')
    .bind(user.id)
    .first<{ failed_logins: number }>();
  if (row && row.failed_logins >= LOCK_AFTER_FAILURES) {
    await c.env.DB.prepare('UPDATE users SET failed_logins = 0, locked_until = ? WHERE id = ?').bind(c.now + LOCK_MS, user.id).run();
  }
  return false;
}

function deleteUserStatements(c: Ctx, userId: string): D1PreparedStatement[] {
  // ON DELETE CASCADE covers the child tables; deleting them explicitly as well does not depend on it.
  return ['records', 'sessions', 'email_tokens'].map((t) =>
    c.env.DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(userId),
  ).concat(c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId));
}

/** Removes expired sessions and tokens, and accounts whose verification link expired unused. */
async function cleanup(c: Ctx): Promise<void> {
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE last_seen_at < ? OR created_at < ?').bind(c.now - SESSION_IDLE_MS, c.now - SESSION_MAX_MS),
    c.env.DB.prepare('DELETE FROM email_tokens WHERE expires_at <= ?').bind(c.now),
    c.env.DB.prepare('DELETE FROM users WHERE email_verified_at IS NULL AND created_at < ?').bind(c.now - VERIFY_TTL_MS),
  ]);
}

async function startSession(c: Ctx, userId: string): Promise<{ statement: D1PreparedStatement; cookie: string }> {
  const { token, hash } = await newToken();
  return {
    statement: c.env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at) VALUES (?, ?, ?, ?)')
      .bind(ab(hash), userId, c.now, c.now),
    cookie: sessionCookie(token),
  };
}

// ---------------------------------------------------------------------------------------------- routes

const GENERIC_LOGIN = 'login-failed';
const GENERIC_RECOVERY = 'recovery-failed';
const GENERIC_LINK = 'link-invalid';

async function prelogin(c: Ctx, body: Body): Promise<Response> {
  const e = email(body);
  const user = await c.env.DB.prepare('SELECT salt FROM users WHERE email = ? AND email_verified_at IS NOT NULL')
    .bind(e)
    .first<{ salt: unknown }>();
  const salt = user ? toBytes(user.salt) : await fakeSalt(c.keys, e);
  return reply(200, { ok: true, kdf: KDF, iterations: KDF_ITERATIONS, salt: toBase64Url(salt) });
}

async function signup(c: Ctx, body: Body): Promise<Response> {
  const e = email(body);
  const id = uuid(body, 'userId');
  const salt = bytes(body, 'salt', SALT_BYTES);
  const authProof = bytes(body, 'authProof', PROOF_BYTES);
  const recoveryProof = bytes(body, 'recoveryProof', PROOF_BYTES);
  const dkPw = bytes(body, 'dkPw', WRAPPED_KEY_BYTES);
  const dkRec = bytes(body, 'dkRec', WRAPPED_KEY_BYTES);
  if (!(await turnstileOk(c, body))) return fail(403, 'bot-check');

  const done = reply(200, { ok: true });
  const existing = await userByEmail(c, e);
  if (existing) {
    // A verified account, or one whose verification link still works, is left alone; its owner is told.
    if (existing.email_verified_at !== null || existing.created_at + VERIFY_TTL_MS > c.now) {
      await sendEmail(c.env, e, 'signup-attempt');
      return done;
    }
    await c.env.DB.batch(deleteUserStatements(c, existing.id));
  }
  const { token, hash } = await newToken();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        'INSERT INTO users (id, email, kdf, kdf_iterations, salt, auth_hash, dk_pw, recovery_hash, dk_rec, created_at, updated_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(
        id, e, KDF, KDF_ITERATIONS, ab(salt), ab(await hmac(c.keys.proofKey, authProof)), ab(dkPw),
        ab(await hmac(c.keys.proofKey, recoveryProof)), ab(dkRec), c.now, c.now,
      ),
      c.env.DB.prepare('INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, ?, ?)')
        .bind(ab(hash), id, 'verify', c.now + VERIFY_TTL_MS),
    ]);
  } catch {
    return done; // e.g. a race on the same email: the reply stays the same
  }
  await sendEmail(c.env, e, 'verify', toBase64Url(token));
  return done;
}

async function verify(c: Ctx, body: Body): Promise<Response> {
  const t = await takeToken(c, body, 'verify');
  if (!t) return fail(400, GENERIC_LINK);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET email_verified_at = ?, updated_at = ? WHERE id = ?').bind(c.now, c.now, t.userId),
    c.env.DB.prepare('DELETE FROM email_tokens WHERE token_hash = ?').bind(ab(t.hash)),
  ]);
  return reply(200, { ok: true });
}

async function login(c: Ctx, body: Body): Promise<Response> {
  const e = email(body);
  const proof = bytes(body, 'authProof', PROOF_BYTES);
  if (!(await turnstileOk(c, body))) return fail(403, 'bot-check');
  const user = await userByEmail(c, e);
  if (!user || user.email_verified_at === null) {
    await hmac(c.keys.proofKey, proof); // same work as a real check
    return fail(401, GENERIC_LOGIN);
  }
  if (!(await checkProof(c, user, proof))) return fail(401, GENERIC_LOGIN);
  await cleanup(c);
  const s = await startSession(c, user.id);
  await c.env.DB.batch([s.statement]);
  return reply(200, { ok: true, userId: user.id, dkPw: toBase64Url(toBytes(user.dk_pw)) }, s.cookie);
}

async function logout(c: Ctx): Promise<Response> {
  const token = readCookie(c.request);
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(ab(await sha256(token))).run();
  return reply(200, { ok: true }, clearCookie);
}

interface RecordRow {
  id: string;
  kind: string;
  version: number;
  blob: unknown;
  updated_at: number;
}
const recordJson = (r: RecordRow): Json => ({
  id: r.id, kind: r.kind, version: r.version, blob: toBase64Url(toBytes(r.blob)), updatedAt: r.updated_at,
});

async function listRecords(c: Ctx, userId: string): Promise<Json[]> {
  const { results } = await c.env.DB.prepare('SELECT id, kind, version, blob, updated_at FROM records WHERE user_id = ? ORDER BY id')
    .bind(userId)
    .all<RecordRow>();
  return results.map(recordJson);
}

async function putRecord(c: Ctx, userId: string, body: Body): Promise<Response> {
  const id = uuid(body, 'id');
  const kind = body.kind;
  if (typeof kind !== 'string' || !(RECORD_KINDS as readonly string[]).includes(kind)) throw new BadRequest('kind invalid');
  const version = body.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > 2 ** 31) {
    throw new BadRequest('version invalid');
  }
  const blob = bytes(body, 'blob', undefined, MAX_RECORD_BYTES);
  if (blob.length < IV_BYTES + GCM_TAG_BYTES) throw new BadRequest('blob too small');

  if (version === 1) {
    const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM records WHERE user_id = ?').bind(userId).first<{ n: number }>();
    if ((n?.n ?? 0) >= MAX_RECORDS) return fail(409, 'record-limit');
    const r = await c.env.DB.prepare(
      'INSERT INTO records (id, user_id, kind, version, blob, updated_at) ' +
        'SELECT ?, ?, ?, 1, ?, ? WHERE (SELECT COUNT(*) FROM records WHERE user_id = ?) < ? ON CONFLICT (id) DO NOTHING',
    ).bind(id, userId, kind, ab(blob), c.now, userId, MAX_RECORDS).run();
    if (r.meta.changes !== 1) return fail(409, 'conflict');
  } else {
    // Only this user's row, of the same kind, at the version just before this one.
    const r = await c.env.DB.prepare(
      'UPDATE records SET version = ?, blob = ?, updated_at = ? WHERE id = ? AND user_id = ? AND kind = ? AND version = ?',
    ).bind(version, ab(blob), c.now, id, userId, kind, version - 1).run();
    if (r.meta.changes !== 1) return fail(409, 'conflict');
  }
  return reply(200, { ok: true, id, version, updatedAt: c.now });
}

async function deleteRecord(c: Ctx, userId: string, body: Body): Promise<Response> {
  const id = uuid(body, 'id');
  const r = await c.env.DB.prepare('DELETE FROM records WHERE id = ? AND user_id = ?').bind(id, userId).run();
  return reply(200, { ok: true, deleted: r.meta.changes === 1 });
}

async function changePassword(c: Ctx, session: { userId: string; tokenHash: Uint8Array }, body: Body): Promise<Response> {
  const current = bytes(body, 'currentProof', PROOF_BYTES);
  const salt = bytes(body, 'salt', SALT_BYTES);
  const authProof = bytes(body, 'authProof', PROOF_BYTES);
  const dkPw = bytes(body, 'dkPw', WRAPPED_KEY_BYTES);
  const user = await userById(c, session.userId);
  if (!user || !(await checkProof(c, user, current))) return fail(401, 'password-wrong');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET kdf = ?, kdf_iterations = ?, salt = ?, auth_hash = ?, dk_pw = ?, updated_at = ? WHERE id = ?')
      .bind(KDF, KDF_ITERATIONS, ab(salt), ab(await hmac(c.keys.proofKey, authProof)), ab(dkPw), c.now, user.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, ab(session.tokenHash)),
  ]);
  await sendEmail(c.env, user.email, 'password-changed');
  return reply(200, { ok: true });
}

async function recoveryStart(c: Ctx, body: Body): Promise<Response> {
  const e = email(body);
  const proof = bytes(body, 'recoveryProof', PROOF_BYTES);
  if (!(await turnstileOk(c, body))) return fail(403, 'bot-check');
  const given = await hmac(c.keys.proofKey, proof);
  const user = await userByEmail(c, e);
  if (!user || user.email_verified_at === null || !equalBytes(given, toBytes(user.recovery_hash))) {
    return fail(400, GENERIC_RECOVERY);
  }
  const { token, hash } = await newToken();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM email_tokens WHERE user_id = ? AND purpose = 'recovery'").bind(user.id),
    c.env.DB.prepare('INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, ?, ?)')
      .bind(ab(hash), user.id, 'recovery', c.now + RECOVERY_TTL_MS),
  ]);
  return reply(200, { ok: true, userId: user.id, dkRec: toBase64Url(toBytes(user.dk_rec)), token: toBase64Url(token) });
}

async function recoveryFinish(c: Ctx, body: Body): Promise<Response> {
  const salt = bytes(body, 'salt', SALT_BYTES);
  const authProof = bytes(body, 'authProof', PROOF_BYTES);
  const dkPw = bytes(body, 'dkPw', WRAPPED_KEY_BYTES);
  const recoveryProof = bytes(body, 'recoveryProof', PROOF_BYTES);
  const dkRec = bytes(body, 'dkRec', WRAPPED_KEY_BYTES);
  const t = await takeToken(c, body, 'recovery');
  if (!t) return fail(400, GENERIC_RECOVERY);
  const user = await userById(c, t.userId);
  if (!user) return fail(400, GENERIC_RECOVERY);
  const s = await startSession(c, user.id);
  await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE users SET kdf = ?, kdf_iterations = ?, salt = ?, auth_hash = ?, dk_pw = ?, recovery_hash = ?, dk_rec = ?, ' +
        'failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?',
    ).bind(
      KDF, KDF_ITERATIONS, ab(salt), ab(await hmac(c.keys.proofKey, authProof)), ab(dkPw),
      ab(await hmac(c.keys.proofKey, recoveryProof)), ab(dkRec), c.now, user.id,
    ),
    c.env.DB.prepare("DELETE FROM email_tokens WHERE user_id = ? AND purpose = 'recovery'").bind(user.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
    s.statement,
  ]);
  await sendEmail(c.env, user.email, 'recovery-used');
  return reply(200, { ok: true }, s.cookie);
}

async function exportAll(c: Ctx, userId: string): Promise<Response> {
  const user = await userById(c, userId);
  if (!user) return fail(401, 'signed-out', clearCookie);
  return reply(200, { ok: true, email: user.email, createdAt: user.created_at, records: await listRecords(c, userId) });
}

async function deleteAccount(c: Ctx, userId: string, body: Body): Promise<Response> {
  const current = bytes(body, 'currentProof', PROOF_BYTES);
  const user = await userById(c, userId);
  if (!user || !(await checkProof(c, user, current))) return fail(401, 'password-wrong');
  await c.env.DB.batch(deleteUserStatements(c, user.id));
  await sendEmail(c.env, user.email, 'account-deleted');
  return reply(200, { ok: true }, clearCookie);
}

async function resetRequest(c: Ctx, body: Body): Promise<Response> {
  const e = email(body);
  if (!(await turnstileOk(c, body))) return fail(403, 'bot-check');
  const user = await userByEmail(c, e);
  if (user && user.email_verified_at !== null) {
    const { token, hash } = await newToken();
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM email_tokens WHERE user_id = ? AND purpose = 'delete'").bind(user.id),
      c.env.DB.prepare('INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, ?, ?)')
        .bind(ab(hash), user.id, 'delete', c.now + DELETE_TTL_MS),
    ]);
    await sendEmail(c.env, e, 'delete-link', toBase64Url(token));
  }
  return reply(200, { ok: true });
}

async function resetConfirm(c: Ctx, body: Body): Promise<Response> {
  const t = await takeToken(c, body, 'delete');
  if (!t) return fail(400, GENERIC_LINK);
  const user = await userById(c, t.userId);
  if (!user) return fail(400, GENERIC_LINK);
  await c.env.DB.batch(deleteUserStatements(c, user.id));
  await sendEmail(c.env, user.email, 'account-deleted');
  return reply(200, { ok: true }, clearCookie);
}

// ---------------------------------------------------------------------------------------------- entry

const PUBLIC_POST: Record<string, (c: Ctx, body: Body) => Promise<Response>> = {
  '/api/prelogin': prelogin,
  '/api/signup': signup,
  '/api/verify': verify,
  '/api/login': login,
  '/api/recovery/start': recoveryStart,
  '/api/recovery/finish': recoveryFinish,
  '/api/reset/request': resetRequest,
  '/api/reset/confirm': resetConfirm,
};
const SESSION_POST: Record<string, (c: Ctx, s: { userId: string; tokenHash: Uint8Array }, body: Body) => Promise<Response>> = {
  '/api/records/put': (c, s, b) => putRecord(c, s.userId, b),
  '/api/records/delete': (c, s, b) => deleteRecord(c, s.userId, b),
  '/api/password': changePassword,
  '/api/export': (c, s) => exportAll(c, s.userId),
  '/api/account/delete': (c, s, b) => deleteAccount(c, s.userId, b),
};

async function readBody(request: Request): Promise<Body> {
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BODY) throw new BadRequest('body too large');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new BadRequest('body too large');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BadRequest('body not JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new BadRequest('body not an object');
  return parsed as Body;
}

export async function handleApi(request: Request, env: Env, deps: Deps): Promise<Response> {
  const path = new URL(request.url).pathname;
  const isGet = request.method === 'GET';
  const isPost = request.method === 'POST';
  const known = path === '/api/config' || path === '/api/records' || path === '/api/logout' || path in PUBLIC_POST || path in SESSION_POST;
  if (!known) return fail(404, 'not-found');
  const getRoute = path === '/api/config' || path === '/api/records';
  if (getRoute ? !isGet : !isPost) return fail(405, 'method');

  // CSRF: custom header on everything (a cross-site form or image cannot add it), exact Origin and JSON on POST.
  if (request.headers.get(API_HEADER) !== '1') return fail(403, 'forbidden');
  const origin = request.headers.get('Origin');
  if (isPost && origin !== env.APP_ORIGIN) return fail(403, 'forbidden');
  if (isGet && origin !== null && origin !== env.APP_ORIGIN) return fail(403, 'forbidden');
  if (isPost && !(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
    return fail(415, 'json-only');
  }

  if (path === '/api/config') return reply(200, { ok: true, turnstileSiteKey: env.TURNSTILE_SITE_KEY });

  try {
    const keys = await serverKeys(env.FREECHECQUE_CLOUDFLARE_SERVER_HMAC_SECRET);
    const ip = request.headers.get('CF-Connecting-IP') ?? '';
    const c: Ctx = { request, env, deps, now: deps.now(), ip, keys };

    if (path === '/api/logout') return await logout(c);

    const publicRoute = PUBLIC_POST[path];
    if (publicRoute) {
      if (!(await env.AUTH_LIMIT.limit({ key: `ip:${ip}` })).success) return fail(429, 'slow-down');
      return await publicRoute(c, await readBody(request));
    }

    const session = await signedIn(c);
    if (!session) return fail(401, 'signed-out', clearCookie);
    if (!(await env.API_LIMIT.limit({ key: `user:${session.userId}` })).success) return fail(429, 'slow-down');
    if (path === '/api/records') return reply(200, { ok: true, records: await listRecords(c, session.userId) });
    const sessionRoute = SESSION_POST[path];
    if (!sessionRoute) return fail(404, 'not-found');
    return await sessionRoute(c, session, await readBody(request));
  } catch (err) {
    if (err instanceof BadRequest) return fail(400, 'bad-request');
    console.error(`api error on ${path}: ${err instanceof Error ? err.name : 'unknown'}`);
    return fail(500, 'server');
  }
}
