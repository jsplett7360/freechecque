/**
 * QA only (not part of the site): writes sample PDFs, one-page PDFs and SVG drawings of every page,
 * plus front/back overlays for both flips, into $TMPDIR/freechecque-qa. All data are invented.
 *   node scripts/render-layout.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PAGE_H, PAGE_W, flatten, type Matrix, type Page } from '../src/pdf/draw.ts';
import { alignmentPages, checkPages, fullPages, toPdf, type PdfImageData, type PrintOptions } from '../src/pdf/index.ts';
import { SAMPLE_CHECK, SAMPLE_CHECK_NO_BANK, SAMPLE_STUB, sampleSignature } from '../tests/fixtures/pdf-sample.ts';

const out = join(process.env.TMPDIR ?? '/tmp', 'freechecque-qa');
mkdirSync(out, { recursive: true });

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const mat = (m: Matrix): string => `matrix(${m.join(' ')})`;

function svgBody(page: Page, color = '#000'): string {
  return flatten(page)
    .map(({ op, m }) => {
      const t = mat(m);
      const g = (v: number | undefined): string => (v === undefined || v === 0 ? color : `rgb(${Math.round(v * 255)},${Math.round(v * 255)},${Math.round(v * 255)})`);
      switch (op.k) {
        case 'line':
          return `<line transform="${t}" x1="${op.x1}" y1="${op.y1}" x2="${op.x2}" y2="${op.y2}" stroke="${g(op.gray)}" stroke-width="${op.width ?? 0.5}"${op.dash ? ' stroke-dasharray="3 2"' : ''}/>`;
        case 'rect':
          return op.fill !== undefined
            ? `<rect transform="${t}" x="${op.x}" y="${op.y}" width="${op.w}" height="${op.h}" fill="${g(op.fill)}"/>`
            : `<rect transform="${t}" x="${op.x}" y="${op.y}" width="${op.w}" height="${op.h}" fill="none" stroke="${g(op.gray)}" stroke-width="${op.width ?? 0.5}"/>`;
        case 'path':
          return `<path transform="${t}" fill-rule="evenodd" fill="${color}" d="${op.d.map(([c, ...v]) => c + v.join(' ')).join('')}"/>`;
        case 'image':
          return `<rect transform="${t}" x="${op.x}" y="${op.y}" width="${op.w}" height="${op.h}" fill="#9cf" opacity="0.5"/>`;
        case 'text': {
          const anchor = op.align === 'right' ? 'end' : op.align === 'center' ? 'middle' : 'start';
          const paint = op.outline ? `fill="none" stroke="${g(op.gray)}" stroke-width="1"` : `fill="${g(op.gray)}"`;
          return `<text transform="${t}" x="${op.x}" y="${op.y}" font-family="Helvetica, Arial, sans-serif" font-size="${op.size}"${op.bold ? ' font-weight="bold"' : ''} text-anchor="${anchor}" ${paint}>${esc(op.text)}</text>`;
        }
      }
    })
    .join('\n');
}
const svg = (inner: string): string => `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W * 2}" height="${PAGE_H * 2}" viewBox="0 0 ${PAGE_W} ${PAGE_H}"><rect width="100%" height="100%" fill="#fff"/>${inner}</svg>`;

/** Page 2 as seen through the sheet from the front (red), over page 1 (black). */
function overlay(front: Page, backPage: Page, o: PrintOptions): string {
  const seeThrough: Matrix = o.flip === 'long' ? [-1, 0, 0, 1, PAGE_W, 0] : [1, 0, 0, -1, 0, PAGE_H];
  return svg(`${svgBody(front)}<g opacity="0.6" transform="${mat(seeThrough)}">${svgBody(backPage, '#d00')}</g>`);
}

const sig = sampleSignature();
// Same compression the page uses (CompressionStream 'deflate' = zlib, which PDF FlateDecode reads).
const deflate = async (d: Uint8Array): Promise<Uint8Array> => new Uint8Array(await new Response(new Blob([d as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
const image: PdfImageData = { width: sig.width, height: sig.height, rgb: await deflate(sig.rgb), alpha: await deflate(sig.alpha), filter: 'flate' };
const sets: [string, (o: PrintOptions) => Page[], PdfImageData | null][] = [
  ['full', (o) => fullPages(SAMPLE_CHECK, SAMPLE_STUB, sig, o), image],
  ['check', (o) => checkPages(SAMPLE_CHECK, sig, o), image],
  ['check-nobank', (o) => checkPages(SAMPLE_CHECK_NO_BANK, null, o), null],
  ['check-void', (o) => checkPages({ ...SAMPLE_CHECK, void: true }, null, o), null],
  ['check-blank', (o) => checkPages({ payerName: '', payerAddress: [], checkNo: '', date: '', payee: '', amount: null, memo: '', void: false, bankName: '', routing: '', account: '' }, null, o), null],
  ['alignment', (o) => alignmentPages(o), null],
];
for (const flip of ['long', 'short'] as const) {
  const o: PrintOptions = { flip, nudge: { x: 0, y: 0 } };
  for (const [name, make, img] of sets) {
    const pages = make(o);
    writeFileSync(join(out, `${name}-${flip}.pdf`), toPdf(pages, 'FreeChecque QA', img));
    pages.forEach((p, i) => {
      writeFileSync(join(out, `${name}-${flip}-p${i + 1}.svg`), svg(svgBody(p)));
      writeFileSync(join(out, `${name}-${flip}-p${i + 1}.pdf`), toPdf([p], 'FreeChecque QA', img));
    });
    writeFileSync(join(out, `${name}-${flip}-overlay.svg`), overlay(pages[0]!, pages[1]!, o));
  }
}
console.log(`QA files in ${out}`);
