# PROGRESS — FreeChecque (append-only)

## 2026-11-28 — prompt engineer: project set up
- Created PROJECT-CONTEXT.md, ROADMAP.md, STATE.md, PROGRESS.md, BUILDER-PROMPTS.md, KEYS.md from the brief.
- Read the user's restaurant paystub HTML for layout only (employee-only stub, no tips, no check). No data copied.
- Domain check (RDAP): (superseded 2026-11-29: .today dropped, domain is freechecque.com).
- Research notes: 2026 Pub 15-T exists with OBBBA info; no-tax-on-tips deduction does not change withholding; 2026 W-2 reports tips/overtime separately; plain-paper checks need bank-specific MICR handling. Builder re-verifies all from primary sources.
- Queued Item 1 (L).

## 2026-11-28 — builder: Item 1 plan (steps 1–4)
- Verified from primary sources: Pub. 15-T (2026) Worksheet 1A, line 1g amounts, all 48 annual percentage-table rows (checked by hand against IRS HTML), Table 3 pay periods, rounding rule; Pub. 15 (2026) FICA rates, $184,500 wage base, $200,000 Add'l Medicare, tip rules + ordering rule; DOL $7.25 / $2.13 / $5.12, make-up and OT rules.
- ssa.gov refused automated fetch; IRS sources used for the wage base.
- Test strategy uses official Pub. 15-T weekly wage-bracket rows as cross-checks (6 columns of the $485–$495 row confirmed by hand).
- Wrote docs/PLAN-ITEM-1.md. Waiting for approval; nothing built, no git repo.

## 2026-11-28 — builder: Item 1 built (plan approved with defaults)
- `git init` (branch main, local only, no remote). .gitignore: Payroll/, PROMPT-FOR-PROMPT-ENGINEER.md, node_modules, .DS_Store; `git status --ignored` and `git check-ignore` confirm Payroll/ ignored. Payroll/ not moved.
- Stack: TypeScript 7.0.2, Vitest 5.1.2, @types/node (dev only, exact versions, 0 runtime deps). node_modules 71 MB; npm cache in $TMPDIR; 0 vulnerabilities.
- Data: data/2026/federal.json, data/2026/federal-tipped-wage.json (every section names its source). Loader validates headers, sources, contiguous brackets, base-amount typo guard.
- Engine (src/engine): exact BigInt money; Worksheet 1A; FICA with YTD cap and Additional Medicare; tipped workweek (tip credit, make-up, OT on full min wage, service charges in regular rate); paycheck with Pub. 15 sec. 6 ordering rule and W-2 box 12 A/B.
- Tests: 50 pass. Includes every row of the official 2026 weekly/biweekly/semimonthly/monthly wage-bracket tables (4,350 values) as a cross-check; a deliberate $100 data change fails 6 tests.
- Finding: the official daily wage-bracket table does not follow the midpoint rule (238/492 differ), so daily is not supported. Logged in docs/DATA-UPDATE.md.
- Added docs/DATA-UPDATE.md and scripts/diff-years.ts.

## 2026-11-28 — builder: Item 1 committed and pushed
- Commit 4fcbea5 (SSH-signed; author/committer set to the GitHub noreply email after the owner set the global git name/email; earlier a650f52 replaced by amend before any push).
- Owner approved creating the repo: https://github.com/jsplett7360/free-checks-today, PRIVATE, main pushed, GitHub reports the commit verified.
- Not done (needs approval): making the repo public, Cloudflare project, domain.

## 2026-11-29 — prompt engineer: domain change
- User bought freechecque.com (main domain). .today domains dropped, no work on them. Updated PROJECT-CONTEXT.md and ROADMAP.md. Brand name question left open. Pages name freechecque.pages.dev looked free.
- Brand renamed to FreeChecque (user, 2026-11-29). Context files updated; code/package names to be renamed by builder (Item 2 prep).
- Item 2 queued (L). User approved: new private repo freechecque, brand/business name FreeChecque (not the restaurant name).

## 2026-11-29 — builder: Item 2 plan
- Got current: HEAD c0be113, 50/50 tests pass, typecheck clean. Owner approved (chat): public repo, Cloudflare, domain bought.
- State values verified (DOL WHD state + tipped tables updated 2026-11-05; WA L&I + WA DOR; FL Constitution Art. X s.24 + FloridaCommerce page; TX Labor Code ch. 62). labor.nv.gov, leg.state.nv.us, FloridaCommerce PDFs, twc.texas.gov, tn.gov block automated/in-app access.
- Wrote docs/PLAN-ITEM-2.md. Open: history for public repo, Nevada daily overtime method, domain registrar. Nothing built.

## 2026-12-05 — builder: Item 2 built (plan approved with defaults)
- Naming: FreeChecque everywhere; package `freechecque`. Restaurant name, old brand, owner's name and local paths removed from tracked files. LOCAL-NOTES.md (git-ignored) keeps the paystub path and the private-term list; `npm run check-public` fails on any of them. Prompt templates are now local-only.
- States (data/2026/states): FL $14.00/$10.98 to Sep 29 then $15.00/$11.98 (credit $3.02); TX and TN federal $7.25/$2.13; NV $12.00 no tip credit + daily overtime under $18.00 (method: larger of daily and weekly, flagged to verify vs NRS 608.018); WA $17.13 no tip credit, "not included": PFML, WA Cares, L&I workers' comp share, city minimums. No-income-tax confirmed: FL Const. VII s.5, TX Const. 8 s.24-a, NV Const. 10 s.1(9), TN Revenue GEN-34, WA DOR. labor.nv.gov, leg.state.nv.us (browser), tn.gov, twc, FloridaCommerce PDFs block automated/in-app access.
- Engine: state.ts (federal + state, better for employee wins; week crossing a rate change uses the higher rate), Nevada daily overtime, after-tax deductions, tipCredit option. FIX: minimum-wage shortfall on overtime hours was counted twice when cash wage < tipped minimum (Item 1 bug; regression test).
- UI: index.html + src/ui (vanilla TS, 0 runtime deps, ~59 KB JS / 5 KB CSS), Vite 8.4.0 build to $TMPDIR locally. CSP meta + public/_headers; scripts/check-bundle.ts scans the build (no storage/network APIs).
- Tests: 85 pass, typecheck clean. Browser QA (docs/QA-CHECKLIST.md): FL/WA/NV/TX cases match hand calcs; 375 px and desktop; keyboard; validation; Network shows no requests on Calculate, storage empty, no console errors.
- GitHub: new repo jsplett7360/freechecque created private with ONE fresh signed commit (9c2a859, verified), remote clone scanned clean, then made PUBLIC (owner approved). Old repo free-checks-today untouched (private); local full history on branch `old-history` (remote `old-origin`).
- Not done (owner's clicks): Cloudflare Pages project connection, custom domain freechecque.com.

## 2026-12-06 — builder: live on freechecque.com
- Hosting: Cloudflare Worker `freechecque` (static assets only) with Workers Builds from GitHub `main`, custom domain freechecque.com, redirect rules www → root and http → https. Owner set up the dashboard; Hostinger parking A record removed, Cloudflare Web Analytics turned off (its beacon broke the CSP), SPF `v=spf1 -all` and DMARC `p=reject` (no mail on the domain).
- d1dfa7b adds `wrangler.jsonc` (assets ./dist, `not_found_handling: none`, workers.dev and preview URLs off); Vite builds to dist/ only when WORKERS_CI is set. Owner approved the deploy.
- First push did not build: the Worker was "disconnected from your Git account". Owner reconnected the Cloudflare GitHub app; build 2026-12-05 20:16 UTC deployed with wrangler 4.171.0 (same asset hashes as before).
- QA #11 pass: all security headers live, http/www 301 to https://freechecque.com, unknown paths 404, only the page's 3 files load, no console errors.

## 2026-12-07 — prompt engineer: queued Items 3 and 4
- Owner asked: no required fields, New York, quick check button with two-sided alignment, VOID option, signature upload. Split into Item 3 (PDF/check) and Item 4 (New York).

## 2026-12-07 — builder: Item 3 built (plan approved), on backup/item-3
- No required fields: blanks get documented defaults, each listed under "What we assumed" and on the stub (no state = federal only, "state taxes not calculated"; no W-4 = Single or Married filing separately per Pub. 15 sec. 9; blank wage = $0 topped up to the minimum; blank workweek date = period end, pay date, or the state's highest-wage period; blank YTD = $0). Impossible values are still rejected.
- PDF: hand-written PDF 1.4 writer (src/pdf), Helvetica/Helvetica-Bold built-in fonts with Adobe AFM widths copied from PDF.js (Apache-2.0, notice kept). Full PDF = check on top (8.5 x 3.5 in) + employee stub + employer copy, page 2 = endorsement strip; check-only PDF; alignment test with registration marks and a 2 x 1 in scale box. Long/short-edge flip and a mm nudge.
- Check: amount box and words from the same cents; VOID in outline letters front and back; no MICR, no bank numbers (owner); bottom 5/8 in kept empty. Back: payee strip within 1.5 in of the trailing edge (Reg CC, 12 CFR 229.35; former App. D: "left side of the check looking at it from the front"), never pre-signed. Owner chose plain paper only, employee area only, check at top; page warns banks may refuse plain-paper checks.
- Signature: PNG/JPG decoded with createImageBitmap into memory only; never stored or sent; CSP unchanged.
- Bug found in QA and fixed: clearing check-panel errors removed the signature message element.
- Tests: 137 pass (52 new); typecheck clean; check-bundle OK; JS 82.8 KB (27.5 KB gz).
- Waiting on: owner's real two-sided print test; deploy approval.

## 2026-12-07 — builder: owner print test passed; Item 3B bank numbers (MICR line) built
- Owner's real two-sided print: marks lined up (QA row 14 pass).
- Owner changed the earlier "no MICR" decision; plan docs/PLAN-ITEM-3B.md approved. Optional bank name, routing (9 digits, 3-7-1 check digit warns only) and account (digits and dashes, 17 max) in "Print a check"; with both numbers the check gets a MICR line: aux On-Us serial, transit + routing at 33-43, account + On-Us at 14, amount field blank.
- E-13B drawn as filled outlines (src/pdf/micr.ts) from AusPayNet MICR Technical Specifications 3.3.2 Appendix 1 (dimensioned drawings) and Table 1; placement from ASC X9 TR 100-2013 and Payments Canada Std 006 4.4 (US X9.100-160-1 is paid). No font file, no license issue.
- Privacy: numbers only in the form and in memory; never stored, in the URL, logs, file names or PDF Info; Clear everything wipes them. Page warns that home printers are not magnetic and to use only an account you may write checks on.
- Alignment test gained a bank-line ruler (positions 14-43). Tests: 145 pass (8 new); typecheck clean; check-bundle OK; JS 87.6 KB (29.4 KB gz).
- Waiting on: deploy approval (merge backup/item-3 to main).
- Deployed 2026-12-07 (owner: "Yes, deploy"): main fast-forwarded to 18bcdd3, live in ~50 s. Live check: 8 security headers, 404 for unknown paths, http 301, only JS + CSS load, check PDF has the MICR line and no bank numbers as text, storage empty, Clear wipes the fields, no console errors.

## 2026-12-07 — prompt engineer: scope change, queued Items 5-7
- Any-industry wording (5); encrypted accounts (6); saved employees and pay periods (7). Owner chose full SSN storage after the lower-risk options were offered.

## 2026-12-07 — builder: Item 4 New York built (plan approved), on backup/item-4
- Data: data/2026/states/NY.json from NYS-50-T-NYS/NYC/Y (1/26), IT-2104 instructions, 12 NYCRR Part 146 (CR146), DOL Part 146 summary (02/26), P700 (12/25), WCB PFL 2026 page and notice, WCB disability pages. Loader checks every bracket row against the previous one (within $1), Table A = Table B + n x Table C, Method II's last row against the Method III threshold, and all 12 region/job wage schedules.
- Engine (src/engine/ny.ts): NYS Method II/III, NYC, Yonkers resident (x 16.75%) and nonresident (0.50% after exclusion), IT-2104 extras, PFL with the $411.91 yearly cap, DBL $0.60 a week. Taken after federal taxes, before after-tax deductions; shortfalls warn.
- Wage rules: region (NYC / Long Island & Westchester / rest) x job (food service, service, not tipped, fast food); service employees below the weekly tip threshold get no credit that week; spread-of-hours pay (one hour at the basic minimum per day over 10 hours).
- Fix: combined federal + state tip credit now uses the higher required cash wage (the old "lower credit" rule would have required $11.88 instead of NY's $11.35). No change for the five earlier states.
- UI: New York section (shown only for NY) with listed defaults; separate result and stub lines; "Not included for New York" list; stub notes the tip credit claimed.
- Stub layout fix found in QA (all states): deductions go under the shorter column; notes/assumptions that do not fit continue on the back instead of overlapping the disclaimer.
- Tests: 179 pass (34 new; every NYS, NYC and Yonkers booklet example for weekly/semimonthly/monthly, two booklet slips documented). Typecheck clean; check-bundle OK; JS 118.9 KB (38.7 KB gz).
- Browser QA rows 21-27 pass. Waiting on: deploy approval.
- Deployed 2026-12-07 (owner: "Yes, deploy"): main fast-forwarded to 342afb3, live in ~60 s. Live check: QA row 23 case gives the same numbers (NYS $37.12, NYC $27.96, PFL $3.84, DBL $0.60, spread $34.00, net $285.54); only JS + CSS load; storage and cookies empty; no console errors; security headers present; unknown path 404; http 301 to https.

## 2026-12-07 — builder: Item 5 any-industry wording built (plan approved, words only), on backup/item-5
- Site: title, search description and header say "any employer"; "Business" / "Employer (business)" name and address labels; tips question "Yes, gets tips" / "No tips" (default unchanged, owner choice); workweek heading "Hours (and tips, if any)".
- New York: job type hint and spread-of-hours label say these are the restaurant and hotel (Hospitality Wage Order) rules; new "Not included" line for other industries (text only in NY.json).
- package.json description, PROJECT-CONTEXT "What it is", one code comment. PDFs had no restaurant wording (regenerated sample: none).
- Tests: 179 pass, none changed. Typecheck, check-bundle OK; JS 119.4 KB (38.9 KB gz). 375 px and 1280 px: no horizontal scroll, no console errors.
- Waiting on: deploy approval.
- Deployed 2026-12-07 (owner: "Yes, deploy"): main fast-forwarded to 4eb8805, live in ~50 s. Live check: new title, header and labels; NY sample net $285.54 unchanged; only JS + CSS load; storage and cookies empty; no console errors; 8 security headers; unknown path 404; http 301 to https.

- 2026-12-07 (prompt engineer): owner reports lawyer approval of privacy policy and terms; Item 6 block updated to use the approved text.

## 2026-12-08 — builder: Item 6 encrypted employer accounts built (plan approved, option A), on backup/item-6
- Worker (src/worker/): /api/* only; D1 schema migrations/0001_init.sql (users, sessions, email_tokens, records); Turnstile on sign-up; email by Cloudflare Email Service (send_email binding); lockout after failed logins; unverified accounts older than 24 h removed at login; export and delete.
- Account page (account/, src/account/): password-derived keys (PBKDF2 + HKDF, WebCrypto only); data key wrapped by password and by recovery key; records AES-GCM encrypted in the browser; recovery rotates the recovery key; 15-minute auto sign-out. Guest calculator stays network-free (CSP; check-bundle checks only the account page has the API script).
- Tests: 237 pass (58 new: worker API on an in-memory D1, email, crypto, page). Typecheck, build, check-bundle OK.
- Browser QA (local wrangler dev, test Turnstile key, invented data, 375 px and 1280 px): sign-up, email confirm, sign-in, save, raw D1 has no plaintext business details, recovery, password change, export (decrypted, no key material), delete (all four tables empty after), no console errors, all API calls 200.
- QA fixes: email link pasted into an open account tab now reloads and is handled; sign-out and account delete clear the business details from the calculator fields; recovery key wraps only at dashes.
- Not yet: D1 database, Turnstile widget, secrets, email DNS (owner steps 2-6); lawyer-approved privacy and terms text (step 7); wrangler.jsonc still has the Turnstile TEST site key; /favicon.ico 404 (pages link favicon.svg).
