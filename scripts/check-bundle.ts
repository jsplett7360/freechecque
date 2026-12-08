/**
 * Privacy check on the BUILT site (run after `npm run build`). Usage: node scripts/check-bundle.ts [distDir]
 *
 * Every script is sorted by which pages load it (following imports):
 *  - Code the calculator page (/) can load, and any code no page loads: no storage, no network APIs,
 *    no URL rewriting, no third-party hosts. Same rules as before accounts existed.
 *  - Code only the account page (/account/) loads: may call fetch(), but only for this site's own
 *    `/api/...`, may clear the address bar with history.replaceState, and may name no host except
 *    Cloudflare's bot check. Storage and cookies stay forbidden (the session cookie is HttpOnly).
 * Each page must carry its own CSP meta, and _headers must match the account page's CSP.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const dist = process.argv[2] ?? (process.env.WORKERS_CI || process.env.CF_PAGES ? 'dist' : `${process.env.TMPDIR ?? '/tmp'}/freechecque-dist`);
const TURNSTILE_HOST = 'https://challenges.cloudflare.com';

const files: string[] = [];
const walk = (d: string): void => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
};
walk(dist);
const rel = (f: string): string => relative(dist, f);
const read = (f: string): string => readFileSync(f, 'utf8');

const always: [RegExp, string][] = [
  [/\blocalStorage\b/, 'localStorage'],
  [/\bsessionStorage\b/, 'sessionStorage'],
  [/\bindexedDB\b/, 'indexedDB'],
  [/document\.cookie/, 'document.cookie'],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
  [/\bsendBeacon\b/, 'sendBeacon'],
  [/\bWebSocket\b/, 'WebSocket'],
  [/\bEventSource\b/, 'EventSource'],
  [/\beval\s*\(/, 'eval()'],
  [/new Function\s*\(/, 'new Function()'],
  [/\.innerHTML\s*=/, 'innerHTML ='],
  [/\.outerHTML\s*=/, 'outerHTML ='],
  [/insertAdjacentHTML/, 'insertAdjacentHTML'],
  [/history\.pushState/, 'history.pushState'],
  [/<script[^>]+src=["']https?:/i, 'external script'],
  [/<link[^>]+href=["']https?:/i, 'external stylesheet/font'],
  [/@import\s+url\(\s*["']?https?:/i, 'external CSS import'],
];
const guestOnly: [RegExp, string][] = [
  [/\bfetch\s*\(/, 'fetch()'],
  [/history\.replaceState/, 'history.replaceState (URL params)'],
];

// ------------------------------------------------------------------ which page loads which script

const htmlFiles = files.filter((f) => f.endsWith('.html'));
const jsFiles = files.filter((f) => f.endsWith('.js'));
const jsByName = new Map(jsFiles.map((f) => [f.slice(f.lastIndexOf('/') + 1), f]));

function entryScripts(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<(?:script[^>]+src|link[^>]+rel="modulepreload"[^>]+href)="\/assets\/([\w.-]+\.js)"/g)) if (m[1]) out.push(m[1]);
  return out;
}
function reachable(starts: string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...starts];
  while (queue.length) {
    const name = queue.pop() as string;
    if (seen.has(name)) continue;
    seen.add(name);
    const f = jsByName.get(name);
    if (!f) continue;
    for (const m of read(f).matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'`]\.\/([\w.-]+\.js)["'`]/g)) if (m[1]) queue.push(m[1]);
  }
  return seen;
}

const accountHtml = join(dist, 'account', 'index.html');
const guestHtmls = htmlFiles.filter((f) => f !== accountHtml);
const guestJs = reachable(guestHtmls.flatMap((f) => entryScripts(read(f))));
const accountJs = htmlFiles.includes(accountHtml) ? reachable(entryScripts(read(accountHtml))) : new Set<string>();
const isAccountOnly = (f: string): boolean => {
  const name = f.slice(f.lastIndexOf('/') + 1);
  return accountJs.has(name) && !guestJs.has(name);
};

// ------------------------------------------------------------------ rules

const problems: string[] = [];
for (const f of files.filter((x) => /\.(js|html|css)$/.test(x))) {
  const text = read(f);
  const accountOnly = f.endsWith('.js') && isAccountOnly(f);
  for (const [re, name] of always) if (re.test(text)) problems.push(`${rel(f)}: ${name}`);
  if (!accountOnly) {
    for (const [re, name] of guestOnly) if (re.test(text)) problems.push(`${rel(f)}: ${name}`);
    continue;
  }
  const calls = text.match(/\bfetch\s*\(/g)?.length ?? 0;
  const ownApi = text.match(/\bfetch\s*\(\s*[`"']\/api\//g)?.length ?? 0;
  if (calls !== ownApi) problems.push(`${rel(f)}: fetch() to something other than this site's /api/`);
  for (const m of text.matchAll(/https?:\/\/[^\s"'`)\\]+/g)) {
    if (!m[0].startsWith(`${TURNSTILE_HOST}/`)) problems.push(`${rel(f)}: names another host (${m[0].slice(0, 60)})`);
  }
}

const csp = (f: string): string => /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(read(f).replace(/&#39;/g, "'"))?.[1] ?? '';
for (const f of guestHtmls) {
  if (!/connect-src 'none'/.test(csp(f))) problems.push(`${rel(f)}: CSP meta with connect-src 'none' missing`);
}
const headers = files.find((f) => rel(f) === '_headers');
if (!headers) problems.push('_headers missing from build');
if (htmlFiles.includes(accountHtml)) {
  const policy = csp(accountHtml);
  if (!/connect-src 'self';/.test(policy)) problems.push("account/index.html: CSP meta with connect-src 'self' missing");
  const hosts = [...policy.matchAll(/https?:\/\/[^\s;]+/g)].map((m) => m[0]);
  if (hosts.some((h) => h !== TURNSTILE_HOST)) problems.push(`account/index.html: CSP allows another host (${hosts.join(', ')})`);
  if (headers && !read(headers).includes(`Content-Security-Policy: ${policy}; frame-ancestors 'none'`)) {
    problems.push('_headers: /account/* CSP does not match the account page meta');
  }
}

if (problems.length) {
  console.error(`check-bundle: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-bundle: OK (${files.length} files in ${dist}; ${[...accountJs].filter((n) => !guestJs.has(n)).length} account-only script(s))`);
