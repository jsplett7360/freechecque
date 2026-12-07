/** PDF output (src/pdf, src/ui/stub-data.ts, src/ui/check-form.ts): pure, no DOM. Data are invented. */
import { describe, expect, it } from 'vitest';
import { amountForBox, amountInWords } from '../../src/pdf/words.ts';
import { IN, PAGE_H, PAGE_W, apply, compose, encode, flatten, textWidth, unprintable, wrap, type Op, type Page } from '../../src/pdf/draw.ts';
import { backPageMatrix, MM } from '../../src/pdf/flip.ts';
import { ALIGN_POINTS, CHECK_H, ENDORSE_W, MICR_BAND, SIG_BOX, alignmentBack, checkBack, checkFront, signaturePlacement } from '../../src/pdf/check.ts';
import { checkPages, fullPages, alignmentPages, toPdf } from '../../src/pdf/index.ts';
import { DISCLAIMER, stub } from '../../src/pdf/stub.ts';
import { parseCheck, type CheckValues } from '../../src/ui/check-form.ts';
import { addressLines, checkDate, checkFromPay, stubData } from '../../src/ui/stub-data.ts';
import { parseForm, type FormValues } from '../../src/ui/form.ts';
import { paycheck } from '../../src/engine/index.ts';
import { SAMPLE_CHECK, SAMPLE_CHECK_NO_BANK, SAMPLE_STUB, sampleSignature } from '../fixtures/pdf-sample.ts';
import { AMOUNT, BAND_BOTTOM, BAND_TOP, DASH, GLYPHS, ON_US, PITCH, POS1_FROM_RIGHT, TRANSIT, glyphSize, micrLine, micrPath, routingChecksumOk, type MicrChar } from '../../src/pdf/micr.ts';
import { BANK_WARNING } from '../../src/ui/check-form.ts';
import { d, federal, states, tipped } from './load.ts';
import { usd } from '../../src/ui/format.ts';

const texts = (ops: Op[]): string[] => flatten(ops).flatMap(({ op }) => (op.k === 'text' ? [op.text] : []));
const latin1 = (b: Uint8Array): string => Array.from(b, (c) => String.fromCharCode(c)).join('');

describe('amount in words', () => {
  it.each([
    [0n, 'Zero and 00/100'],
    [5n, 'Zero and 05/100'],
    [100n, 'One and 00/100'],
    [1500n, 'Fifteen and 00/100'],
    [2100n, 'Twenty-one and 00/100'],
    [10000n, 'One hundred and 00/100'],
    [10100n, 'One hundred one and 00/100'],
    [99999n, 'Nine hundred ninety-nine and 99/100'],
    [100000n, 'One thousand and 00/100'],
    [104917n, 'One thousand forty-nine and 17/100'],
    [1234567n, 'Twelve thousand three hundred forty-five and 67/100'],
    [9999999n, 'Ninety-nine thousand nine hundred ninety-nine and 99/100'],
    [10000000n, 'One hundred thousand and 00/100'],
    [100000000n, 'One million and 00/100'],
  ])('%s cents -> %s', (c, words) => {
    expect(amountInWords(c)).toBe(words);
  });
  it('the number box uses the same cents', () => {
    expect(amountForBox(104917n)).toBe('$**1,049.17');
    expect(amountForBox(5n)).toBe('$**0.05');
    expect(amountForBox(10000000n)).toBe('$**100,000.00');
  });
  it('refuses negative amounts', () => {
    expect(() => amountInWords(-1n)).toThrow();
  });
});

describe('text', () => {
  it('uses Adobe Helvetica widths', () => {
    expect(textWidth('0', 1000)).toBe(556);
    expect(textWidth('A', 1000, true)).toBe(722);
    expect(textWidth('Hello', 10)).toBeCloseTo((722 + 556 + 222 + 222 + 556) / 100, 6);
  });
  it('maps Latin text to WinAnsi and flags what cannot print', () => {
    expect(encode('José – “ok” €')).toEqual([0x4a, 0x6f, 0x73, 0xe9, 0x20, 0x96, 0x20, 0x93, 0x6f, 0x6b, 0x94, 0x20, 0x80]);
    expect(unprintable('Nguyễn 王')).toEqual(['ễ', '王']);
    expect(encode('王')).toEqual([0x3f]);
  });
  it('wraps to a width', () => {
    const lines = wrap('one two three four five six seven', 10, textWidth('one two three', 10));
    expect(lines).toEqual(['one two three', 'four five six', 'seven']);
  });
});

describe('flip: the back lands behind the front', () => {
  it('long edge: a back point at (x, y) sits behind (W - x, y)', () => {
    const m = backPageMatrix('long');
    expect(apply(m, 100, 50)).toEqual([100, 50]);
    // Every back alignment mark, as printed on page 2, sits behind its front mark.
    const marks = flatten(alignmentBack()).filter(({ op }) => op.k === 'rect');
    marks.forEach(({ op }, i) => {
      if (op.k !== 'rect') return;
      const [x, y] = apply(m, op.x + op.w / 2, op.y + op.h / 2);
      const [fx, fy] = ALIGN_POINTS[i]!;
      expect([PAGE_W - x, y]).toEqual([fx, fy]);
    });
  });
  it('short edge: page 2 is turned 180 degrees, so a point at (x, y) on page 2 sits behind (x, H - y)', () => {
    const m = backPageMatrix('short');
    const marks = flatten(alignmentBack()).filter(({ op }) => op.k === 'rect');
    marks.forEach(({ op }, i) => {
      if (op.k !== 'rect') return;
      const [x, y] = apply(m, op.x + op.w / 2, op.y + op.h / 2);
      const [fx, fy] = ALIGN_POINTS[i]!;
      expect(x).toBeCloseTo(fx, 9);
      expect(PAGE_H - y).toBeCloseTo(fy, 9);
    });
  });
  it('the nudge moves page 2 by millimetres, as seen on page 2', () => {
    expect(apply(backPageMatrix('long', { x: 2, y: -1 }), 0, 0)).toEqual([2 * MM, -1 * MM]);
    const [x, y] = apply(backPageMatrix('short', { x: 2, y: 0 }), 0, 0);
    expect([x, y]).toEqual([PAGE_W + 2 * MM, PAGE_H]);
  });
  it('the endorsement strip is behind the trailing (left, seen from the front) edge, within 1.5 in', () => {
    for (const flip of ['long', 'short'] as const) {
      const m = backPageMatrix(flip);
      const pts = flatten(checkBack({ void: false })).flatMap(({ op, m: om }) => {
        if (op.k !== 'line') return [];
        const full = compose(om, m);
        return [apply(full, op.x1, op.y1), apply(full, op.x2, op.y2)];
      });
      // Back point (page 2) -> the front point it sits behind.
      const behind = pts.map(([x, y]) => (flip === 'long' ? [PAGE_W - x, y] : [x, PAGE_H - y]) as [number, number]);
      for (const [fx, fy] of behind) {
        expect(fx).toBeGreaterThanOrEqual(-1e-9);
        expect(fx).toBeLessThanOrEqual(ENDORSE_W + 1e-9); // within 1.5 in of the trailing edge
        expect(fy).toBeGreaterThanOrEqual(-1e-9);
        expect(fy).toBeLessThanOrEqual(CHECK_H + 1e-9); // on the check, not the stub
      }
    }
  });
  it('the endorsement text reads with the trailing edge at the top', () => {
    const strip = flatten(checkBack({ void: false })).find(({ op }) => op.k === 'text' && op.text === 'ENDORSE HERE')!;
    // Glyph "up" in the strip is -v; on the long-edge page it must point to +x (the trailing edge side).
    const [ux, uy] = [strip.m[2] * -1, strip.m[3] * -1];
    expect([ux, uy]).toEqual([1, -0]);
  });
});

describe('check layout', () => {
  const front = checkFront(SAMPLE_CHECK, null);
  it('the words line and the number box come from the same cents', () => {
    const t = texts(front);
    expect(t).toContain('$**1,049.17');
    expect(t.some((s) => s.startsWith('One thousand forty-nine and 17/100 *'))).toBe(true);
  });
  it('no tax year, disclaimer or bank numbers as text on the check face; only the MICR line is in its band', () => {
    const t = texts(front).join(' ');
    expect(t).not.toMatch(/Tax year|Estimates only|routing|account/i);
    expect(t).not.toContain(SAMPLE_CHECK.routing);
    expect(t).not.toContain(SAMPLE_CHECK.account);
    for (const { op, m } of flatten(front)) {
      if (op.k === 'line' && op.dash) continue; // the cut line is the band's lower edge
      if (op.k === 'path') continue; // the MICR line (checked below)
      const ys = op.k === 'line' ? [op.y1, op.y2] : op.k === 'text' ? [op.y] : op.k === 'rect' || op.k === 'image' ? [op.y, op.y + op.h] : [];
      for (const y of ys) expect(apply(m, 0, y)[1]).toBeLessThan(CHECK_H - MICR_BAND);
    }
  });
  it('blank fields print as lines; a blank amount leaves the box and words line empty', () => {
    const blank = checkFront({ payerName: '', payerAddress: [], checkNo: '', date: '', payee: '', amount: null, memo: '', void: false, bankName: '', routing: '', account: '' }, null);
    const t = texts(blank);
    expect(t.filter((s) => s.includes('$**'))).toEqual([]);
    expect(t).toContain('$');
    expect(t).toContain('PAY TO THE');
    expect(t).not.toContain('VOID');
  });
  it('VOID prints on the front and the back, in outline letters', () => {
    const v = { ...SAMPLE_CHECK, void: true };
    for (const ops of [checkFront(v, null), checkBack(v)]) {
      const mark = flatten(ops).find(({ op }) => op.k === 'text' && op.text === 'VOID');
      expect(mark?.op.k === 'text' && mark.op.outline).toBe(true);
    }
    expect(texts(checkBack({ void: false }))).not.toContain('VOID');
  });
  it('the signature keeps its shape and stays in its box above the line', () => {
    for (const [w, h] of [[900, 300], [300, 300], [1000, 100]] as const) {
      const p = signaturePlacement(w, h);
      expect(p.w / p.h).toBeCloseTo(w / h, 9);
      expect(p.x).toBeGreaterThanOrEqual(SIG_BOX.x - 1e-9);
      expect(p.x + p.w).toBeLessThanOrEqual(SIG_BOX.x + SIG_BOX.w + 1e-9);
      expect(p.y + p.h).toBeCloseTo(SIG_BOX.y + SIG_BOX.h, 9);
    }
    expect(flatten(checkFront(SAMPLE_CHECK, { width: 300, height: 90 })).some(({ op }) => op.k === 'image')).toBe(true);
    expect(flatten(checkFront(SAMPLE_CHECK, null)).some(({ op }) => op.k === 'image')).toBe(false);
  });
  it('the back is never pre-signed: no image and no name on it', () => {
    const back = checkBack({ void: false });
    expect(flatten(back).some(({ op }) => op.k === 'image')).toBe(false);
    expect(texts(back).join(' ')).not.toContain(SAMPLE_CHECK.payee);
  });
});

describe('stub layout', () => {
  it('both copies carry the tax year and the disclaimer', () => {
    for (const copy of ['employee', 'employer'] as const) {
      const t = texts(stub(SAMPLE_STUB, CHECK_H, copy).ops);
      expect(t).toContain('Tax year 2026');
      expect(t.some((s) => s.startsWith(DISCLAIMER) && s.endsWith('Tax year 2026.'))).toBe(true);
    }
  });
  it('assumptions that do not fit continue on the back of that stub', () => {
    const many = { ...SAMPLE_STUB, assumptions: Array.from({ length: 20 }, (_, i) => `Assumption number ${i + 1}.`) };
    const s = stub(many, CHECK_H, 'employee');
    expect(s.overflow.length).toBeGreaterThan(0);
    const front = texts(s.ops).filter((t) => t.startsWith('- Assumption'));
    expect(front.length + s.overflow.length).toBe(20);
    expect(texts(s.ops)).toContain('Continued on the back of this stub.');
    const pages = fullPages(SAMPLE_CHECK, many, null, { flip: 'long', nudge: { x: 0, y: 0 } });
    expect(texts(pages[1]!)).toContain(s.overflow[0]);
  });
  it('a tall stub never writes over the disclaimer line', () => {
    const row = (label: string): { label: string; amount: string } => ({ label, amount: '$1.00' });
    // Most rows possible: 3 federal + Additional Medicare + 5 New York (State, NYC, Yonkers, PFL, DBL); 5 deductions.
    // Earnings: 6 rows (regular, overtime, spread of hours, service charges, both kinds of tips).
    for (const [nTaxes, nDed] of [[7, 1], [7, 5], [9, 0], [9, 3], [9, 5]] as const) {
      const tall = {
        ...SAMPLE_STUB,
        earnings: Array.from({ length: 6 }, (_, i) => row(`Earning ${i}`)),
        taxes: Array.from({ length: nTaxes }, (_, i) => row(`Tax ${i}`)),
        deductions: Array.from({ length: nDed }, (_, i) => row(`Deduction ${i}`)),
        notes: ['Note one.', 'Note two.'],
        assumptions: Array.from({ length: 6 }, (_, i) => `Assumption number ${i + 1}.`),
      };
      const s = stub(tall, CHECK_H, 'employee');
      const t = s.ops.filter((o): o is Extract<Op, { k: 'text' }> => o.k === 'text');
      const disc = t.find((o) => o.text.includes(DISCLAIMER))!;
      for (const o of t) if (o !== disc && o.y > CHECK_H) expect(o.y, o.text).toBeLessThanOrEqual(disc.y - 6);
      const front = t.filter((o) => o.text.startsWith('- Assumption') || o.text.startsWith('Note ')).length;
      expect(front + s.overflow.length).toBe(8);
      if (s.overflow.length > 0) expect(t.some((o) => /on the back of this stub|see the back/.test(o.text))).toBe(true);
      expect(textWidth(disc.text, disc.size)).toBeLessThanOrEqual(PAGE_W - 0.8 * IN);
    }
  });
});

describe('PDF writer', () => {
  const sig = sampleSignature();
  const img = { width: sig.width, height: sig.height, rgb: sig.rgb, alpha: sig.alpha, filter: 'none' as const };
  const pdf = latin1(toPdf(fullPages(SAMPLE_CHECK, SAMPLE_STUB, sig, { flip: 'long', nudge: { x: 0, y: 0 } }), 'Pay stub and check', img));

  it('is a valid PDF 1.4 with two US Letter pages', () => {
    expect(pdf.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdf).toContain('/Type /Pages /Kids [8 0 R 10 0 R] /Count 2');
    expect(pdf.match(/\/MediaBox \[0 0 612 792\]/g)).toHaveLength(2);
  });
  it('every xref offset points at its object', () => {
    const start = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    const table = pdf.slice(start).split('\n');
    const count = Number(table[1]!.split(' ')[1]);
    for (let id = 1; id < count; id++) {
      const off = Number(table[2 + id]!.slice(0, 10));
      expect(pdf.slice(off, off + `${id} 0 obj`.length)).toBe(`${id} 0 obj`);
    }
  });
  it('stream lengths are right', () => {
    for (const m of pdf.matchAll(/\/Length (\d+) >>\nstream\n/g)) {
      const s = m.index! + m[0].length;
      expect(pdf.slice(s + Number(m[1]), s + Number(m[1]) + 10)).toBe('\nendstream');
    }
  });
  it('the image has an alpha mask; text is hex-encoded; no names in the metadata', () => {
    expect(pdf).toContain('/Subtype /Image /Width 300 /Height 90 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask 7 0 R');
    expect(pdf).toContain('/Im1 Do');
    expect(pdf).not.toContain(SAMPLE_CHECK.payee); // text is in hex strings, never plain
    expect(pdf).toMatch(/\/Info 5 0 R/);
    expect(/5 0 obj\n<< \/Title <([0-9a-f]+)> \/Creator \(freechecque.com\) >>/.exec(pdf)?.[1]).toBe(Buffer.from('Pay stub and check', 'latin1').toString('hex'));
  });
  it('without a signature there is no image object', () => {
    const p = latin1(toPdf(checkPages(SAMPLE_CHECK, null, { flip: 'short', nudge: { x: 0, y: 0 } }), 'Check'));
    expect(p).not.toContain('/XObject');
    expect(p).toContain('/Kids [6 0 R 8 0 R] /Count 2');
  });
  it('builds the alignment test', () => {
    const p = alignmentPages({ flip: 'long', nudge: { x: 0, y: 0 } });
    expect(p).toHaveLength(2);
    expect(texts(p[0]!)).toContain('Alignment test: FRONT (page 1)');
  });
});

describe('quick check fields', () => {
  const blank: CheckValues = { payerName: '', payerAddress: '', payee: '', amount: '', date: '', memo: '', checkNo: '', void: false, bankName: '', routing: '', account: '', flip: '', nudgeX: '', nudgeY: '' };
  it('works with nothing filled in', () => {
    const r = parseCheck(blank);
    expect(r.ok && r.value).toEqual({ check: { payerName: '', payerAddress: [], checkNo: '', date: '', payee: '', amount: null, memo: '', void: false, bankName: '', routing: '', account: '' }, flip: 'long', nudge: { x: 0, y: 0 }, warnings: [] });
  });
  it('reads amounts, dates and nudges; rejects impossible values', () => {
    const r = parseCheck({ ...blank, amount: '$1,049.17', date: '2026-10-09', flip: 'short', nudgeX: '1.5', nudgeY: '-2' });
    expect(r.ok && [r.value.check.amount, r.value.check.date, r.value.flip, r.value.nudge]).toEqual([104917n, '10/09/2026', 'short', { x: 1.5, y: -2 }]);
    const bad = parseCheck({ ...blank, amount: '-5', date: '2026-13-01', nudgeX: '11', nudgeY: 'a' });
    expect(!bad.ok && bad.errors.map((e) => e.field)).toEqual(['chk-amount', 'chk-date', 'nudge-x', 'nudge-y']);
  });
  it('address lines and dates for the check', () => {
    expect(addressLines('100 Example St, Anytown, FL 33000')).toEqual(['100 Example St', 'Anytown, FL 33000']);
    expect(addressLines('100 Example St\nSuite 2\nAnytown, FL\nextra')).toEqual(['100 Example St', 'Suite 2', 'Anytown, FL']);
    expect(checkDate('2026-01-05')).toBe('01/05/2026');
  });
});

describe('stub data: New York', () => {
  it('lists each New York line, counts it in total taxes and notes the tip credit', () => {
    const v: FormValues = {
      employerName: '', employerAddress: '', employeeName: '', state: 'NY', frequency: 'weekly', periodStart: '', periodEnd: '', payDate: '2026-06-10',
      payType: 'tipped', rate: '11.35', weeks: [{ end: '2026-06-05', hours: '40', daily: '', cashTips: '400', cardTips: '', service: '' }],
      cardTipsPaidAtShift: false, filingStatus: 'single_mfs', step2: false, step3: '', step4a: '', step4b: '', step4c: '', exempt: false, ytd: '0', deductions: [],
      ny: { region: 'nyc', job: 'food-service', residence: 'nyc', worksInYonkers: false, status: 'single', allowNys: '0', allowNyc: '0', extraNys: '', extraNyc: '', extraYonkers: '', pfl: true, dbl: true },
    };
    const parsed = parseForm(v, states, 2026);
    if (!parsed.ok) throw new Error('fixture form invalid');
    const r = paycheck(parsed.value.input, federal, tipped);
    const s = stubData(r, parsed.value, '');
    expect(s.taxes.map((t) => t.label)).toEqual(['Federal income tax', 'Social Security', 'Medicare', 'New York State income tax', 'New York City income tax', 'NY Paid Family Leave', 'NY disability (DBL)']);
    expect(s.taxes.slice(3).map((t) => t.amount)).toEqual(['$35.28', '$26.55', '$3.69', '$0.60']);
    // 40 h x 5.65 = 226.00
    expect(s.notes).toContain('Tip credit claimed: $226.00.');
    const t = r.taxesWithheld;
    expect(s.totalTaxes).toBe(usd(t.federalIncomeTax + t.socialSecurity + t.medicare + d('35.28') + d('26.55') + d('3.69') + d('0.60')));
    expect(s.net).toBe(usd(r.netPay));
  });
});

describe('stub data from a real calculation', () => {
  const v: FormValues = {
    employerName: 'Sample Bistro LLC',
    employerAddress: '100 Example Street\nAnytown, FL 33000',
    employeeName: 'Alex Sample',
    state: 'FL',
    frequency: 'biweekly',
    periodStart: '2026-10-03',
    periodEnd: '2026-10-16',
    payDate: '2026-10-21',
    payType: 'tipped',
    rate: '11.98',
    weeks: [
      { end: '2026-10-09', hours: '40', daily: '', cashTips: '150', cardTips: '200', service: '' },
      { end: '2026-10-16', hours: '38.5', daily: '', cashTips: '120', cardTips: '180', service: '' },
    ],
    cardTipsPaidAtShift: false,
    filingStatus: 'single_mfs',
    step2: false,
    step3: '',
    step4a: '',
    step4b: '',
    step4c: '',
    exempt: false,
    ytd: '12500',
    deductions: [{ label: 'Uniform', amount: '20' }],
  };
  const parsed = parseForm(v, states, 2026);
  if (!parsed.ok) throw new Error('fixture form invalid');
  const r = paycheck(parsed.value.input, federal, tipped);
  const s = stubData(r, parsed.value, '1001');
  const c = checkFromPay(r, parsed.value, { checkNo: '1001', void: false, bankName: '', routing: '', account: '' });

  it('the check amount is the net pay on the stub', () => {
    expect(c.amount).toBe(r.netPay);
    expect(amountForBox(c.amount!).replace('$**', '$')).toBe(s.net);
    expect(c.date).toBe('10/21/2026');
    expect(c.memo).toBe('Pay period Oct 3, 2026 - Oct 16, 2026');
    expect(c.payerAddress).toEqual(['100 Example Street', 'Anytown, FL 33000']);
  });
  it('lists taxes, the state line, deductions and YTD', () => {
    expect(s.taxes.map((t) => t.label)).toEqual(['Federal income tax', 'Social Security', 'Medicare', 'Florida state income tax']);
    expect(s.deductions).toEqual([{ label: 'Uniform', amount: '$20.00' }]);
    expect(s.notes[0]).toMatch(/^Year-to-date gross after this check: \$/);
    expect(s.earnings[0]).toMatchObject({ label: 'Regular pay', hours: '78.5' });
    expect(s.assumptions).toEqual([]);
  });
  it('with no state the stub says state taxes are not calculated', () => {
    const p2 = parseForm({ ...v, state: '' }, states, 2026);
    if (!p2.ok) throw new Error('invalid');
    const s2 = stubData(paycheck(p2.value.input, federal, tipped), p2.value, '');
    expect(s2.taxes.at(-1)).toEqual({ label: 'State taxes', amount: 'not calculated' });
    expect(s2.assumptions[0]).toMatch(/^No state chosen/);
  });
  it('the full PDF builds from it', () => {
    const pages: Page[] = fullPages(c, s, null, { flip: 'long', nudge: { x: 0, y: 0 } });
    expect(texts(pages[0]!)).toContain(s.net);
    expect(IN).toBe(72);
  });
});

describe('MICR line (bank numbers)', () => {
  const pathPts = (d: { d: unknown[] }): [number, number][] =>
    (d.d as (string | number)[][]).filter((sg) => sg[0] !== 'Z').flatMap((sg) => {
      const v = sg.slice(1) as number[];
      const out: [number, number][] = [];
      for (let i = 0; i < v.length; i += 2) out.push([v[i]!, v[i + 1]!]);
      return out;
    });

  it('character sizes match AusPayNet Table 1 (height, width in inches)', () => {
    const table: Record<MicrChar, [number, number]> = {
      '0': [0.091, 0.117], '1': [0.052, 0.117], '2': [0.052, 0.117], '3': [0.065, 0.117], '4': [0.078, 0.117],
      '5': [0.065, 0.117], '6': [0.078, 0.117], '7': [0.065, 0.117], '8': [0.091, 0.117], '9': [0.078, 0.117],
      [TRANSIT]: [0.091, 0.117], [AMOUNT]: [0.091, 0.117], [ON_US]: [0.091, 0.091], [DASH]: [0.091, 0.052],
    } as Record<MicrChar, [number, number]>;
    for (const ch of Object.keys(GLYPHS) as MicrChar[]) {
      const [w, h] = glyphSize(ch);
      expect([ch, Math.round(w * 10000), Math.round(h * 10000)]).toEqual([ch, Math.round(table[ch][0] * 10000), Math.round(table[ch][1] * 10000)]);
    }
  });
  it('fields sit at the X9 positions; the amount field (1-12) stays blank', () => {
    const m = micrLine('501234566', '0012-3456789', '1001')!;
    for (let p = 1; p <= 13; p++) expect(m.has(p)).toBe(false);
    expect(m.get(14)).toBe(ON_US);
    expect([...Array(12)].map((_, i) => m.get(15 + i)).reverse().join('')).toBe('0012D3456789');
    expect(m.get(27)).toBeUndefined();
    expect(m.get(33)).toBe(TRANSIT);
    expect(m.get(43)).toBe(TRANSIT);
    expect([...Array(9)].map((_, i) => m.get(42 - i)).join('')).toBe('501234566');
    expect(m.has(44)).toBe(false);
    expect([45, 46, 47, 48, 49, 50].map((p) => m.get(p))).toEqual([ON_US, '1', '0', '0', '1', ON_US]);
  });
  it('no serial in the line unless the check number is digits; nothing without both bank numbers', () => {
    expect(Math.max(...micrLine('501234566', '12345', 'A-7')!.keys())).toBe(43);
    expect(micrLine('', '12345', '1')).toBeNull();
    expect(micrLine('501234566', '', '1')).toBeNull();
    expect(micrLine('50123456', '12345', '1')).toBeNull();
    expect(micrLine('501234566', '-12', '1')).toBeNull();
    expect(micrLine('501234566', '1'.repeat(18), '1')).toBeNull();
  });
  it('is drawn inside the print band, 5/16 in from the right edge, 1/8 in pitch', () => {
    const path = flatten(checkFront(SAMPLE_CHECK, null)).filter(({ op }) => op.k === 'path');
    expect(path).toHaveLength(1);
    const pts = pathPts(path[0]!.op as { d: unknown[] });
    const ys = pts.map((p) => p[1]);
    const xs = pts.map((p) => p[0]);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(CHECK_H - BAND_TOP);
    expect(Math.max(...ys)).toBeLessThanOrEqual(CHECK_H - BAND_BOTTOM);
    // rightmost character is the On-Us symbol at position 14
    expect(Math.max(...xs)).toBeCloseTo(PAGE_W - POS1_FROM_RIGHT - 13 * PITCH, 6);
    expect(Math.min(...xs)).toBeGreaterThan(IN / 8);
    // one character alone: its right edge is exactly on its position
    const one = pathPts(micrPath(new Map([[1, '0']]), PAGE_W, CHECK_H));
    expect(Math.max(...one.map((p) => p[0]))).toBeCloseTo(PAGE_W - POS1_FROM_RIGHT, 6);
  });
  it('no bank numbers: no MICR line and the band stays empty', () => {
    for (const c of [SAMPLE_CHECK_NO_BANK, { ...SAMPLE_CHECK, account: '' }]) {
      expect(flatten(checkFront(c, null)).some(({ op }) => op.k === 'path')).toBe(false);
    }
  });
  it('check digit (weights 3, 7, 1)', () => {
    expect(routingChecksumOk('501234566')).toBe(true);
    expect(routingChecksumOk('501234567')).toBe(false);
    expect(routingChecksumOk('12345678')).toBe(false);
  });
  it('the bank fields: spaces ignored, impossible values rejected, warnings never block', () => {
    const base: CheckValues = { payerName: '', payerAddress: '', payee: '', amount: '', date: '', memo: '', checkNo: '', void: false, bankName: '', routing: '', account: '', flip: '', nudgeX: '', nudgeY: '' };
    const ok = parseCheck({ ...base, bankName: ' Sample Bank ', routing: '5012 3456 6', account: ' 0012-3456789 ', checkNo: '1001' });
    expect(ok.ok && [ok.value.check.bankName, ok.value.check.routing, ok.value.check.account, ok.value.warnings]).toEqual(['Sample Bank', '501234566', '0012-3456789', []]);
    const bad = parseCheck({ ...base, routing: '12345', account: '12a45' });
    expect(!bad.ok && bad.errors.map((e) => e.field)).toEqual(['chk-routing', 'chk-account']);
    const warn = parseCheck({ ...base, routing: '501234567', account: '123', checkNo: 'A-7' });
    expect(warn.ok && warn.value.warnings).toEqual([BANK_WARNING.checksum, BANK_WARNING.serial]);
    const one = parseCheck({ ...base, account: '123' });
    expect(one.ok && one.value.warnings).toEqual([BANK_WARNING.onlyOne]);
  });
  it('the PDF never holds the bank numbers as text, only as filled shapes', () => {
    const pdf = latin1(toPdf(checkPages(SAMPLE_CHECK, null, { flip: 'long', nudge: { x: 0, y: 0 } }), 'Check'));
    const hexOf = (v: string): string => Buffer.from(v, 'latin1').toString('hex');
    for (const v of [SAMPLE_CHECK.routing, SAMPLE_CHECK.account, '3456789', '501234']) {
      expect(pdf).not.toContain(v);
      expect(pdf).not.toContain(hexOf(v));
    }
    expect(pdf).toContain(' f* Q');
    expect(/5 0 obj\n<< \/Title <([0-9a-f]+)> /.exec(pdf)?.[1]).toBe(hexOf('Check'));
  });
});
