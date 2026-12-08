/** Item 6: account emails. */
import { describe, expect, it, vi } from 'vitest';
import { emailText, sendEmail } from '../../src/worker/email.ts';
import type { Env } from '../../src/worker/types.ts';

const ORIGIN = 'https://freechecque.com';

describe('account emails', () => {
  it('links to the account page with the token after #, so it never reaches server logs', () => {
    expect(emailText('verify', ORIGIN, 'tok123').text).toContain(`${ORIGIN}/account/#verify=tok123`);
    expect(emailText('delete-link', ORIGIN, 'tok456').text).toContain(`${ORIGIN}/account/#delete=tok456`);
  });

  it('puts no link in notices that need no action', () => {
    for (const kind of ['signup-attempt', 'password-changed', 'recovery-used', 'account-deleted'] as const) {
      expect(emailText(kind, ORIGIN).text, kind).not.toMatch(/#(verify|delete)=/);
    }
  });

  it('reports a failed send without throwing and without logging the address', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const env = {
      APP_ORIGIN: ORIGIN, MAIL_FROM: 'no-reply@freechecque.com',
      EMAIL: { send: async () => { throw Object.assign(new Error('to owner@example.com refused'), { code: 'E_RATE' }); } },
    } as unknown as Env;
    expect(await sendEmail(env, 'owner@example.com', 'verify', 'tok')).toBe(false);
    const logged = log.mock.calls.flat().join(' ');
    expect(logged).toContain('E_RATE');
    expect(logged).not.toContain('owner@example.com');
    log.mockRestore();
  });
});
