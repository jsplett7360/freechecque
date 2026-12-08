/**
 * The /account/ page. Everything secret stays in this module's memory:
 * the password and recovery key never leave the browser, and the data key is a non-extractable
 * CryptoKey that is dropped on sign-out, auto-lock or reload. The calculator below is the same
 * code as the guest page (imported unchanged).
 */
import '../ui/main.ts';
import { AUTO_LOCK_MS, SALT_BYTES, fromBase64Url, normalizeEmail, toBase64Url } from '../shared/account.ts';
import { apiGet, apiPost } from './api.ts';
import type { ConfigReply, ExportReply, LoginReply, Prelogin, PutReply, RecordOut, RecordsReply, RecoveryStartReply } from './api.ts';
import {
  decryptRecord, encryptRecord, formatRecoveryKey, newDataKey, newRecoveryKey, parseRecoveryKey,
  passwordKeys, passwordProblem, passwordStrength, randomBytes, recoveryKeys, unwrapDataKey, wrapDataKey,
} from './crypto.ts';

// ------------------------------------------------------------------------------------------ DOM

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
}
const input = (id: string): HTMLInputElement => $<HTMLInputElement>(id);

const VIEWS = ['signin', 'signup', 'key', 'sent', 'recover', 'reset', 'reset-confirm', 'account'] as const;
type View = (typeof VIEWS)[number];

const statusEl = $('acct-status');
const errorEl = $('acct-error');
const errorText = errorEl.querySelector('p') as HTMLParagraphElement;
const calc = $('calc');

function show(view: View): void {
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== view;
  calc.hidden = view !== 'account';
  clearMessages();
  const section = $(`view-${view}`);
  for (const ts of section.querySelectorAll<HTMLElement>('[data-turnstile]')) {
    if (!ts.hidden) void renderTurnstile(ts);
  }
  section.querySelector<HTMLElement>('h2')?.setAttribute('tabindex', '-1');
  section.querySelector<HTMLElement>('h2')?.focus();
}

function clearMessages(): void {
  statusEl.hidden = true;
  statusEl.textContent = '';
  errorEl.hidden = true;
  errorText.textContent = '';
}

function say(text: string): void {
  errorEl.hidden = true;
  statusEl.textContent = text;
  statusEl.hidden = false;
  statusEl.focus();
}

function fail(text: string): void {
  statusEl.hidden = true;
  errorText.textContent = text;
  errorEl.hidden = false;
  errorEl.focus();
}

const MESSAGES: Record<string, string> = {
  'login-failed': "Sign-in didn't work. Check the email and password. If you just signed up, open the link in the email we sent first. After 5 wrong tries, sign-in is locked for 15 minutes.",
  'recovery-failed': "That didn't work. Check the email and recovery key. After 5 wrong tries, it is locked for 15 minutes.",
  'link-invalid': 'That link has expired or was already used. Start again to get a new one.',
  'password-wrong': "The current password isn't right.",
  'bot-check': "The bot check didn't pass. Wait for it to finish, then try again.",
  'slow-down': 'Too many tries. Wait a few minutes, then try again.',
  'signed-out': 'You were signed out. Sign in again.',
  conflict: 'Your details were changed somewhere else. They have been reloaded. Check them and save again.',
  'record-limit': 'This account has reached its storage limit.',
  network: "Couldn't reach FreeChecque. Check your connection and try again.",
};
const message = (code: string | undefined): string => MESSAGES[code ?? ''] ?? 'Something went wrong on our side. Try again in a moment.';

/** Disable a form's buttons and show "Working…" while slow work (key stretching, network) runs. */
async function busy(scope: HTMLElement, work: () => Promise<void>): Promise<void> {
  const buttons = [...scope.querySelectorAll<HTMLButtonElement>('button')];
  const was = buttons.map((b) => b.disabled);
  for (const b of buttons) b.disabled = true;
  say('Working… this can take a few seconds.');
  try {
    await work();
  } catch {
    fail(message(undefined));
  } finally {
    buttons.forEach((b, i) => { b.disabled = was[i] ?? false; });
    if (statusEl.textContent?.startsWith('Working')) clearMessagesStatusOnly();
  }
}
function clearMessagesStatusOnly(): void {
  statusEl.hidden = true;
  statusEl.textContent = '';
}

function download(text: string, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const bytes = (b64: string | undefined): Uint8Array => {
  const out = b64 === undefined ? null : fromBase64Url(b64);
  if (!out) throw new Error('bad base64');
  return out;
};

// ------------------------------------------------------------------------------------------ bot check

interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  reset(id: string): void;
}
declare global {
  interface Window { turnstile?: TurnstileApi }
}

let turnstileReady: Promise<TurnstileApi | null> | null = null;
const widgets = new Map<HTMLElement, { id: string; token: string }>();

function loadTurnstile(): Promise<TurnstileApi | null> {
  turnstileReady ??= new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve(window.turnstile ?? null);
    s.onerror = () => { turnstileReady = null; resolve(null); };
    document.head.append(s);
  });
  return turnstileReady;
}

let siteKey: string | null = null;
async function renderTurnstile(el: HTMLElement): Promise<void> {
  if (widgets.has(el)) return;
  if (!siteKey) {
    const cfg = await apiGet<ConfigReply>('config');
    if (!cfg.ok || !cfg.data) return;
    siteKey = cfg.data.turnstileSiteKey;
  }
  const ts = await loadTurnstile();
  if (!ts || widgets.has(el)) return;
  const entry = { id: '', token: '' };
  widgets.set(el, entry);
  entry.id = ts.render(el, {
    sitekey: siteKey,
    callback: (token: string) => { entry.token = token; },
    'expired-callback': () => { entry.token = ''; },
    'error-callback': () => { entry.token = ''; },
  });
}

/** The current token for the bot check inside `scope`, or null (and a message) if it isn't done yet. */
function botToken(scope: HTMLElement): string | null {
  const el = scope.querySelector<HTMLElement>('[data-turnstile]');
  const token = el ? widgets.get(el)?.token : '';
  if (!token) {
    if (el) void renderTurnstile(el);
    fail('Wait for the bot check to finish (a tick appears), then try again.');
    return null;
  }
  return token;
}

/** Tokens work once: get a fresh one after every submit. */
function resetBot(scope: HTMLElement): void {
  const el = scope.querySelector<HTMLElement>('[data-turnstile]');
  const w = el ? widgets.get(el) : undefined;
  if (!w) return;
  w.token = '';
  window.turnstile?.reset(w.id);
}

// ------------------------------------------------------------------------------------------ session (memory only)

interface Session {
  email: string;
  userId: string;
  salt: Uint8Array;
  dkPw: Uint8Array;
  dataKey: CryptoKey;
  business: { id: string; version: number } | null;
}
let session: Session | null = null;

interface Business { name: string; address: string; state: string }

function wipe(): void {
  session = null;
  for (const id of ['pw-current', 'pw-new', 'pw-new2', 'del-password', 'signin-password']) input(id).value = '';
  input('del-sure').checked = false;
  ($('manage') as HTMLDetailsElement).open = false;
}

// Don't leave the business details on screen for the next person at a shared computer.
function clearBusinessFields(): void {
  for (const id of ['employerName', 'employerAddress', 'chk-payer', 'chk-address']) {
    const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
    if (el?.value) {
      el.value = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
}

async function signOut(reason?: string): Promise<void> {
  const had = session !== null;
  wipe();
  if (had) {
    clearBusinessFields();
    await apiPost('logout', {});
  }
  show('signin');
  if (reason) say(reason);
}

/** Any 401 'signed-out' from the server ends the session here too. */
function handle(error: string | undefined): void {
  if (error === 'signed-out') void signOut(message(error));
  else fail(message(error));
}

// Auto-lock: sign out after AUTO_LOCK_MS with no keyboard or pointer activity.
let lastActive = Date.now();
for (const ev of ['pointerdown', 'keydown'] as const) addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true });
setInterval(() => {
  if (session && Date.now() - lastActive > AUTO_LOCK_MS) void signOut('You were signed out after 15 minutes without activity.');
}, 30_000);

// ------------------------------------------------------------------------------------------ business details

function readBusiness(): Business {
  return {
    name: input('employerName').value.trim().slice(0, 120),
    address: $<HTMLTextAreaElement>('employerAddress').value.trim().slice(0, 300),
    state: $<HTMLSelectElement>('state').value.slice(0, 8),
  };
}

function asBusiness(value: unknown): Business | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.name !== 'string' || typeof v.address !== 'string' || typeof v.state !== 'string') return null;
  return { name: v.name.slice(0, 120), address: v.address.slice(0, 300), state: v.state.slice(0, 8) };
}

function fill(b: Business): void {
  input('employerName').value = b.name;
  $<HTMLTextAreaElement>('employerAddress').value = b.address;
  const state = $<HTMLSelectElement>('state');
  if ([...state.options].some((o) => o.value === b.state)) {
    state.value = b.state;
    state.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const payer = document.getElementById('chk-payer') as HTMLInputElement | null;
  const addr = document.getElementById('chk-address') as HTMLTextAreaElement | null;
  if (payer && !payer.value) payer.value = b.name;
  if (addr && !addr.value) addr.value = b.address;
}

let saved: Business | null = null;

/** Load and decrypt the saved records. Returns false (after a message) on failure. */
async function loadRecords(): Promise<boolean> {
  if (!session) return false;
  const res = await apiGet<RecordsReply>('records');
  if (!res.ok || !res.data) { handle(res.error); return false; }
  session.business = null;
  saved = null;
  for (const r of res.data.records) {
    if (r.kind !== 'business') continue;
    const value = await decryptRecord(session.dataKey, session.userId, r.id, r.kind, r.version, bytes(r.blob)).catch(() => null);
    session.business = { id: r.id, version: r.version };
    saved = asBusiness(value);
  }
  return true;
}

async function enterAccount(): Promise<void> {
  if (!session) return;
  $('account-email').textContent = session.email;
  if (!(await loadRecords())) return;
  show('account');
  $<HTMLButtonElement>('biz-fill').disabled = !saved;
  if (saved) {
    fill(saved);
    say('Signed in. Your saved business details are filled in below.');
  } else {
    say('Signed in. Fill in the employer name, address and state below, then choose Save business details.');
  }
}

$('biz-fill').addEventListener('click', () => {
  if (saved) { fill(saved); say('Your saved details are filled in.'); }
});

$('biz-save').addEventListener('click', () => {
  const view = $('view-account');
  void busy(view, async () => {
    if (!session) return;
    const value = readBusiness();
    const id = session.business?.id ?? crypto.randomUUID();
    const version = (session.business?.version ?? 0) + 1;
    const blob = await encryptRecord(session.dataKey, session.userId, id, 'business', version, value);
    const res = await apiPost<PutReply>('records/put', { id, kind: 'business', version, blob: toBase64Url(blob) });
    if (!res.ok || !res.data) {
      if (res.error === 'conflict') {
        if (await loadRecords()) { if (saved) fill(saved); fail(message('conflict')); }
        return;
      }
      handle(res.error);
      return;
    }
    session.business = { id: res.data.id, version: res.data.version };
    saved = value;
    $<HTMLButtonElement>('biz-fill').disabled = false;
    say('Saved. Your business details are encrypted and stored.');
  });
});

$('signout').addEventListener('click', () => { void signOut('You are signed out.'); });

// ------------------------------------------------------------------------------------------ sign in

$('signin-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.currentTarget as HTMLFormElement;
  const email = normalizeEmail(input('signin-email').value);
  const password = input('signin-password').value;
  if (!email || !password) { fail('Enter your email and password.'); return; }
  const turnstile = botToken(form);
  if (!turnstile) return;
  void busy(form, async () => {
    try {
      const pre = await apiPost<Prelogin>('prelogin', { email });
      if (!pre.ok || !pre.data) { handle(pre.error); return; }
      const salt = bytes(pre.data.salt);
      let keys;
      try {
        keys = await passwordKeys(password, salt, pre.data.kdf, pre.data.iterations);
      } catch {
        fail(message('login-failed'));
        return;
      }
      const res = await apiPost<LoginReply>('login', { email, authProof: toBase64Url(keys.authProof), turnstile });
      if (!res.ok || !res.data) { handle(res.error); return; }
      const dkPw = bytes(res.data.dkPw);
      const dataKey = await unwrapDataKey(dkPw, keys.wrapKey, res.data.userId, 'password').catch(() => null);
      if (!dataKey) { await apiPost('logout', {}); fail(message('login-failed')); return; }
      session = { email, userId: res.data.userId, salt, dkPw, dataKey, business: null };
      input('signin-password').value = '';
      lastActive = Date.now();
      await enterAccount();
    } finally {
      resetBot(form);
    }
  });
});

// ------------------------------------------------------------------------------------------ sign up

interface Pending {
  mode: 'signup' | 'recovered';
  email: string;
  key: string;
  body: Record<string, unknown>;
}
let pending: Pending | null = null;

function strengthHint(): void {
  const pw = input('signup-password').value;
  const email = input('signup-email').value;
  const hint = $('signup-strength');
  if (!pw) { hint.textContent = 'A few unrelated words is easy to remember and hard to guess. Your password manager can make one.'; return; }
  const s = passwordStrength(pw, email);
  hint.textContent = s === 'too-short' ? `Too short: ${pw.length} of 15 characters.`
    : s === 'weak' ? 'Strength: weak. Avoid common words, repeats and your email.'
      : s === 'fair' ? 'Strength: fair. A little longer would be better.'
        : 'Strength: strong.';
}
input('signup-password').addEventListener('input', strengthHint);

/** Check a new password pair. Returns the password, or null after showing why not. */
function newPassword(id1: string, id2: string, email: string): string | null {
  const pw = input(id1).value;
  const problem = passwordProblem(pw, email);
  if (problem) { input(id1).setAttribute('aria-invalid', 'true'); fail(problem); return null; }
  input(id1).removeAttribute('aria-invalid');
  if (pw !== input(id2).value) { input(id2).setAttribute('aria-invalid', 'true'); fail("The two passwords don't match."); return null; }
  input(id2).removeAttribute('aria-invalid');
  return pw;
}

function showKey(p: Pending): void {
  pending = p;
  $('key-text').textContent = p.key;
  input('key-saved').checked = false;
  const btn = $<HTMLButtonElement>('key-continue');
  btn.disabled = true;
  btn.textContent = p.mode === 'signup' ? 'Create my account' : 'Continue to my account';
  $('key-ts').hidden = p.mode !== 'signup';
  show('key');
}

$('signup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.currentTarget as HTMLFormElement;
  const email = normalizeEmail(input('signup-email').value);
  if (!email) { input('signup-email').setAttribute('aria-invalid', 'true'); fail('Enter a valid email address.'); return; }
  input('signup-email').removeAttribute('aria-invalid');
  const password = newPassword('signup-password', 'signup-password2', email);
  if (!password) return;
  void busy(form, async () => {
    const userId = crypto.randomUUID();
    const salt = randomBytes(SALT_BYTES);
    const pk = await passwordKeys(password, salt);
    const dk = await newDataKey();
    const recKey = newRecoveryKey();
    const rk = await recoveryKeys(recKey);
    const body = {
      email, userId,
      salt: toBase64Url(salt),
      authProof: toBase64Url(pk.authProof),
      recoveryProof: toBase64Url(rk.authProof),
      dkPw: toBase64Url(await wrapDataKey(dk, pk.wrapKey, userId, 'password')),
      dkRec: toBase64Url(await wrapDataKey(dk, rk.wrapKey, userId, 'recovery')),
    };
    input('signup-password').value = '';
    input('signup-password2').value = '';
    strengthHint();
    showKey({ mode: 'signup', email, key: formatRecoveryKey(recKey), body });
  });
});

input('key-saved').addEventListener('change', () => {
  $<HTMLButtonElement>('key-continue').disabled = !input('key-saved').checked;
});

$('key-download').addEventListener('click', () => {
  if (!pending) return;
  download(
    `FreeChecque recovery key\n\nAccount: ${pending.email}\nRecovery key: ${pending.key}\n\n`
    + 'Use it at freechecque.com/account/ if you forget your password. Keep this file private.\n',
    'freechecque-recovery-key.txt', 'text/plain',
  );
});

$('key-continue').addEventListener('click', () => {
  const view = $('view-key');
  const p = pending;
  if (!p || !input('key-saved').checked) return;
  if (p.mode === 'recovered') {
    pending = null;
    $('key-text').textContent = '';
    void enterAccount();
    return;
  }
  const turnstile = botToken(view);
  if (!turnstile) return;
  void busy(view, async () => {
    try {
      const res = await apiPost('signup', { ...p.body, turnstile });
      if (!res.ok) { handle(res.error); return; }
      pending = null;
      $('key-text').textContent = '';
      show('sent');
      $('sent-text').textContent = `If ${p.email} can be used for a new account, we've sent it a link to confirm. Open it within 24 hours, then sign in. If you already have an account with this email, just sign in.`;
    } finally {
      resetBot(view);
    }
  });
});

// ------------------------------------------------------------------------------------------ recover

$('recover-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.currentTarget as HTMLFormElement;
  const email = normalizeEmail(input('recover-email').value);
  if (!email) { fail('Enter a valid email address.'); return; }
  const recKey = parseRecoveryKey(input('recover-key').value);
  if (!recKey) { input('recover-key').setAttribute('aria-invalid', 'true'); fail("That recovery key isn't complete. It has 32 letters and numbers."); return; }
  input('recover-key').removeAttribute('aria-invalid');
  const password = newPassword('recover-password', 'recover-password2', email);
  if (!password) return;
  const turnstile = botToken(form);
  if (!turnstile) return;
  void busy(form, async () => {
    try {
      const rk = await recoveryKeys(recKey);
      const start = await apiPost<RecoveryStartReply>('recovery/start', { email, recoveryProof: toBase64Url(rk.authProof), turnstile });
      if (!start.ok || !start.data) { handle(start.error); return; }
      const { userId, token } = start.data;
      const dk = await unwrapDataKey(bytes(start.data.dkRec), rk.wrapKey, userId, 'recovery', true).catch(() => null);
      if (!dk) { fail(message('recovery-failed')); return; }
      const salt = randomBytes(SALT_BYTES);
      const pk = await passwordKeys(password, salt);
      const newKey = newRecoveryKey();
      const nrk = await recoveryKeys(newKey);
      const dkPw = await wrapDataKey(dk, pk.wrapKey, userId, 'password');
      const res = await apiPost('recovery/finish', {
        token,
        salt: toBase64Url(salt),
        authProof: toBase64Url(pk.authProof),
        dkPw: toBase64Url(dkPw),
        recoveryProof: toBase64Url(nrk.authProof),
        dkRec: toBase64Url(await wrapDataKey(dk, nrk.wrapKey, userId, 'recovery')),
      });
      if (!res.ok) { handle(res.error); return; }
      const dataKey = await unwrapDataKey(dkPw, pk.wrapKey, userId, 'password');
      session = { email, userId, salt, dkPw, dataKey, business: null };
      lastActive = Date.now();
      for (const id of ['recover-key', 'recover-password', 'recover-password2']) input(id).value = '';
      showKey({ mode: 'recovered', email, key: formatRecoveryKey(newKey), body: {} });
      say('Your password is changed. Your old recovery key no longer works: save this new one.');
    } finally {
      resetBot(form);
    }
  });
});

// ------------------------------------------------------------------------------------------ delete by email

$('reset-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.currentTarget as HTMLFormElement;
  const email = normalizeEmail(input('reset-email').value);
  if (!email) { fail('Enter a valid email address.'); return; }
  const turnstile = botToken(form);
  if (!turnstile) return;
  void busy(form, async () => {
    try {
      const res = await apiPost('reset/request', { email, turnstile });
      if (!res.ok) { handle(res.error); return; }
      show('sent');
      $('sent-text').textContent = `If ${email} has an account, we've sent it a link that deletes the account. It works for 1 hour.`;
    } finally {
      resetBot(form);
    }
  });
});

let deleteToken = '';
$('resetc-yes').addEventListener('click', () => {
  const view = $('view-reset-confirm');
  void busy(view, async () => {
    const res = await apiPost('reset/confirm', { token: deleteToken });
    deleteToken = '';
    if (!res.ok) { handle(res.error); return; }
    show('signin');
    say('The account is deleted. You can create a new one with the same email.');
  });
});

// ------------------------------------------------------------------------------------------ manage

/** Proof of the current password, plus the data key unwrapped so it can be re-wrapped. Null if wrong. */
async function checkCurrent(password: string): Promise<{ proof: Uint8Array; dk: CryptoKey } | null> {
  if (!session) return null;
  const keys = await passwordKeys(password, session.salt);
  const dk = await unwrapDataKey(session.dkPw, keys.wrapKey, session.userId, 'password', true).catch(() => null);
  return dk ? { proof: keys.authProof, dk } : null;
}

$('password-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.currentTarget as HTMLFormElement;
  if (!session) return;
  const current = input('pw-current').value;
  if (!current) { fail('Enter your current password.'); return; }
  const password = newPassword('pw-new', 'pw-new2', session.email);
  if (!password) return;
  void busy(form, async () => {
    const s = session;
    if (!s) return;
    const cur = await checkCurrent(current);
    if (!cur) { fail(message('password-wrong')); return; }
    const salt = randomBytes(SALT_BYTES);
    const pk = await passwordKeys(password, salt);
    const dkPw = await wrapDataKey(cur.dk, pk.wrapKey, s.userId, 'password');
    const res = await apiPost('password', {
      currentProof: toBase64Url(cur.proof), salt: toBase64Url(salt), authProof: toBase64Url(pk.authProof), dkPw: toBase64Url(dkPw),
    });
    if (!res.ok) { handle(res.error); return; }
    s.salt = salt;
    s.dkPw = dkPw;
    for (const id of ['pw-current', 'pw-new', 'pw-new2']) input(id).value = '';
    say('Your password is changed. Other devices are signed out. Your recovery key stays the same.');
  });
});

$('export').addEventListener('click', () => {
  const view = $('view-account');
  void busy(view, async () => {
    const s = session;
    if (!s) return;
    const res = await apiPost<ExportReply>('export', {});
    if (!res.ok || !res.data) { handle(res.error); return; }
    const records = await Promise.all(res.data.records.map(async (r: RecordOut) => ({
      kind: r.kind,
      updatedAt: new Date(r.updatedAt).toISOString(),
      value: await decryptRecord(s.dataKey, s.userId, r.id, r.kind, r.version, bytes(r.blob)).catch(() => '(could not be decrypted)'),
    })));
    const out = { email: res.data.email, createdAt: new Date(res.data.createdAt).toISOString(), records };
    download(`${JSON.stringify(out, null, 2)}\n`, 'freechecque-my-data.json', 'application/json');
    say('Your data is downloaded.');
  });
});

$('delete-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.currentTarget as HTMLFormElement;
  const password = input('del-password').value;
  if (!password) { fail('Enter your password.'); return; }
  if (!input('del-sure').checked) { fail('Tick the box to confirm.'); return; }
  void busy(form, async () => {
    const cur = await checkCurrent(password);
    if (!cur) { fail(message('password-wrong')); return; }
    const res = await apiPost('account/delete', { currentProof: toBase64Url(cur.proof) });
    if (!res.ok) { handle(res.error); return; }
    wipe();
    clearBusinessFields();
    input('signin-email').value = '';
    show('signin');
    say('Your account and everything saved in it are deleted.');
  });
});

// ------------------------------------------------------------------------------------------ navigation and email links

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-go]')) {
  btn.addEventListener('click', () => {
    const to = btn.dataset.go as View;
    if (to === 'signin') pending = null;
    show(to);
  });
}

async function start(): Promise<void> {
  const hash = location.hash;
  // Take the one-time token out of the address bar (and history) straight away.
  if (hash) history.replaceState(null, '', location.pathname);
  const verify = /^#verify=([A-Za-z0-9_-]{20,100})$/.exec(hash);
  const del = /^#delete=([A-Za-z0-9_-]{20,100})$/.exec(hash);
  if (verify?.[1]) {
    show('signin');
    say('Confirming your email…');
    const res = await apiPost('verify', { token: verify[1] });
    if (res.ok) say('Your email is confirmed. Sign in to start.');
    else fail(message(res.error));
    return;
  }
  if (del?.[1]) {
    deleteToken = del[1];
    show('reset-confirm');
    return;
  }
  show('signin');
}
void start();
// An email link pasted into a tab that already shows this page only changes the fragment, which does not
// reload the page. Reload so start() handles it the same way as a fresh visit.
addEventListener('hashchange', () => {
  if (/^#(verify|delete)=/.test(location.hash)) location.reload();
});
