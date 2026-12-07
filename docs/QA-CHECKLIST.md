# Browser QA checklist (run before every deploy)

Build and serve the real output: `npm run build && npm run check-bundle && npm run preview`
(local build goes to $TMPDIR/freechecque-dist), then open http://localhost:4173.

| # | Check | How | Result 2026-12-05 (Item 2) |
| --- | --- | --- | --- |
| 1 | FL tipped server, biweekly, 45 h + 32 h, short tips in week 2 | numbers vs hand calc | pass: net $1,049.17; OT $19.48/h; make-up $26.64; FIT $91 |
| 2 | WA tipped server, 45 h, $17.13 | no tip credit; OT $25.695/h; 4 "not included" lines + links | pass: OT $128.48; FIT $74 (MFJ) / $119 (single) |
| 3 | NV $12.00, 40 h with 8 h over 8/day | daily field shows only for NV; 8 OT h at $18.00 | pass: net $465.60; FIT $22 |
| 4 | TX $2.13, 30 h, $60 tips | make-up $93.60; FIT $0 | pass |
| 5 | Validation | submit empty + 200 hours: summary at top, focus moves there, errors beside fields, aria-invalid | pass (9 errors listed) |
| 6 | Mobile 375 px | no horizontal scroll; tables stack; inputs 16 px; captions one line | pass (after caption fix) |
| 7 | Desktop | layout, tables | pass |
| 8 | Keyboard | first Tab = skip link; all controls reachable; every input labeled | pass (39 controls, 0 unlabeled) |
| 9 | Privacy | Network panel after Calculate: no requests; URL unchanged; localStorage/sessionStorage/cookie empty; no console errors (no CSP violations) | pass: only GET /, JS, CSS at load |
| 10 | Clear everything | resets form and hides results | pass |
| 11 | Live site only | response headers match public/_headers (CSP, nosniff, no-referrer, frame-ancestors) | pass 2026-12-06 (deploy of d1dfa7b): all 8 headers; http and www 301 to https://freechecque.com; unknown paths and /_headers 404; page loads only its own 3 files, no console errors |

## Item 3 checks (PDF, check, optional fields) — result 2026-12-07

Render the PDFs as images with `node scripts/render-layout.ts` (writes to $TMPDIR/freechecque-qa: PDFs,
one-page PDFs, SVGs and front/back overlays for both flips; all data invented), then
`qlmanage -t -s 1400 -o . <file>` to make PNGs on macOS.

| # | Check | How | Result 2026-12-07 (Item 3) |
| --- | --- | --- | --- |
| 12 | Empty form | Calculate with nothing typed; then every PDF button, the check button and the alignment test | pass: net $0.00; 5 assumptions listed; all 4 PDFs valid, 2 pages each |
| 13 | Full PDF with signature | FL 40 h + 38.5 h at $11.98, invented names, PNG signature, check no. 1001 | pass: 17.5 KB PDF, signature Flate-compressed with alpha mask, renders in macOS Preview |
| 14 | Alignment | front/back overlays, long and short edge; endorsement strip behind the left 1.5 in of the check | pass (overlays); owner's real two-sided print: pass (2026-12-07) |
| 15 | Signature privacy | storage after upload; Clear everything; reload | pass: storage empty, Clear and Remove drop it, file input reset |
| 16 | Network | after Calculate and all downloads | pass: only GET /, JS, CSS; a test fetch of a blob: URL was blocked by connect-src 'none' |
| 17 | Mobile 375 px / desktop | check panel, results buttons | pass: no horizontal scroll |
| 18 | MICR characters (Item 3B) | `node scripts/render-micr-sample.ts`; compare with AusPayNet Appendix 1 drawings | pass: all 14 sizes match Table 1; shapes match the drawings |
| 19 | MICR line | sample check PDF in macOS Preview; tests check positions 14/33/43/45, 5/16 in, 1/8 in pitch, print band | pass; amount field (1-12) left blank |
| 20 | Bank number privacy | type numbers, download check and full PDFs, Clear everything | pass: storage empty, numbers absent from the PDF bytes (drawn as shapes), fields and warning cleared; only JS + CSS loaded; no console errors; no horizontal scroll at 368 px or 1280 px |

## Item 4 checks (New York) — result 2026-12-07

| # | Check | How | Result 2026-12-07 (Item 4) |
| --- | --- | --- | --- |
| 21 | NY fields show only for New York | switch states; NYC allowance/extra only for NYC residents; Yonkers extra only for Yonkers | pass |
| 22 | Wage hint follows region and job | NYC food service $11.35; rest $10.70; rest service $13.30; fast food "no tip credit" | pass |
| 23 | NYC resident, weekly, 40 h at $11.35, $400 cash tips, 2 long days | numbers vs hand calc | pass: NYS $37.12, NYC $27.96, PFL $3.84, DBL $0.60, spread $34.00, net $285.54 |
| 24 | Service employee, $100 tips / 40 h, works in Yonkers | threshold warning, top-up, Yonkers line | pass: top-up $114.00, Yonkers $3.90, DBL capped |
| 25 | All-blank NY form | defaults listed under "What we assumed" | pass: 5 NY defaults listed, net $0.00 |
| 26 | NY pay stub PDF (biweekly, Yonkers resident, 5 assumptions) | rendered PNG | pass: 7 tax rows, deductions under earnings, no overlap, rest of assumptions on the back |
| 27 | Mobile 375 px, privacy | NY section open; results | pass: no horizontal scroll, all NY fields labelled, only JS + CSS load, storage empty, no console errors |
