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
