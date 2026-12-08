/** Item 6: browser-side account encryption and the helpers it shares with the Worker. */
import { describe, expect, it } from 'vitest';
import {
  formatRecoveryKey, newDataKey, newRecoveryKey, parseRecoveryKey, passwordProblem, passwordStrength, recoveryKeys,
  unwrapDataKey, wrapDataKey,
} from '../../src/account/crypto.ts';
import { UUID_RE, WRAPPED_KEY_BYTES, fromBase64Url, normalizeEmail, toBase64Url } from '../../src/shared/account.ts';

const USER = crypto.randomUUID();

describe('data key wrapping', () => {
  it('round-trips, and fails for another user or purpose', async () => {
    const dataKey = await newDataKey();
    const { wrapKey } = await recoveryKeys(newRecoveryKey());
    const wrapped = await wrapDataKey(dataKey, wrapKey, USER, 'recovery');
    expect(wrapped).toHaveLength(WRAPPED_KEY_BYTES);
    const back = await unwrapDataKey(wrapped, wrapKey, USER, 'recovery', true);
    const raw = async (k: CryptoKey) => new Uint8Array(await crypto.subtle.exportKey('raw', k));
    expect(await raw(back)).toEqual(await raw(dataKey));
    await expect(unwrapDataKey(wrapped, wrapKey, crypto.randomUUID(), 'recovery')).rejects.toThrow();
    await expect(unwrapDataKey(wrapped, wrapKey, USER, 'password')).rejects.toThrow();
    const other = (await recoveryKeys(newRecoveryKey())).wrapKey;
    await expect(unwrapDataKey(wrapped, other, USER, 'recovery')).rejects.toThrow();
  });

  it('makes the unwrapped key non-extractable unless asked', async () => {
    const dataKey = await newDataKey();
    const { wrapKey } = await recoveryKeys(newRecoveryKey());
    const back = await unwrapDataKey(await wrapDataKey(dataKey, wrapKey, USER, 'password'), wrapKey, USER, 'password');
    expect(back.extractable).toBe(false);
  });

  it('derives different wrap and login keys from one recovery key', async () => {
    const key = newRecoveryKey();
    const a = await recoveryKeys(key);
    const b = await recoveryKeys(key);
    expect(a.authProof).toEqual(b.authProof);
    expect(a.authProof).not.toEqual(key);
  });
});

describe('recovery key text', () => {
  it('formats as 8 groups of 4 and reads back', () => {
    for (let i = 0; i < 50; i++) {
      const key = newRecoveryKey();
      const text = formatRecoveryKey(key);
      expect(text).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){7}$/);
      expect(parseRecoveryKey(text)).toEqual(key);
    }
  });

  it('forgives case, spaces, missing dashes and O/I/L look-alikes', () => {
    const key = new Uint8Array(20).fill(0);
    key[19] = 1;
    const text = formatRecoveryKey(key); // 0000-...-0001
    expect(parseRecoveryKey(text.toLowerCase())).toEqual(key);
    expect(parseRecoveryKey(` ${text.replace(/-/g, ' ')} `)).toEqual(key);
    expect(parseRecoveryKey(text.replace(/0/g, 'O').replace(/1/g, 'l'))).toEqual(key);
    expect(parseRecoveryKey(text.replace(/1/g, 'I'))).toEqual(key);
  });

  it('refuses the wrong length or letters outside the alphabet', () => {
    const text = formatRecoveryKey(newRecoveryKey());
    expect(parseRecoveryKey(text.slice(0, -1))).toBeNull();
    expect(parseRecoveryKey(`${text}0`)).toBeNull();
    expect(parseRecoveryKey(`U${text.slice(1)}`)).toBeNull();
    expect(parseRecoveryKey('')).toBeNull();
    expect(() => formatRecoveryKey(new Uint8Array(19))).toThrow();
  });
});

describe('password checks', () => {
  it('grades length, common passwords, repetition and the email name', () => {
    expect(passwordStrength('short pass')).toBe('too-short');
    expect(passwordStrength('correct horse battery staple')).toBe('weak');
    expect(passwordStrength('aaaaaaaaaaaaaaaaaaaa')).toBe('weak');
    expect(passwordStrength('abcabcabcabcabcabc')).toBe('weak');
    expect(passwordStrength('jordanexample2026', 'jordanexample@example.com')).toBe('weak');
    expect(passwordStrength('maple river lantern')).toBe('fair');
    expect(passwordStrength('maple river lantern quiet')).toBe('strong');
    expect(passwordProblem('maple river lantern')).toBeNull();
    expect(passwordProblem('short')).toMatch(/15 characters/);
  });
});

describe('shared helpers', () => {
  it('base64url round-trips and rejects malformed text', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(33));
    const text = toBase64Url(bytes);
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(fromBase64Url(text)).toEqual(bytes);
    for (const bad of ['ab+c', 'ab/c', 'abc=', 'a', 'ab c']) expect(fromBase64Url(bad), bad).toBeNull();
  });

  it('normalizes emails and refuses junk', () => {
    expect(normalizeEmail('  Owner@Example.COM ')).toBe('owner@example.com');
    for (const bad of ['', 'no-at-sign', 'a@b', '@example.com', 'a b@example.com', 42, null, `${'a'.repeat(250)}@example.com`]) {
      expect(normalizeEmail(bad), String(bad).slice(0, 20)).toBeNull();
    }
  });

  it('accepts only v4 UUIDs', () => {
    expect(UUID_RE.test(crypto.randomUUID())).toBe(true);
    expect(UUID_RE.test('00000000-0000-1000-8000-000000000000')).toBe(false);
    expect(UUID_RE.test(crypto.randomUUID().toUpperCase())).toBe(false);
  });
});
