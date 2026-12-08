import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Two pages:
 * - `/` (index.html): the guest calculator. All tax data is bundled at build time (JSON imports), so the
 *   page makes no requests after it loads and stores nothing.
 * - `/account/` (account/index.html): optional encrypted accounts. Same calculator, plus sign-in and
 *   encrypted saving. It may talk only to this site's own /api/*.
 * Local builds go to $TMPDIR (this folder is an encrypted synced vault: no build output here); Cloudflare
 * Workers Builds (WORKERS_CI=1) builds to dist/, which wrangler.jsonc deploys.
 */
export const onCloudflare = Boolean(process.env.WORKERS_CI || process.env.CF_PAGES);
const outDir = onCloudflare ? 'dist' : `${process.env.TMPDIR ?? '/tmp'}/freechecque-dist`;

// Same policies as public/_headers (minus frame-ancestors, which a meta tag cannot set). Build only:
// the dev server needs inline scripts and a websocket.
export const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; " +
  "connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
export const ACCOUNT_CSP =
  "default-src 'none'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; " +
  "connect-src 'self'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; object-src 'none'";

const isAccount = (path: string): boolean => path.replace(/\\/g, '/').includes('/account/');

const cspMeta = (): Plugin => ({
  name: 'freechecque-csp-meta',
  apply: 'build',
  transformIndexHtml: (_html, ctx) => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: isAccount(ctx.path) ? ACCOUNT_CSP : CSP }, injectTo: 'head-prepend' },
  ],
});

/**
 * The account page reuses the guest page's calculator markup, so there is one copy to maintain.
 * `<!-- @calculator -->` becomes everything inside index.html's <main> except its intro section, and
 * `<!-- @templates -->` becomes index.html's <template> elements.
 */
export function accountHtml(accountSrc: string, guestSrc: string): string {
  const main = /<main id="main">([\s\S]*?)<\/main>/.exec(guestSrc)?.[1];
  if (!main) throw new Error('index.html: <main id="main"> not found');
  const calculator = main.replace(/<section class="intro"[\s\S]*?<\/section>/, '');
  const templates = (guestSrc.match(/<template id="[^"]+">[\s\S]*?<\/template>/g) ?? []).join('\n\n    ');
  if (!templates || !accountSrc.includes('<!-- @calculator -->') || !accountSrc.includes('<!-- @templates -->')) {
    throw new Error('account/index.html: placeholders or templates missing');
  }
  return accountSrc.replace('<!-- @calculator -->', calculator).replace('<!-- @templates -->', templates);
}

const accountPage = (): Plugin => ({
  name: 'freechecque-account-page',
  transformIndexHtml: {
    order: 'pre',
    handler: (html, ctx) => (isAccount(ctx.path) ? accountHtml(html, readFileSync(resolve(import.meta.dirname, 'index.html'), 'utf8')) : html),
  },
});

export default defineConfig({
  cacheDir: `${process.env.TMPDIR ?? '/tmp'}/vite-freechecque`,
  plugins: [accountPage(), cspMeta()],
  build: {
    outDir,
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        account: resolve(import.meta.dirname, 'account/index.html'),
      },
    },
  },
  preview: { host: '127.0.0.1' },
});
