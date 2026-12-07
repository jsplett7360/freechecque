# Item 3 plan — PDF pay stubs + check, no required fields

Status: APPROVED (2026-12-07, owner: "Approve plan", including the Helvetica widths from PDF.js) and BUILT
on backup/item-3. Waiting for the owner's real two-sided print test. Baseline: main af83e19, 85 tests pass.

Changes from the plan while building: a blank workweek date uses the period end first (then the pay date,
then the highest-minimum-wage period); the bundle grew more than estimated (JS 58.8 KB -> 82.8 KB, 27.5 KB
gzipped, about +9 KB gzipped); the stub shows deductions in their own small table under the taxes; the
filing status list starts with "No W-4 given" so the Pub. 15 default is listed, and year-to-date wages
start blank (listed) instead of a pre-filled 0. CSP: unchanged.

Owner answers (2026-12-07): checks print on **plain or blank paper only**; the back has the **employee
endorsement area only**; the check sits at the **top** of the sheet.

## Sources relied on

- IRS Pub. 15 (2026), section 9: a new employee with no Form W-4 is treated as if they "checked the box
  for Single or Married filing separately in Step 1(c)" and "made no entries in Step 2, Step 3, or Step
  4" (irs.gov/publications/p15; same rule in Pub. 15-T, section 2).
- 12 CFR 229.35(a) (Reg CC, current): banks indorse paper checks per ANS X9.100-111 (a paid standard).
  Commentary 229.35(a) note 8: non-bank indorsers should stay "clear of the area ... reserved for the
  depositary bank indorsement".
- 12 CFR 229 Appendix D (2011 CFR, govinfo; now [Reserved] and moved into X9.100-111): "The trailing
  edge is defined as the left side of the check looking at it from the front." The depositary bank's
  routing number sits "3.0 inches from the leading edge ... to 1.5 inches from the trailing edge";
  indorsements are "printed in black ink". So the payee area is the 1.5 in strip at the trailing edge.
- California SAM 8034.2 (state agency guidance, same convention): "The payee endorsement area is located
  on the trailing edge of the back of the check."

## A. No required fields: defaults table

Nothing blocks Calculate or any PDF button. Impossible values are still rejected with a plain message
(negative amounts, text in number boxes, more than 168 hours, end before start, dates outside 2026).
Every default that is used is added to an **Assumptions** list shown on screen under the results and
printed on each stub. Nothing is assumed silently.

| Field left blank | What happens | Assumption line (when used) |
| --- | --- | --- |
| Restaurant name, address, employee name | Printed as a blank writing line | none (blank line is visible) |
| State | Federal rules only ($7.25, $5.12 max tip credit, federal overtime) | "No state chosen: state taxes not calculated; federal wage rules only." |
| How often you pay | Biweekly (most common US pay frequency; already the form's starting value) | "Pay frequency not chosen: biweekly used for withholding." |
| Period start / end | Blank lines on the stub | none |
| Pay date | Blank line on stub and check; 2026 tables used | "No pay date: 2026 tax tables used." |
| Workweek last day | Pay date if given, else the date in 2026 with the highest state minimum wage (FL: Sep 30 on) | "Workweek dates not given: the highest 2026 minimum wage for the state was used." |
| Hourly cash wage | $0; minimum-wage make-up pay is added by the existing engine | "Hourly wage blank: counted as $0; make-up pay to minimum wage added." |
| Hours, tips, service charges | 0 | none (shown as 0) |
| Filing status | Single or Married filing separately, Steps 2-4 as typed (none = no entries), per Pub. 15 | "No filing status: Single or Married filing separately (IRS rule when there is no Form W-4)." |
| Year-to-date wages | $0 | "Year-to-date wages blank: $0 used (Social Security cap and Additional Medicare assume no earlier pay this year)." |
| Deduction rows | Empty rows ignored; a label with no amount counts $0, an amount with no label prints "Deduction N" | "Deduction N has no label." |
| Quick check payee / amount / date / memo / check no. | Printed as blank lines (amount box and words line blank, to fill by hand) | none |

Engine: no change except allowing a $0 cash rate (the form stops requiring "more than 0"). The form layer
supplies workweek dates and the default status; the engine still needs explicit inputs.

## B. PDF approach: hand-written writer (recommended)

| Option | Size added | License | Supply chain |
| --- | --- | --- | --- |
| **Hand-written PDF 1.4 writer** (text, lines, boxes, one image, 2 standard fonts) | ~12 KB min / ~5 KB gz | ours | zero new packages |
| pdf-lib 1.17.1 | ~250 KB min / ~90 KB gz (+ pako, tslib, standard-fonts, upng) | MIT | 5 packages; last release 2021 |
| jsPDF 3.x | ~350 KB min / ~110 KB gz (+ fflate; optional html2canvas, dompurify) | MIT | larger surface, past advisories |

Writer details: Helvetica and Helvetica-Bold (built into every PDF reader, nothing embedded),
WinAnsi encoding. Characters outside it (e.g. Chinese) print as "?" and the page says which field. Text
widths for right-aligned amounts and line wrapping come from Adobe's Helvetica metrics.
**Needs your OK:** I copy the two width tables (~450 numbers, with Adobe's notice) from the Adobe
Core 14 AFM data as published in Mozilla PDF.js `src/core/metrics.js` (Apache-2.0), read from GitHub,
into `src/pdf/metrics.ts`. Nothing is installed.
Signature image: decoded in the page with `createImageBitmap(file)`, scaled on an in-memory canvas,
stored in the PDF as RGB + alpha mask, compressed with the browser's built-in `CompressionStream`
(raw fallback). Output: a Blob, downloaded with `<a download>`. PDF metadata has no names. File names
have no names either: `freechecque-2026-10-09.pdf`, `freechecque-check.pdf`, `freechecque-alignment-test.pdf`.

**CSP: no change planned.** `createImageBitmap` needs no `img-src blob:`, and a download is not
restricted by CSP. If testing shows a browser needs more, I widen only `img-src` to `'self' blob:`
and explain why in `_headers` and here.

## C. Layouts (US Letter 8.5 x 11 in, portrait; inches from the top-left corner)

**Page 1, front**
- Check, y 0-3.5 (8.5 x 3.5 in, standard business voucher size). A dashed cut line at y 3.5.
  - Payer name (bold 11 pt) and address (9 pt) at x 0.4, y 0.35.
  - "No." + check number, top right (x 6.6, y 0.35). Date line x 6.0-8.1, y 0.95, MM/DD/YYYY.
  - "PAY TO THE ORDER OF" x 0.4, y 1.45; payee line to x 6.3; amount box x 6.5-8.1, y 1.25-1.6, "$**1,049.17".
  - Words line x 0.4-7.4, y 1.95, "One thousand forty-nine and 17/100****" + "DOLLARS".
  - Memo line x 0.4-4.2, y 2.7. Signature line x 4.8-8.1, y 2.7, "Authorized signature" under it.
    Uploaded signature: fit inside 3.2 x 0.6 in above the line, aspect ratio kept, never stretched.
  - Bottom 0.625 in (y 2.875-3.5, the MICR clear band) left empty. No MICR, no bank numbers.
    (Changed 2026-12-07 by the owner: optional MICR line, see PLAN-ITEM-3B.md.)
  - VOID (option): "VOID" in 120 pt outline letters, light gray, centered on the check front and back.
    Outline only, so the writing underneath stays readable.
- Employee stub, y 3.5-7.25; employer copy, y 7.25-11, with a cut line between them. Each stub: title,
  employer, employee, period, pay date, check no.; Earnings (hours, rate, amount: regular, overtime,
  make-up pay, service charges, tips paid on this check, tips already received [reported only]);
  Taxes; Deductions; Gross / Taxes / Deductions / **Net pay**; YTD gross after this check; the
  Assumptions list; the disclaimer and "Tax year 2026" on every stub. Nothing from the stub goes on the
  check face. If the assumptions do not fit, they continue on the back of that stub (page 2) and the
  front says "Assumptions continue on the back".

**Page 2, back.** Behind the check: the employee endorsement strip, 1.5 in wide, at the check's trailing
edge (the left edge as seen from the front). "ENDORSE HERE", an X and three lines, then "DO NOT WRITE,
STAMP, OR SIGN BELOW THIS LINE / RESERVED FOR FINANCIAL INSTITUTION USE". The text runs along the strip
and reads with the trailing edge at the top (the usual way a check back is read). Never pre-signed.
Behind each stub: blank, or the assumptions continued.

**Check-only PDF:** the same check front and back, with the rest of the sheet blank.
**Alignment test PDF:** crosshairs at 5 points of the check area on page 1 and the matching points on
page 2, "FRONT" / "BACK" labels, and a 2 x 1 in box to check 100% scale. Hold the printed sheet to a
light: the marks should overlap.

## D. Flip logic

Page coordinates are in inches (W 8.5, H 11). A point (x, y) on the back lies behind this point on
the front:
- **Long edge (default):** front (8.5 - x, y). The check back stays at y 0-3.5; the trailing-edge
  strip is at x 7.0-8.5 on page 2.
- **Short edge:** front (x, 11 - y). Page 2 is the long-edge page turned 180 degrees: check back at
  y 7.5-11, strip at x 0-1.5.
- Optional fine-tune: move the back left/right/up/down in mm (default 0, held in memory only), for
  printers that feed slightly off. The alignment test shows the amount needed.

On screen, a short "How to print" box: print at **100% / Actual size** (not "Fit"); two-sided,
choose "Flip on long edge" (or short edge, to match the setting chosen here); or print page 1, put the
sheet back in the tray as the alignment test shows, then print page 2. Do the alignment test on plain
paper first. Next to it, plainly: **"A check printed on plain paper, without the bank's numbers along
the bottom, may be refused by your bank and by mobile deposit. Ask your bank before you rely on it."**

## E. Quick check ("Print a check")

A section near the top of the page: Pay to, Amount, Date, Memo, Check no. (all optional), plus the
restaurant name/address (shared with the pay form), signature, VOID and flip choice, then a
**Download check PDF** button. It works with nothing filled in. After Calculate, "Use this pay in the
check" fills the payee, net pay, pay date and memo ("Pay period Oct 1-14, 2026"). Words always come from
the same cents value as the number. The results area gets **Download full PDF** (check + 2 stubs, 2 pages)
and **Download check only**.

Signature control: PNG or JPG, at most 5 MB, preview on an in-page canvas, **Remove** button. The note next
to it says: "Your signature stays on this device, in this page only. It is not saved, sent or uploaded;
reloading the page removes it." It is cleared by Remove, by Clear everything and by reload. It is never put
in a URL, storage or a log.

## F. Files

New: `src/pdf/writer.ts`, `metrics.ts`, `words.ts`, `flip.ts`, `check-layout.ts`, `stub-layout.ts`,
`alignment.ts`, `index.ts`; `src/ui/check.ts`; `scripts/render-layout.ts` (dev-only: draws the layout
as SVG into $TMPDIR for QA images and front/back overlays).
Changed: `src/ui/form.ts` (no required fields, defaults, assumptions), `results.ts`, `main.ts`,
`index.html`, `styles.css`, `scripts/check-bundle.ts` (also checks that no `<a href>` points off-site),
docs (QA checklist, DATA-UPDATE note on the Pub. 15 default), coordination files.

## G. Tests

- Amount in words: $0.00, $0.05, $1.00, $15, $21, $100, $101, $999.99, $1,000, $1,049.17, $12,345.67,
  $99,999.99, $100,000.00; the words always match the number.
- Defaults: a completely empty form parses OK and lists every assumption above. Each impossible value
  is still rejected. Pub. 15 status default. A blank rate gives minimum-wage make-up pay.
- Flip: corners and the strip map correctly for long and short edge, and with mm offsets.
- Writer: valid header, the xref offsets point at their objects, page count, MediaBox 612 x 792, string
  escaping, non-WinAnsi characters replaced, image object with alpha mask.
- Layout: the stub for the FL QA case shows net $1,049.17; the check face holds no tax year or
  disclaimer; VOID drawn on both sides when on; the signature box keeps its aspect ratio.
- Browser QA at 375 px and desktop: every button works with an empty form; render each PDF page to an
  image; overlay front and back for both flips; Network shows no requests, storage stays empty.
  Then **one real two-sided print test by you**.

## H. Risks

- Printers shift by 1-3 mm and some scale by default: the 100% note, alignment test and mm fine-tune
  cover this.
- Defaults can hide a mistake (e.g. a forgotten state): every default used is listed on screen and on
  the stub, and with no state the stub says "state taxes not calculated".
- Bank acceptance of plain-paper checks: stated plainly on screen; no MICR, by the owner's decision.
- Non-Latin names cannot print with the built-in fonts: the page says which field.

Estimate: L. Deploy: none. Work goes to `backup/item-3`; I ask before main.
