/**
 * Prints every value that differs between two data years, so each change can be checked against
 * its source during the January refresh.
 *
 *   node scripts/diff-years.ts 2026 2027
 *
 * Reads only local files. No network access.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const [fromYear, toYear] = process.argv.slice(2);
if (!fromYear || !toYear) {
  console.error('Usage: node scripts/diff-years.ts <fromYear> <toYear>');
  process.exit(2);
}
const root = join(import.meta.dirname, '..', 'data');
const dirA = join(root, fromYear);
const dirB = join(root, toYear);
for (const dir of [dirA, dirB]) {
  if (!existsSync(dir)) {
    console.error(`Missing folder: ${dir}`);
    process.exit(2);
  }
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

function walk(a: Json | undefined, b: Json | undefined, path: string, out: string[]): void {
  const isObj = (v: unknown): v is Record<string, Json> => typeof v === 'object' && v !== null;
  if (isObj(a) && isObj(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      const ka = Array.isArray(a) ? (a as Json[])[Number(k)] : (a as Record<string, Json>)[k];
      const kb = Array.isArray(b) ? (b as Json[])[Number(k)] : (b as Record<string, Json>)[k];
      walk(ka, kb, Array.isArray(a) ? `${path}[${k}]` : path ? `${path}.${k}` : k, out);
    }
    return;
  }
  if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`  ${path}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
}

const files = new Set([...readdirSync(dirA), ...readdirSync(dirB)].filter((f) => f.endsWith('.json')));
let total = 0;
for (const f of [...files].sort()) {
  const pa = join(dirA, f);
  const pb = join(dirB, f);
  if (!existsSync(pa) || !existsSync(pb)) {
    console.log(`${f}: only in ${existsSync(pa) ? fromYear : toYear}`);
    continue;
  }
  const out: string[] = [];
  walk(JSON.parse(readFileSync(pa, 'utf8')), JSON.parse(readFileSync(pb, 'utf8')), '', out);
  total += out.length;
  console.log(`${f}: ${out.length} change(s)`);
  for (const line of out) console.log(line);
}
console.log(`\n${total} change(s) in total. Check each one against the source named in the file before committing.`);
