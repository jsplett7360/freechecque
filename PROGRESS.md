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
