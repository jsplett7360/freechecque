# Item 3B plan: bank numbers (MICR line) on the check

Status: APPROVED (2026-12-07, owner: "Approve plan") and BUILT on backup/item-3; 145 tests pass.

Built as planned, plus: the account number is right-justified against the On-Us symbol at position 14
(the common US business-check layout; a bank's MICR spec sheet can differ, which the page cannot know);
spaces typed in bank numbers are ignored; a check number with letters is left out of the MICR line
(warning shown). QA sample: `node scripts/render-micr-sample.ts` (all 14 characters, 0.013 in grid).

## Why this is a change

The recorded decision was "NO MICR line and NO routing/account numbers" (BUILDER-PROMPTS Item 3 context,
ROADMAP open question "recommended: no", PLAN-ITEM-3 section on the check). On 2026-12-07 the owner asked for
the opposite: "an employer should be able to fill in their bank account and routing number and it should
display in the bottom". The owner chose to draw the bank font from public specs (no GPL or paid font).

## What the user sees

In "Print a check" (all optional, as before):
- Bank name (printed small under the payer block, as on normal checks). Optional.
- Routing number: exactly 9 digits. If it fails the standard check digit (weights 3, 7, 1), the page shows a
  warning "Check this routing number" but still makes the PDF (no required fields, no blocking).
- Account number: digits and dashes, up to 17 characters (fits the On-Us field).
- If routing AND account are filled in, the check gets a MICR line at the bottom. If either is blank, the
  bottom 5/8 in stays empty as today.
- The existing plain-paper warning is rewritten: a normal printer does not print magnetic ink; banks may
  refuse the check or charge a fee; some banks accept it. Plus: "Only use an account you may write checks on."

## MICR line (all measured from the check's bottom edge and right edge)

| Item | Value | Source |
| --- | --- | --- |
| Clear band | 0.625 in, from the bottom edge | ASC X9 TR 100-2013 (x9.org), "MICR clear band" |
| Print band | 0.250 in high, inside the clear band | X9 TR 100, "MICR print band" |
| Print band height above bottom | 3/16 in to 7/16 in | Payments Canada Std 006, 4.4 ("at least 3/16 in"; then 1/4 in); US X9.100-160-1 is paid |
| Character pitch | 0.125 in (8 per inch) | AusPayNet MICR Tech Specs 3.3.2, 2.1.3 |
| Position 1 | right edge 5/16 in from the check's right edge | Payments Canada Std 006, 4.4.1 ("5/16 in, plus or minus 1/16 in"); US vendor guides agree |
| Amount field, positions 1-12 | left BLANK (the bank encodes the amount) | X9 TR 100, "amount field" |
| On-Us field, positions 14-32 | account number, then the On-Us symbol | X9 TR 100, "On-Us field" |
| Routing field, positions 33-43 | transit symbol, 9 digits, transit symbol | X9 TR 100, "routing field" |
| Auxiliary On-Us, left of routing | On-Us symbol, check number, On-Us symbol (only if the check number is digits) | X9 TR 100, "auxiliary On-Us field", "consecutive number" |

Example (invented): `⑈001001⑈  ⑆123456780⑆ 12-3456-7⑈`

## Font: drawn, not a font file

- The 14 E-13B characters (0-9, transit, amount, on-us, dash) are drawn as filled outlines from the
  dimensioned drawings in AusPayNet "MICR Technical Specifications" v3.3.2, Appendix 1 (pages 54-56), on the
  0.013 in grid, character height 0.117 in, widths from Table 1 (page 14). Cross-checked against Payments
  Canada Standard 006, Appendix I. Corner radius 0.0065 in (0.013 in inside the zero), as stated.
- New `src/pdf/micr.ts`: glyph outlines as numbers in grid units + a "path" draw op (added to draw.ts,
  writer.ts and the QA SVG renderer). No font object in the PDF, so no text extraction of the numbers.
- I will send you an enlarged page of all 14 characters next to the spec drawings before building the rest.
- Not claimed: magnetic signal strength (needs MICR toner and a tester). The page says so.

## Privacy (PROJECT-CONTEXT: never store account or routing numbers)

- Values live only in the form fields and in memory while the PDF is made. Never in storage, URL, logs,
  file names or the PDF Info. `autocomplete="off"` on both fields. Clear everything and reload empty them.
- Tests: storage stays empty; the PDF Info has no numbers; numbers appear in no `console` call.

## Other changes

- Alignment test page: add the 5/8 in clear band outline and a 1/8 in ruler so a print can be checked.
- "Put this pay on the check" does not touch bank fields.
- Docs: BUILDER-PROMPTS / ROADMAP / PROJECT-CONTEXT note the owner's new decision; QA rows 18-20;
  KEYS.md untouched (no keys).

## Tests (new)

Glyph sizes match Table 1 for all 14 characters; positions 1, 13, 32, 33, 43 land at the right x; line sits
inside the print band; blank routing or account = no MICR ops at all; check digit (valid/invalid invented
numbers); account length limit; privacy checks above; full PDF still valid.

## Not done / risks

- Exact US placement is in X9.100-160-1 (paid). The free sources agree (5/16 in, 1/8 in pitch, 3/16 in band
  start); tolerances are ± 1/16 in, wider than our alignment error. If you want certainty, the bank can check a
  printed sample.
- The 3-7-1 check digit is documented by many sources but I found no free Federal Reserve page; it only
  warns, never blocks.
- Size: about +4 KB of JS.
- Still on backup/item-3; nothing deploys until you approve.
