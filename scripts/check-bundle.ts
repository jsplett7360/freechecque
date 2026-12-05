/**
 * Privacy check on the BUILT site (run after `npm run build`): no storage, no network APIs, no
 * third-party hosts, CSP meta present. Usage: node scripts/check-bundle.ts [distDir]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dist = process.argv[2] ?? (process.env.WORKERS_CI || process.env.CF_PAGES ? 'dist' : `${process.env.TMPDIR ?? '/tmp'}/freechecque-dist`);
const files: string[] = [];
const walk = (d: string): void => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
};
walk(dist);

const forbidden: [RegExp, string][] = [
  [/\blocalStorage\b/, 'localStorage'],
  [/\bsessionStorage\b/, 'sessionStorage'],
  [/\bindexedDB\b/, 'indexedDB'],
  [/document\.cookie/, 'document.cookie'],
  [/\bfetch\s*\(/, 'fetch()'],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
  [/\bsendBeacon\b/, 'sendBeacon'],
  [/\bWebSocket\b/, 'WebSocket'],
  [/\bEventSource\b/, 'EventSource'],
  [/\beval\s*\(/, 'eval()'],
  [/new Function\s*\(/, 'new Function()'],
  [/\.innerHTML\s*=/, 'innerHTML ='],
  [/history\.(push|replace)State/, 'history state (URL params)'],
  [/<script[^>]+src=["']https?:/i, 'external script'],
  [/<link[^>]+href=["']https?:/i, 'external stylesheet/font'],
  [/@import\s+url\(\s*["']?https?:/i, 'external CSS import'],
];
const problems: string[] = [];
for (const f of files.filter((x) => /\.(js|html|css)$/.test(x))) {
  const text = readFileSync(f, 'utf8');
  for (const [re, name] of forbidden) if (re.test(text)) problems.push(`${f}: ${name}`);
}
const html = readFileSync(join(dist, 'index.html'), 'utf8').replace(/&#39;/g, "'");
if (!/http-equiv="Content-Security-Policy"[^>]*connect-src 'none'/.test(html)) problems.push('index.html: CSP meta with connect-src none missing');
if (!files.some((f) => f.endsWith('_headers'))) problems.push('_headers missing from build');

if (problems.length) {
  console.error(`check-bundle: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-bundle: OK (${files.length} files in ${dist})`);
