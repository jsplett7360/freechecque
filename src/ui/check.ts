/**
 * "Print a check" panel: check fields, signature image, VOID, print settings and PDF downloads.
 *
 * Signature privacy: the picked file is decoded in the page (createImageBitmap) into pixels held in a
 * variable. It is never stored, sent, put in a URL or logged; Remove, "Clear everything" and a reload
 * all drop it. createImageBitmap needs no blob: or data: URL, so the CSP stays as strict as before.
 */
import { formatCents, type PaycheckResult } from '../engine/index.ts';
import type { RasterImage } from '../pdf/draw.ts';
import { alignmentPages, checkPages, fullPages, toPdf, type PdfImageData, type PrintOptions } from '../pdf/index.ts';
import { parseCheck, type CheckValues } from './check-form.ts';
import type { FieldError, Parsed } from './form.ts';
import { checkFromPay, payPeriodMemo, stubData } from './stub-data.ts';

const MAX_FILE = 5 * 1024 * 1024;
const MAX_W = 900;
const MAX_H = 300;

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id) as T | null;
  if (!el) throw new Error(`missing #${id}`);
  return el;
};

let signature: RasterImage | null = null;

// ---------------------------------------------------------------- signature

/** Pixels -> RGB + alpha, scaled to fit MAX_W x MAX_H (never stretched). */
async function decode(file: File): Promise<RasterImage> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, MAX_W / bmp.width, MAX_H / bmp.height);
  const width = Math.max(1, Math.round(bmp.width * s));
  const height = Math.max(1, Math.round(bmp.height * s));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.drawImage(bmp, 0, 0, width, height);
  bmp.close();
  const px = ctx.getImageData(0, 0, width, height).data;
  const rgb = new Uint8Array(width * height * 3);
  const alpha = new Uint8Array(width * height);
  for (let i = 0, j = 0, k = 0; i < px.length; i += 4, j += 3, k++) {
    rgb[j] = px[i]!;
    rgb[j + 1] = px[i + 1]!;
    rgb[j + 2] = px[i + 2]!;
    alpha[k] = px[i + 3]!;
  }
  return { width, height, rgb, alpha };
}

function drawPreview(img: RasterImage | null): void {
  const c = $<HTMLCanvasElement>('sig-preview');
  const box = $('sig-box');
  box.hidden = !img;
  if (!img) {
    c.width = 1;
    c.height = 1;
    return;
  }
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d')!;
  const data = ctx.createImageData(img.width, img.height);
  for (let i = 0, j = 0, k = 0; k < img.alpha.length; i += 4, j += 3, k++) {
    data.data[i] = img.rgb[j]!;
    data.data[i + 1] = img.rgb[j + 1]!;
    data.data[i + 2] = img.rgb[j + 2]!;
    data.data[i + 3] = img.alpha[k]!;
  }
  ctx.putImageData(data, 0, 0);
}

export function removeSignature(): void {
  signature = null;
  $<HTMLInputElement>('sig-file').value = '';
  drawPreview(null);
  $('sig-msg').textContent = '';
}

async function compress(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function pdfImage(img: RasterImage | null): Promise<PdfImageData | null> {
  if (!img) return null;
  const [rgb, alpha] = await Promise.all([compress(img.rgb), compress(img.alpha)]);
  if (rgb && alpha) return { width: img.width, height: img.height, rgb, alpha, filter: 'flate' };
  return { width: img.width, height: img.height, rgb: img.rgb, alpha: img.alpha, filter: 'none' };
}

// ---------------------------------------------------------------- downloads

function download(bytes: Uint8Array, name: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function readValues(): CheckValues {
  const v = (id: string): string => $<HTMLInputElement>(id).value;
  return {
    payerName: v('chk-payer'),
    payerAddress: v('chk-address'),
    payee: v('chk-payee'),
    amount: v('chk-amount'),
    date: v('chk-date'),
    memo: v('chk-memo'),
    checkNo: v('chk-no'),
    void: $<HTMLInputElement>('chk-void').checked,
    bankName: v('chk-bank'),
    routing: v('chk-routing'),
    account: v('chk-account'),
    flip: v('chk-flip'),
    nudgeX: v('nudge-x'),
    nudgeY: v('nudge-y'),
  };
}

function clearErrors(): void {
  const panel = $('check-panel');
  for (const el of panel.querySelectorAll('.field-error')) el.remove();
  for (const el of panel.querySelectorAll('[aria-invalid]')) {
    el.removeAttribute('aria-invalid');
    el.removeAttribute('aria-describedby');
  }
}
function showErrors(errors: FieldError[]): void {
  for (const e of errors) {
    const field = document.getElementById(e.field);
    if (!field) continue;
    const msg = document.createElement('p');
    msg.className = 'field-error';
    msg.id = `err-${e.field}`;
    msg.textContent = e.message;
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', `err-${e.field}`);
    (field.closest('.field') ?? field.parentElement)?.append(msg);
  }
  document.getElementById(errors[0]!.field)?.focus();
}

/** Print settings from the panel, or null (with errors shown) if a nudge value is wrong. */
function settings(): ReturnType<typeof parseCheck> {
  clearErrors();
  const r = parseCheck(readValues());
  if (!r.ok) showErrors(r.errors);
  showBankWarnings(r.ok ? r.value.warnings : []);
  return r;
}

/** Warnings about the bank numbers (never the numbers themselves). */
function showBankWarnings(warnings: string[]): void {
  $('bank-msg').textContent = warnings.join(' ');
}
function checkBankFields(): void {
  const r = parseCheck(readValues());
  showBankWarnings(r.ok ? r.value.warnings : []);
}

async function downloadCheck(): Promise<void> {
  const r = settings();
  if (!r.ok) return;
  const o: PrintOptions = { flip: r.value.flip, nudge: r.value.nudge };
  download(toPdf(checkPages(r.value.check, signature, o), 'Check', await pdfImage(signature)), 'freechecque-check.pdf');
}

function downloadAlignment(): void {
  const r = settings();
  if (!r.ok) return;
  download(toPdf(alignmentPages({ flip: r.value.flip, nudge: r.value.nudge }), 'Alignment test'), 'freechecque-alignment-test.pdf');
}

/** Full PDF (check + both stubs) or the check alone, for a calculated paycheck. */
export async function downloadForPay(r: PaycheckResult, p: Parsed, kind: 'full' | 'check'): Promise<void> {
  const s = settings();
  if (!s.ok) return;
  const o: PrintOptions = { flip: s.value.flip, nudge: s.value.nudge };
  const { checkNo, void: isVoid, bankName, routing, account } = s.value.check;
  const extra = { checkNo, void: isVoid, bankName, routing, account };
  const check = checkFromPay(r, p, extra);
  const img = await pdfImage(signature);
  const date = p.meta.payDate ? `-${p.meta.payDate}` : '';
  if (kind === 'full') download(toPdf(fullPages(check, stubData(r, p, extra.checkNo), signature, o), 'Pay stub and check', img), `freechecque${date}.pdf`);
  else download(toPdf(checkPages(check, signature, o), 'Check', img), `freechecque-check${date}.pdf`);
}

/** Copy a calculated paycheck into the check fields and bring the panel into view. */
export function fillFromPay(r: PaycheckResult, p: Parsed): void {
  const set = (id: string, v: string): void => {
    $<HTMLInputElement>(id).value = v;
  };
  set('chk-payer', p.meta.employerName);
  set('chk-address', p.meta.employerAddress);
  set('chk-payee', p.meta.employeeName);
  set('chk-amount', formatCents(r.netPay));
  set('chk-date', p.meta.payDate);
  set('chk-memo', payPeriodMemo(p.meta.periodStart, p.meta.periodEnd));
  const panel = $<HTMLDetailsElement>('check-panel');
  panel.open = true;
  $('check-filled').hidden = false;
  panel.scrollIntoView({ block: 'start' });
  $<HTMLInputElement>('chk-payee').focus();
}

export function resetCheck(): void {
  $<HTMLFormElement>('check-form').reset();
  $('check-filled').hidden = true;
  clearErrors();
  showBankWarnings([]);
  removeSignature();
}

export function initCheck(): void {
  $<HTMLFormElement>('check-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    void downloadCheck();
  });
  $('chk-align').addEventListener('click', downloadAlignment);
  for (const id of ['chk-routing', 'chk-account', 'chk-no']) $(id).addEventListener('change', checkBankFields);
  $('sig-remove').addEventListener('click', removeSignature);
  $<HTMLInputElement>('sig-file').addEventListener('change', async (ev) => {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    const msg = $('sig-msg');
    msg.textContent = '';
    signature = null;
    drawPreview(null);
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) {
      msg.textContent = 'Choose a PNG or JPG picture of your signature.';
      input.value = '';
      return;
    }
    if (file.size > MAX_FILE) {
      msg.textContent = 'That picture is larger than 5 MB. Choose a smaller one.';
      input.value = '';
      return;
    }
    try {
      signature = await decode(file);
      drawPreview(signature);
    } catch {
      msg.textContent = 'That picture could not be read. Try another PNG or JPG.';
      input.value = '';
    }
  });
}
