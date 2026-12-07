/** Invented sample data for PDF tests and QA renders. No real people, businesses or pay. */
import type { RasterImage } from '../../src/pdf/draw.ts';
import type { CheckData, StubData } from '../../src/pdf/index.ts';

export const SAMPLE_CHECK: CheckData = {
  payerName: 'Sample Bistro LLC',
  payerAddress: ['100 Example Street', 'Anytown, FL 33000'],
  checkNo: '1001',
  date: '10/09/2026',
  payee: 'Alex Sample',
  amount: 104917n,
  memo: 'Pay period Sep 26 - Oct 9, 2026',
  void: false,
  bankName: 'Sample Community Bank, Anytown FL',
  // Invented numbers (the routing number passes the 3-7-1 check digit).
  routing: '501234566',
  account: '0012-3456789',
};

/** Same check with no bank details (no MICR line). */
export const SAMPLE_CHECK_NO_BANK: CheckData = { ...SAMPLE_CHECK, bankName: '', routing: '', account: '' };

export const SAMPLE_STUB: StubData = {
  taxYear: 2026,
  employerName: 'Sample Bistro LLC',
  employerAddress: '100 Example Street, Anytown, FL 33000',
  employeeName: 'Alex Sample',
  checkNo: '1001',
  periodStart: 'Sep 26, 2026',
  periodEnd: 'Oct 9, 2026',
  payDate: 'Oct 9, 2026',
  earnings: [
    { label: 'Regular pay', hours: '72', amount: '$790.56' },
    { label: 'Overtime pay', hours: '5', amount: '$97.40' },
    { label: 'Tip credit make-up', amount: '$26.64' },
    { label: 'Tips already received (cash)', amount: '$310.00' },
    { label: 'Card tips paid on this check', amount: '$402.00' },
  ],
  gross: '$1,626.60',
  taxes: [
    { label: 'Federal income tax', amount: '$91.00' },
    { label: 'Social Security', amount: '$100.85' },
    { label: 'Medicare', amount: '$23.59' },
    { label: 'Florida state income tax', amount: '$0.00' },
  ],
  deductions: [{ label: 'Uniform', amount: '$51.99' }],
  totalTaxes: '$215.44',
  net: '$1,049.17',
  notes: ['Year-to-date gross after this check: $21,626.60.'],
  assumptions: ['Year-to-date wages blank: $0 used (Social Security cap and Additional Medicare assume no earlier pay this year).'],
};

/** A made-up squiggle (not anyone's signature): dark ink on transparent. */
export function sampleSignature(width = 300, height = 90): RasterImage {
  const rgb = new Uint8Array(width * height * 3).fill(255);
  const alpha = new Uint8Array(width * height);
  for (let x = 10; x < width - 10; x++) {
    const y = Math.round(height / 2 + Math.sin(x / 11) * (height / 3) * Math.cos(x / 47));
    for (let dy = -2; dy <= 2; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= height) continue;
      const i = yy * width + x;
      alpha[i] = 255;
      rgb[i * 3] = 20;
      rgb[i * 3 + 1] = 30;
      rgb[i * 3 + 2] = 90;
    }
  }
  return { width, height, rgb, alpha };
}
