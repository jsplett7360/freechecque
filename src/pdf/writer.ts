/**
 * Minimal PDF 1.4 writer for our drawing model: Helvetica / Helvetica-Bold (built into every PDF
 * reader, nothing embedded), lines, boxes, filled outlines (MICR) and at most one RGB image with an alpha mask. Pure and
 * synchronous: no DOM, no network. Text is written as hex strings, so no escaping is ever needed.
 * The document has no author, dates or names in its metadata.
 */
import { PAGE_H, PAGE_W, encode, textWidth, type Matrix, type Op, type Page } from './draw.ts';

export interface PdfImageData {
  width: number;
  height: number;
  /** RGB bytes (width*height*3), raw or Flate-compressed as `filter` says. */
  rgb: Uint8Array;
  /** Alpha bytes (width*height), same compression. */
  alpha: Uint8Array;
  /** 'flate' when both streams are zlib-compressed (CompressionStream('deflate')). */
  filter: 'flate' | 'none';
}

const n = (v: number): string => {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
};
const hex = (bytes: number[]): string => `<${bytes.map((b) => b.toString(16).padStart(2, '0')).join('')}>`;
const mat = (m: Matrix): string => m.map(n).join(' ');

function content(ops: Op[], out: string[]): void {
  for (const op of ops) {
    switch (op.k) {
      case 'group':
        out.push(`q ${mat(op.m)} cm`);
        content(op.ops, out);
        out.push('Q');
        break;
      case 'line':
        out.push(`q ${n(op.width ?? 0.5)} w ${n(op.gray ?? 0)} G ${op.dash ? '[3 2] 0 d ' : ''}${n(op.x1)} ${n(op.y1)} m ${n(op.x2)} ${n(op.y2)} l S Q`);
        break;
      case 'rect':
        out.push(
          op.fill !== undefined
            ? `q ${n(op.fill)} g ${n(op.x)} ${n(op.y)} ${n(op.w)} ${n(op.h)} re f Q`
            : `q ${n(op.width ?? 0.5)} w ${n(op.gray ?? 0)} G ${n(op.x)} ${n(op.y)} ${n(op.w)} ${n(op.h)} re S Q`,
        );
        break;
      case 'path':
        if (op.d.length) out.push(`q 0 g ${op.d.map(([cmd, ...v]) => (cmd === 'Z' ? 'h' : `${v.map(n).join(' ')} ${cmd === 'M' ? 'm' : cmd === 'L' ? 'l' : 'c'}`)).join(' ')} f* Q`);
        break;
      case 'image':
        // Image space is a unit square with y up; our page space has y down.
        out.push(`q ${n(op.w)} 0 0 ${n(-op.h)} ${n(op.x)} ${n(op.y + op.h)} cm /Im1 Do Q`);
        break;
      case 'text': {
        const bytes = encode(op.text);
        if (bytes.length === 0) break;
        const w = textWidth(op.text, op.size, !!op.bold);
        const x = op.align === 'right' ? op.x - w : op.align === 'center' ? op.x - w / 2 : op.x;
        const g = n(op.gray ?? 0);
        // Tr (render mode) outlives ET, so it is set on every text op.
        const mode = op.outline ? `1 Tr ${g} G 1 w` : `0 Tr ${g} g`;
        // The page is flipped (y down), so the text matrix flips glyphs back upright.
        out.push(`BT /${op.bold ? 'F2' : 'F1'} ${n(op.size)} Tf ${mode} 1 0 0 -1 ${n(x)} ${n(op.y)} Tm ${hex(bytes)} Tj ET`);
        break;
      }
    }
  }
}

const enc = new TextEncoder();

/** Build the PDF file. `title` goes in /Info; keep it free of names. */
export function writePdf(pages: Page[], opts: { title: string; image?: PdfImageData | null }): Uint8Array {
  const chunks: Uint8Array[] = [];
  let len = 0;
  const push = (b: Uint8Array | string): void => {
    const u = typeof b === 'string' ? enc.encode(b) : b;
    chunks.push(u);
    len += u.length;
  };
  const offsets: number[] = [];
  const obj = (id: number, body: string): void => {
    offsets[id] = len;
    push(`${id} 0 obj\n${body}\nendobj\n`);
  };
  const streamObj = (id: number, dict: string, data: Uint8Array): void => {
    offsets[id] = len;
    push(`${id} 0 obj\n<< ${dict} /Length ${data.length} >>\nstream\n`);
    push(data);
    push('\nendstream\nendobj\n');
  };

  // Header; the second line marks the file as binary.
  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const img = opts.image ?? null;
  // Ids: 1 catalog, 2 pages, 3-4 fonts, 5 info, 6-7 image + mask (if any), then 2 per page.
  const first = img ? 8 : 6;
  const pageIds = pages.map((_, i) => first + i * 2);
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  obj(5, `<< /Title ${hex(encode(opts.title))} /Creator (freechecque.com) >>`);
  if (img) {
    const f = img.filter === 'flate' ? ' /Filter /FlateDecode' : '';
    streamObj(7, `/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceGray /BitsPerComponent 8${f}`, img.alpha);
    streamObj(6, `/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8${f} /SMask 7 0 R`, img.rgb);
  }
  pages.forEach((ops, i) => {
    const pid = pageIds[i]!;
    const lines: string[] = [`1 0 0 -1 0 ${n(PAGE_H)} cm`]; // top-left origin, y down
    content(ops, lines);
    const xo = img ? ' /XObject << /Im1 6 0 R >>' : '';
    obj(pid, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(PAGE_W)} ${n(PAGE_H)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xo} >> /Contents ${pid + 1} 0 R >>`);
    streamObj(pid + 1, '', enc.encode(lines.join('\n')));
  });

  const count = first + pages.length * 2;
  const xref = len;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let id = 1; id < count; id++) table += `${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const outBytes = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) {
    outBytes.set(c, o);
    o += c.length;
  }
  return outBytes;
}
