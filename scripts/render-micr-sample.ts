/**
 * QA only: draws the 14 E-13B characters 40x enlarged on the 0.013 in grid, each with its size, to
 * compare with the spec drawings. Writes $TMPDIR/freechecque-qa/micr-glyphs.svg.
 *   node scripts/render-micr-sample.ts
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { GLYPHS, U, glyphSize, micrPath, type MicrChar } from '../src/pdf/micr.ts';

const out = join(process.env.TMPDIR ?? '/tmp', 'freechecque-qa');
mkdirSync(out, { recursive: true });
const NAMES: Record<MicrChar, string> = { '0': '0', '1': '1', '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9', T: 'transit', A: 'amount', U: 'on-us', D: 'dash' };
const S = 8; // px per U
const cell = 20 * S;
const chars = Object.keys(GLYPHS) as MicrChar[];
let body = '';
chars.forEach((ch, i) => {
  const ox = 40 + (i % 4) * (cell + 30) + cell - 3 * S;
  const oy = 60 + Math.floor(i / 4) * (cell + 80) + cell / 2;
  // grid: 0.013 in squares (2 U)
  for (let gx = -16; gx <= 2; gx += 2) body += `<line x1="${ox + gx * S}" y1="${oy - 10 * S}" x2="${ox + gx * S}" y2="${oy + 10 * S}" stroke="#cde" stroke-width="1"/>`;
  for (let gy = -10; gy <= 10; gy += 2) body += `<line x1="${ox - 16 * S}" y1="${oy + gy * S}" x2="${ox + 2 * S}" y2="${oy + gy * S}" stroke="#cde" stroke-width="1"/>`;
  body += `<line x1="${ox}" y1="${oy - 11 * S}" x2="${ox}" y2="${oy + 11 * S}" stroke="#d00" stroke-dasharray="4 3"/>`;
  const p = micrPath(new Map([[1, ch]]), 0, 0);
  // micrPath works in points; rebuild in px here from the same outlines by scaling points -> px.
  const k = S / (U * 72);
  const d = p.d.map(([c, ...v]) => c + v.map((n, j) => (j % 2 === 0 ? ox + (n + 22.5) * k : oy + (n + 22.5) * k)).join(' ')).join('');
  body += `<path d="${d}" fill="#222" fill-rule="evenodd"/>`;
  const [w, h] = glyphSize(ch);
  body += `<text x="${ox - 16 * S}" y="${oy + 12 * S + 14}" font-family="Helvetica" font-size="13">${NAMES[ch]}: ${w.toFixed(4)} x ${h.toFixed(4)} in</text>`;
});
const W = 40 + 4 * (cell + 30);
const H = 60 + 4 * (cell + 80);
writeFileSync(join(out, 'micr-glyphs.svg'), `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#fff"/><text x="40" y="34" font-family="Helvetica" font-size="14">E-13B drawn by FreeChecque. Grid 0.013 in. Red line = position (right edge)</text>${body}</svg>`);
console.log(join(out, 'micr-glyphs.svg'));
