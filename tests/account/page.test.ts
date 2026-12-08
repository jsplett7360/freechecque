/** Item 6: the account page is built from the guest page's calculator markup. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_CSP, CSP, accountHtml } from '../../vite.config.ts';

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const guest = read('index.html');
const account = read('account/index.html');

describe('account page', () => {
  it('contains the calculator once, without the guest intro, and all templates', () => {
    const html = accountHtml(account, guest);
    expect(html.match(/id="pay-form"/g)).toHaveLength(1);
    expect(html).not.toContain('Work out one employee');
    expect(html.match(/id="intro-h"/g)).toHaveLength(1); // the account page's own heading only
    expect(html).not.toContain('<!-- @calculator -->');
    expect(html).not.toContain('<!-- @templates -->');
    for (const id of guest.match(/<template id="[^"]+"/g) ?? []) expect(html).toContain(id);
  });

  it('fails the build when a placeholder or the calculator is missing', () => {
    expect(() => accountHtml(account.replace('<!-- @calculator -->', ''), guest)).toThrow();
    expect(() => accountHtml(account.replace('<!-- @templates -->', ''), guest)).toThrow();
    expect(() => accountHtml(account, guest.replace('<main id="main">', '<main>'))).toThrow();
  });

  it('lets only the account page talk to the server and Turnstile', () => {
    expect(ACCOUNT_CSP).toContain("connect-src 'self'");
    expect(ACCOUNT_CSP).toContain('frame-src https://challenges.cloudflare.com');
    expect(CSP).toContain("connect-src 'none'");
    expect(CSP).not.toContain('challenges.cloudflare.com');
  });
});
