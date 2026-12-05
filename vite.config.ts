import { defineConfig, type Plugin } from 'vite';

/**
 * Static build. All tax data is bundled at build time (JSON imports), so the page makes no requests
 * after it loads. Local builds go to $TMPDIR (this folder is an encrypted synced vault: no build output
 * here); Cloudflare Workers Builds (WORKERS_CI=1) builds to dist/, which wrangler.jsonc deploys.
 */
export const onCloudflare = Boolean(process.env.WORKERS_CI || process.env.CF_PAGES);
const outDir = onCloudflare ? 'dist' : `${process.env.TMPDIR ?? '/tmp'}/freechecque-dist`;

// Same policy as public/_headers (minus frame-ancestors, which a meta tag cannot set). Build only:
// the dev server needs inline scripts and a websocket.
export const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; " +
  "connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";

const cspMeta = (): Plugin => ({
  name: 'freechecque-csp-meta',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
});

export default defineConfig({
  cacheDir: `${process.env.TMPDIR ?? '/tmp'}/vite-freechecque`,
  plugins: [cspMeta()],
  build: {
    outDir,
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
  },
  preview: { host: '127.0.0.1' },
});
