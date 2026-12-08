/** Item 6: the account API end to end, against the real schema and the real browser-side crypto. */
import { describe, expect, it } from 'vitest';
import {
  LOCK_MS, MAX_RECORD_BYTES, RECOVERY_TTL_MS, SESSION_IDLE_MS, SESSION_MAX_MS, VERIFY_TTL_MS, DELETE_TTL_MS,
} from '../../src/shared/account.ts';
import { API_HEADERS } from '../../src/worker/api.ts';
import worker from '../../src/worker/index.ts';
import {
  decryptRecord, encryptRecord, newRecoveryKey, passwordKeys, randomBytes, recoveryKeys, unwrapDataKey, wrapDataKey,
} from '../../src/account/crypto.ts';
import {
  ORIGIN, PASS, b64, createAccount, keysFor, login, signIn, signupBody, tokenFrom, unb64, world, type Account, type World,
} from './harness.ts';

const BUSINESS = { name: 'Invented Bakery LLC', address: '12 Example Street, Springfield', state: 'NY' };

async function save(w: World, a: Account, cookie: string, id: string, version: number, value: unknown) {
  const blob = await encryptRecord(a.dataKey, a.userId, id, 'business', version, value);
  return w.call('records/put', { id, kind: 'business', version, blob: b64(blob) }, { cookie });
}

describe('request guards (CSRF and method)', () => {
  it('needs the X-FreeChecque header on every request', async () => {
    const w = world();
    expect((await w.call('config', undefined, { header: null })).status).toBe(403);
    expect((await w.call('prelogin', { email: 'a@example.com' }, { header: null })).json.error).toBe('forbidden');
    expect((await w.call('prelogin', { email: 'a@example.com' }, { header: '0' })).status).toBe(403);
  });

  it('needs the exact site Origin on every POST', async () => {
    const w = world();
    for (const origin of [null, 'https://evil.example', 'http://freechecque.com', 'https://freechecque.com.evil.example']) {
      const r = await w.call('prelogin', { email: 'a@example.com' }, { origin });
      expect(r.status, String(origin)).toBe(403);
    }
    expect((await w.call('prelogin', { email: 'a@example.com' })).status).toBe(200);
  });

  it('refuses a GET from another origin but allows a same-origin or origin-less GET', async () => {
    const w = world();
    expect((await w.call('config', undefined, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await w.call('config', undefined, { origin: ORIGIN })).status).toBe(200);
    const r = await w.call('config');
    expect(r.json).toEqual({ ok: true, turnstileSiteKey: '1x00000000000000000000AA' });
  });

  it('accepts JSON only, so a plain cross-site form cannot post', async () => {
    const w = world();
    for (const contentType of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) {
      const r = await w.call('prelogin', { email: 'a@example.com' }, { contentType });
      expect(r.status).toBe(415);
      expect(r.json.error).toBe('json-only');
    }
  });

  it('rejects wrong methods, unknown paths, bad JSON and oversized bodies', async () => {
    const w = world();
    expect((await w.call('config', {}, { method: 'POST' })).status).toBe(405);
    expect((await w.call('login', undefined, { method: 'GET' })).status).toBe(405);
    expect((await w.call('nope')).status).toBe(404);
    expect((await w.call('prelogin', undefined, { rawBody: '{not json' })).json.error).toBe('bad-request');
    expect((await w.call('prelogin', undefined, { rawBody: '[1,2]' })).status).toBe(400);
    const big = JSON.stringify({ email: 'a@example.com', pad: 'x'.repeat(100 * 1024) });
    expect((await w.call('prelogin', undefined, { rawBody: big })).status).toBe(400);
  });

  it('sends the security headers on every reply, errors included', async () => {
    const w = world();
    for (const r of [await w.call('config'), await w.call('nope'), await w.call('records')]) {
      for (const [k, v] of Object.entries(API_HEADERS)) expect(r.headers.get(k)).toBe(v);
    }
  });

  it('routes only /api/* to the API; everything else is the static site', async () => {
    const w = world();
    const page = await worker.fetch(new Request(`${ORIGIN}/account/`), w.env);
    expect(await page.text()).toBe('static');
    const api = await worker.fetch(new Request(`${ORIGIN}/api/config`, { headers: { 'X-FreeChecque': '1' } }), w.env);
    expect(api.status).toBe(200);
  });
});

describe('sign-up, email confirmation and login', () => {
  it('creates an account only after the emailed link is opened', async () => {
    const w = world();
    const { body, account } = await signupBody('owner@example.com', 'invented correct horse battery');
    const r = await w.call('signup', body);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true });
    expect(r.setCookie).toBeNull();
    expect(w.mail).toHaveLength(1);
    expect(w.mail[0]?.subject).toBe('Confirm your FreeChecque account');

    // Before confirming, login fails exactly like a wrong password.
    expect((await login(w, account.email, account.password)).res.json).toEqual({ ok: false, error: 'login-failed' });

    const token = tokenFrom(w, account.email, 'verify');
    expect((await w.call('verify', { token })).status).toBe(200);
    expect((await w.call('verify', { token })).json.error).toBe('link-invalid'); // single use

    const cookie = await signIn(w, account);
    expect((await w.call('records', undefined, { cookie })).json).toEqual({ ok: true, records: [] });
  });

  it('sets a __Host- session cookie that scripts cannot read and other sites never send', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const { res } = await login(w, a.email, a.password);
    expect(res.setCookie).toMatch(/^__Host-fc_session=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  });

  it('expires an unused confirmation link after 24 hours', async () => {
    const w = world();
    const { body } = await signupBody('late@example.com', 'invented correct horse battery');
    await w.call('signup', body);
    const token = tokenFrom(w, 'late@example.com', 'verify');
    w.clock.now += VERIFY_TTL_MS;
    expect((await w.call('verify', { token })).json.error).toBe('link-invalid');
  });

  it('lets the same email sign up again once an unconfirmed attempt has expired', async () => {
    const w = world();
    const first = await signupBody('retry@example.com', 'invented correct horse battery');
    await w.call('signup', first.body);
    w.clock.now += VERIFY_TTL_MS + 1;
    const second = await signupBody('retry@example.com', 'invented other horse battery');
    await w.call('signup', second.body);
    expect(w.db.count('users')).toBe(1);
    await w.call('verify', { token: tokenFrom(w, 'retry@example.com', 'verify') });
    await signIn(w, second.account);
  });

  it('removes unconfirmed accounts older than 24 hours when anyone logs in', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    await w.call('signup', (await signupBody('never@example.com', 'invented correct horse battery')).body);
    expect(w.db.count('users')).toBe(2);
    w.clock.now += VERIFY_TTL_MS + 1;
    await signIn(w, a);
    expect(w.db.count('users')).toBe(1);
  });

  it('refuses malformed sign-up fields', async () => {
    const w = world();
    const { body } = await signupBody('owner@example.com', 'invented correct horse battery');
    for (const bad of [
      { email: 'not-an-email' }, { userId: 'abc' }, { salt: b64(randomBytes(15)) }, { authProof: b64(randomBytes(31)) },
      { dkPw: b64(randomBytes(59)) }, { dkRec: '***' },
    ]) {
      const r = await w.call('signup', { ...body, ...bad });
      expect(r.status, JSON.stringify(Object.keys(bad))).toBe(400);
    }
    expect(w.db.count('users')).toBe(0);
  });
});

describe('no account enumeration', () => {
  it('answers sign-up the same way whether or not the email has an account, and tells the owner', async () => {
    const w = world();
    await createAccount(w, 'owner@example.com');
    const again = await signupBody('owner@example.com', 'invented attacker password here');
    const fresh = await signupBody('fresh@example.com', 'invented correct horse battery');
    const r1 = await w.call('signup', again.body);
    const r2 = await w.call('signup', fresh.body);
    expect([r1.status, r1.json]).toEqual([r2.status, r2.json]);
    expect(w.mail.at(-2)?.subject).toBe('Someone tried to sign up with your email');
    // The existing account is untouched.
    expect(w.db.count('users')).toBe(2);
  });

  it('gives a stable fake salt for unknown emails, shaped like a real one', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const real = await w.call('prelogin', { email: a.email });
    const fake1 = await w.call('prelogin', { email: 'nobody@example.com' });
    const fake2 = await w.call('prelogin', { email: 'NOBODY@example.com ' });
    expect(unb64(real.json.salt)).toEqual(a.salt);
    expect(Object.keys(fake1.json).sort()).toEqual(Object.keys(real.json).sort());
    expect(unb64(fake1.json.salt)).toHaveLength(16);
    expect(fake1.json.salt).toBe(fake2.json.salt);
    expect(fake1.json.salt).not.toBe((await w.call('prelogin', { email: 'other@example.com' })).json.salt);
  });

  it('fails login the same way for an unknown email and a wrong password', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const wrong = await login(w, a.email, 'invented wrong password here');
    const unknown = await login(w, 'nobody@example.com', a.password);
    expect([wrong.res.status, wrong.res.json]).toEqual([401, { ok: false, error: 'login-failed' }]);
    expect([unknown.res.status, unknown.res.json]).toEqual([wrong.res.status, wrong.res.json]);
  });

  it('answers a delete-link request the same way for any email', async () => {
    const w = world();
    await createAccount(w, 'owner@example.com');
    const mailBefore = w.mail.length;
    const r1 = await w.call('reset/request', { email: 'owner@example.com', turnstile: PASS });
    const r2 = await w.call('reset/request', { email: 'nobody@example.com', turnstile: PASS });
    expect([r1.status, r1.json]).toEqual([r2.status, r2.json]);
    expect(w.mail.length).toBe(mailBefore + 1); // only the real owner gets an email
  });

  it('fails recovery the same way for an unknown email and a wrong key', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const proof = b64((await recoveryKeys(newRecoveryKey())).authProof);
    const r1 = await w.call('recovery/start', { email: a.email, recoveryProof: proof, turnstile: PASS });
    const r2 = await w.call('recovery/start', { email: 'nobody@example.com', recoveryProof: proof, turnstile: PASS });
    expect([r1.status, r1.json]).toEqual([400, { ok: false, error: 'recovery-failed' }]);
    expect([r2.status, r2.json]).toEqual([r1.status, r1.json]);
  });
});

describe('bot check and rate limits', () => {
  it('requires a passing Turnstile token for this site on sign-up, login, recovery and reset', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const authProof = b64((await keysFor(a.password, a.salt)).authProof);
    for (const turnstile of [undefined, '', 'turnstile-fail', 'wrong-host', 'x'.repeat(2049)]) {
      const r = await w.call('login', { email: a.email, authProof, turnstile });
      expect([r.status, r.json.error], String(turnstile).slice(0, 20)).toEqual([403, 'bot-check']);
      expect((await w.call('reset/request', { email: a.email, turnstile })).json.error).toBe('bot-check');
    }
    expect((await w.call('signup', { ...(await signupBody('b@example.com', a.password)).body, turnstile: 'turnstile-fail' })).json.error)
      .toBe('bot-check');
    expect((await w.call('login', { email: a.email, authProof, turnstile: PASS })).status).toBe(200);
  });

  it('sends the secret, token and visitor IP to Cloudflare only', async () => {
    const w = world();
    await w.call('reset/request', { email: 'a@example.com', turnstile: PASS }, { ip: '198.51.100.7' });
    const form = w.turnstileCalls.at(-1);
    expect(form?.get('secret')).toBe('1x0000000000000000000000000000000AA');
    expect(form?.get('response')).toBe(PASS);
    expect(form?.get('remoteip')).toBe('198.51.100.7');
  });

  it('fails closed when the Turnstile secret is not set', async () => {
    const w = world({ FREECHECQUE_CLOUDFLARE_TURNSTILE_SECRET_KEY: undefined });
    expect((await w.call('reset/request', { email: 'a@example.com', turnstile: PASS })).json.error).toBe('bot-check');
  });

  it('answers 429 when a rate limit is hit', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const cookie = await signIn(w, a);
    w.limits.auth = false;
    expect((await w.call('prelogin', { email: a.email })).json).toEqual({ ok: false, error: 'slow-down' });
    w.limits.api = false;
    expect((await w.call('records', undefined, { cookie })).status).toBe(429);
  });

  it('refuses to run without the server secret, without leaking details', async () => {
    const w = world({ FREECHECQUE_CLOUDFLARE_SERVER_HMAC_SECRET: undefined });
    const r = await w.call('prelogin', { email: 'a@example.com' });
    expect([r.status, r.json]).toEqual([500, { ok: false, error: 'server' }]);
  });
});

describe('login lock', () => {
  it('locks for 15 minutes after 5 wrong passwords, even against the right one', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    for (let i = 0; i < 5; i++) expect((await login(w, a.email, `invented wrong password ${i}`)).res.status).toBe(401);
    expect((await login(w, a.email, a.password)).res.json.error).toBe('login-failed');
    w.clock.now += LOCK_MS - 1;
    expect((await login(w, a.email, a.password)).res.status).toBe(401);
    w.clock.now += 1;
    await signIn(w, a);
  });

  it('resets the count after a successful login', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    for (let i = 0; i < 4; i++) await login(w, a.email, `invented wrong password ${i}`);
    await signIn(w, a);
    for (let i = 0; i < 4; i++) await login(w, a.email, `invented wrong password ${i}`);
    await signIn(w, a);
  });
});

describe('sessions', () => {
  it('ends after 30 idle minutes', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const cookie = await signIn(w, a);
    w.clock.now += SESSION_IDLE_MS - 1000;
    expect((await w.call('records', undefined, { cookie })).status).toBe(200);
    w.clock.now += SESSION_IDLE_MS + 1;
    const r = await w.call('records', undefined, { cookie });
    expect([r.status, r.json.error, r.cookie]).toEqual([401, 'signed-out', '']);
    expect(w.db.count('sessions')).toBe(0);
  });

  it('ends after 12 hours even while in use', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const cookie = await signIn(w, a);
    for (let t = 0; t < SESSION_MAX_MS; t += 20 * 60_000) {
      expect((await w.call('records', undefined, { cookie })).status).toBe(200);
      w.clock.now += 20 * 60_000;
    }
    w.clock.now += 1;
    expect((await w.call('records', undefined, { cookie })).status).toBe(401);
  });

  it('ends at logout, and refuses made-up or missing cookies', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const cookie = await signIn(w, a);
    const out = await w.call('logout', {}, { cookie });
    expect([out.status, out.cookie]).toEqual([200, '']);
    expect((await w.call('records', undefined, { cookie })).status).toBe(401);
    expect((await w.call('records', undefined, { cookie: b64(randomBytes(32)) })).status).toBe(401);
    expect((await w.call('records', undefined, { cookie: 'short' })).status).toBe(401);
    expect((await w.call('records')).status).toBe(401);
    for (const path of ['records/put', 'records/delete', 'password', 'export', 'account/delete']) {
      expect((await w.call(path, {})).json.error, path).toBe('signed-out');
    }
  });
});

describe('encrypted records', () => {
  it('saves, lists, updates and deletes a record the server cannot read', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const cookie = await signIn(w, a);
    const id = crypto.randomUUID();
    expect((await save(w, a, cookie, id, 1, BUSINESS)).json).toMatchObject({ ok: true, id, version: 1 });

    const list = await w.call('records', undefined, { cookie });
    const recs = list.json.records as { id: string; kind: string; version: number; blob: string }[];
    expect(recs).toHaveLength(1);
    expect(await decryptRecord(a.dataKey, a.userId, id, 'business', 1, unb64(recs[0]?.blob))).toEqual(BUSINESS);

    const changed = { ...BUSINESS, state: 'CA' };
    expect((await save(w, a, cookie, id, 2, changed)).status).toBe(200);
    expect((await save(w, a, cookie, id, 2, changed)).json.error).toBe('conflict'); // stale version
    expect((await save(w, a, cookie, id, 4, changed)).json.error).toBe('conflict'); // skipped version
    expect((await save(w, a, cookie, id, 1, changed)).json.error).toBe('conflict'); // id taken

    expect((await w.call('records/delete', { id }, { cookie })).json).toEqual({ ok: true, deleted: true });
    expect((await w.call('records', undefined, { cookie })).json.records).toEqual([]);
  });

  it('refuses bad kinds, versions and sizes', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const cookie = await signIn(w, a);
    const id = crypto.randomUUID();
    const blob = b64(await encryptRecord(a.dataKey, a.userId, id, 'business', 1, BUSINESS));
    for (const bad of [
      { kind: 'bank' }, { version: 0 }, { version: 1.5 }, { version: '1' }, { id: 'x' },
      { blob: b64(randomBytes(27)) }, { blob: b64(new Uint8Array(MAX_RECORD_BYTES + 1).fill(7)) },
    ]) {
      expect((await w.call('records/put', { id, kind: 'business', version: 1, blob, ...bad }, { cookie })).status).toBe(400);
    }
  });

  it('detects a blob moved to another record, kind, version or user', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const id = crypto.randomUUID();
    const blob = await encryptRecord(a.dataKey, a.userId, id, 'business', 3, BUSINESS);
    await expect(decryptRecord(a.dataKey, a.userId, id, 'business', 3, blob)).resolves.toEqual(BUSINESS);
    await expect(decryptRecord(a.dataKey, a.userId, crypto.randomUUID(), 'business', 3, blob)).rejects.toThrow();
    await expect(decryptRecord(a.dataKey, a.userId, id, 'other', 3, blob)).rejects.toThrow();
    await expect(decryptRecord(a.dataKey, a.userId, id, 'business', 2, blob)).rejects.toThrow();
    await expect(decryptRecord(a.dataKey, crypto.randomUUID(), id, 'business', 3, blob)).rejects.toThrow();
  });

  it('never lets one account see, change or delete another account\'s records', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const b = await createAccount(w, 'other@example.com', 'invented other horse battery');
    const ca = await signIn(w, a);
    const cb = await signIn(w, b);
    const id = crypto.randomUUID();
    await save(w, a, ca, id, 1, BUSINESS);

    expect((await w.call('records', undefined, { cookie: cb })).json.records).toEqual([]);
    expect((await save(w, b, cb, id, 2, { name: 'Taken over' })).json.error).toBe('conflict');
    expect((await save(w, b, cb, id, 1, { name: 'Taken over' })).json.error).toBe('conflict');
    expect((await w.call('records/delete', { id }, { cookie: cb })).json).toEqual({ ok: true, deleted: false });
    expect(((await w.call('export', {}, { cookie: cb })).json.records as unknown[])).toEqual([]);

    const mine = (await w.call('records', undefined, { cookie: ca })).json.records as { version: number; blob: string }[];
    expect(mine[0]?.version).toBe(1);
    expect(await decryptRecord(a.dataKey, a.userId, id, 'business', 1, unb64(mine[0]?.blob))).toEqual(BUSINESS);
  });

  it('stores only ciphertext, salts and hashes', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const cookie = await signIn(w, a);
    await save(w, a, cookie, crypto.randomUUID(), 1, BUSINESS);
    const keys = await keysFor(a.password, a.salt);
    const rec = await recoveryKeys(a.recoveryKey);
    const dataKey = new Uint8Array(await crypto.subtle.exportKey('raw', a.dataKey));

    const dump = JSON.stringify(w.db.dump());
    const asText = Buffer.from(dump).toString('latin1');
    for (const secret of [a.password, BUSINESS.name, BUSINESS.address, 'Springfield']) expect(asText).not.toContain(secret);
    // No secret byte string appears in any stored BLOB either.
    const blobs = Object.values(w.db.dump()).flat().flatMap((row) => Object.values(row).filter(Array.isArray) as number[][]);
    const hex = (u: ArrayLike<number>) => Buffer.from(Uint8Array.from(u)).toString('hex');
    const stored = blobs.map(hex);
    for (const secret of [keys.authProof, rec.authProof, dataKey, a.recoveryKey]) {
      expect(stored.some((s) => s.includes(hex(secret)))).toBe(false);
    }
    // The session cookie is stored only as a hash.
    expect(stored.some((s) => s.includes(hex(unb64(cookie))))).toBe(false);
    // Users row: the email (needed to sign in) and nothing readable besides it.
    const user = w.db.dump().users?.[0] ?? {};
    expect(Object.keys(user).sort()).toEqual([
      'auth_hash', 'created_at', 'dk_pw', 'dk_rec', 'email', 'email_verified_at', 'failed_logins', 'id', 'kdf',
      'kdf_iterations', 'locked_until', 'recovery_hash', 'salt', 'updated_at',
    ]);
  });
});

describe('password change', () => {
  it('needs the current password, re-wraps the same data key and ends other sessions', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const here = await signIn(w, a);
    const elsewhere = await signIn(w, a);
    const id = crypto.randomUUID();
    await save(w, a, here, id, 1, BUSINESS);

    const newPassword = 'invented brand new passphrase';
    const salt = randomBytes(16);
    const next = await keysFor(newPassword, salt);
    const body = {
      salt: b64(salt), authProof: b64(next.authProof), dkPw: b64(await wrapDataKey(a.dataKey, next.wrapKey, a.userId, 'password')),
    };
    const wrongCurrent = b64((await keysFor('invented wrong password here', a.salt)).authProof);
    expect((await w.call('password', { ...body, currentProof: wrongCurrent }, { cookie: here })).json.error).toBe('password-wrong');

    const current = b64((await keysFor(a.password, a.salt)).authProof);
    expect((await w.call('password', { ...body, currentProof: current }, { cookie: here })).status).toBe(200);
    expect(w.mail.at(-1)?.subject).toBe('Your FreeChecque password was changed');
    expect((await w.call('records', undefined, { cookie: here })).status).toBe(200);
    expect((await w.call('records', undefined, { cookie: elsewhere })).status).toBe(401);

    expect((await login(w, a.email, a.password)).res.status).toBe(401);
    const moved = { ...a, password: newPassword, salt };
    const cookie = await signIn(w, moved);
    const recs = (await w.call('records', undefined, { cookie })).json.records as { blob: string }[];
    expect(await decryptRecord(a.dataKey, a.userId, id, 'business', 1, unb64(recs[0]?.blob))).toEqual(BUSINESS);
  });
});

describe('recovery key', () => {
  async function recoverBody(a: Account, newPassword: string) {
    const salt = randomBytes(16);
    const pw = await keysFor(newPassword, salt);
    const recoveryKey = newRecoveryKey();
    const rec = await recoveryKeys(recoveryKey);
    return {
      salt, recoveryKey,
      body: {
        salt: b64(salt), authProof: b64(pw.authProof), dkPw: b64(await wrapDataKey(a.dataKey, pw.wrapKey, a.userId, 'password')),
        recoveryProof: b64(rec.authProof), dkRec: b64(await wrapDataKey(a.dataKey, rec.wrapKey, a.userId, 'recovery')),
      },
    };
  }

  it('sets a new password and recovery key, keeps the data and ends old sessions', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const old = await signIn(w, a);
    const id = crypto.randomUUID();
    await save(w, a, old, id, 1, BUSINESS);
    // A lock from wrong passwords does not block recovery, and recovery clears it.
    for (let i = 0; i < 5; i++) await login(w, a.email, `invented wrong password ${i}`);

    const rec = await recoveryKeys(a.recoveryKey);
    const start = await w.call('recovery/start', { email: a.email, recoveryProof: b64(rec.authProof), turnstile: PASS });
    expect(start.status).toBe(200);
    expect(start.json.userId).toBe(a.userId);
    const dataKey = await unwrapDataKey(unb64(start.json.dkRec), rec.wrapKey, a.userId, 'recovery', true);

    const newPassword = 'invented recovered passphrase';
    const next = await recoverBody({ ...a, dataKey }, newPassword);
    const fin = await w.call('recovery/finish', { ...next.body, token: start.json.token });
    expect(fin.status).toBe(200);
    expect(fin.cookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(w.mail.at(-1)?.subject).toBe('Your FreeChecque recovery key was used');

    expect((await w.call('records', undefined, { cookie: old })).status).toBe(401);
    const recs = (await w.call('records', undefined, { cookie: fin.cookie })).json.records as { blob: string }[];
    expect(await decryptRecord(a.dataKey, a.userId, id, 'business', 1, unb64(recs[0]?.blob))).toEqual(BUSINESS);

    // The token is single use and the old recovery key no longer works.
    expect((await w.call('recovery/finish', { ...next.body, token: start.json.token })).json.error).toBe('recovery-failed');
    expect((await w.call('recovery/start', { email: a.email, recoveryProof: b64(rec.authProof), turnstile: PASS })).status).toBe(400);
    await signIn(w, { ...a, password: newPassword, salt: next.salt });
    const newRec = await recoveryKeys(next.recoveryKey);
    expect((await w.call('recovery/start', { email: a.email, recoveryProof: b64(newRec.authProof), turnstile: PASS })).status).toBe(200);
  });

  it('gives only 10 minutes to finish', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const rec = await recoveryKeys(a.recoveryKey);
    const start = await w.call('recovery/start', { email: a.email, recoveryProof: b64(rec.authProof), turnstile: PASS });
    w.clock.now += RECOVERY_TTL_MS;
    const next = await recoverBody(a, 'invented recovered passphrase');
    expect((await w.call('recovery/finish', { ...next.body, token: start.json.token })).json.error).toBe('recovery-failed');
    await signIn(w, a); // nothing changed
  });

  it('cannot use a link token from another purpose', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    await w.call('reset/request', { email: a.email, turnstile: PASS });
    const next = await recoverBody(a, 'invented recovered passphrase');
    const r = await w.call('recovery/finish', { ...next.body, token: tokenFrom(w, a.email, 'delete') });
    expect(r.json.error).toBe('recovery-failed');
    expect((await w.call('verify', { token: tokenFrom(w, a.email, 'delete') })).json.error).toBe('link-invalid');
  });
});

describe('export and deletion', () => {
  it('exports the account email, creation time and encrypted records', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const cookie = await signIn(w, a);
    const id = crypto.randomUUID();
    await save(w, a, cookie, id, 1, BUSINESS);
    const r = await w.call('export', {}, { cookie });
    expect(r.json).toMatchObject({ ok: true, email: a.email, createdAt: w.clock.now });
    expect((r.json.records as { id: string }[]).map((x) => x.id)).toEqual([id]);
  });

  it('deletes the account and everything in it after checking the password', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    const b = await createAccount(w, 'other@example.com');
    const ca = await signIn(w, a);
    const cb = await signIn(w, b);
    await save(w, a, ca, crypto.randomUUID(), 1, BUSINESS);
    await save(w, b, cb, crypto.randomUUID(), 1, BUSINESS);

    const wrong = b64((await keysFor('invented wrong password here', a.salt)).authProof);
    expect((await w.call('account/delete', { currentProof: wrong }, { cookie: ca })).json.error).toBe('password-wrong');
    const right = b64((await keysFor(a.password, a.salt)).authProof);
    const r = await w.call('account/delete', { currentProof: right }, { cookie: ca });
    expect([r.status, r.cookie]).toEqual([200, '']);
    expect(w.mail.at(-1)).toMatchObject({ to: a.email, subject: 'Your FreeChecque account was deleted' });

    for (const t of ['users', 'sessions', 'records']) expect(w.db.count(t), t).toBe(1); // only the other account's
    expect((await w.call('records', undefined, { cookie: ca })).status).toBe(401);
    expect(((await w.call('records', undefined, { cookie: cb })).json.records as unknown[])).toHaveLength(1);
    expect((await login(w, a.email, a.password)).res.status).toBe(401);
  });

  it('deletes by emailed link for an owner who lost both password and recovery key', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    await save(w, a, await signIn(w, a), crypto.randomUUID(), 1, BUSINESS);
    await w.call('reset/request', { email: a.email, turnstile: PASS });
    expect(w.mail.at(-1)?.subject).toBe('Delete your FreeChecque account');
    const token = tokenFrom(w, a.email, 'delete');
    expect((await w.call('reset/confirm', { token })).status).toBe(200);
    expect(w.db.count('users') + w.db.count('records') + w.db.count('sessions') + w.db.count('email_tokens')).toBe(0);
    expect((await w.call('reset/confirm', { token })).json.error).toBe('link-invalid');
    // The email is free to sign up again.
    await createAccount(w, a.email);
  });

  it('expires the delete link after 1 hour, and a newer link replaces an older one', async () => {
    const w = world();
    const a = await createAccount(w, 'owner@example.com');
    await w.call('reset/request', { email: a.email, turnstile: PASS });
    const first = tokenFrom(w, a.email, 'delete');
    await w.call('reset/request', { email: a.email, turnstile: PASS });
    expect((await w.call('reset/confirm', { token: first })).json.error).toBe('link-invalid');
    const second = tokenFrom(w, a.email, 'delete');
    w.clock.now += DELETE_TTL_MS;
    expect((await w.call('reset/confirm', { token: second })).json.error).toBe('link-invalid');
    expect(w.db.count('users')).toBe(1);
  });
});

describe('browser key derivation', () => {
  it('refuses key settings other than the ones this page uses', async () => {
    const salt = randomBytes(16);
    await expect(passwordKeys('invented correct horse battery', salt, 'scrypt')).rejects.toThrow();
    await expect(passwordKeys('invented correct horse battery', salt, undefined, 1000)).rejects.toThrow();
    await expect(passwordKeys('invented correct horse battery', randomBytes(8))).rejects.toThrow();
  });
});
