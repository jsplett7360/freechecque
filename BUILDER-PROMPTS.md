# BUILDER-PROMPTS — FreeChecque

| # | Item | Status | Date | Commit |
| --- | --- | --- | --- | --- |
| 1 | Foundation + federal engine + tipped-wage engine (L) | DONE (50 tests pass; see PROGRESS.md) | 2026-11-28 | see git log |
| 2 | New repo + naming cleanup + form UI + results screen + no-income-tax states (L) | DONE (85 tests + browser QA; see PROGRESS.md) | 2026-12-05 | see git log |
| 3 | PDF pay stubs + printable check (front/back), no required fields, quick check button, VOID, signature (L) | DONE, live 2026-12-07 (main 18bcdd3); incl. Item 3B bank numbers (MICR line, docs/PLAN-ITEM-3B.md) | 2026-12-07 | see git log |
| 4 | New York (state, NYC and Yonkers taxes, SDI/PFL, tipped wage rules) (L) | DONE, live 2026-12-07 (main 342afb3; 179 tests; docs/PLAN-ITEM-4.md) | 2026-12-07 | see git log |
| 5 | Wording: for any employer in any industry, not only restaurants (S) | DONE, live 2026-12-07 (main 4eb8805; words only; docs/PLAN-ITEM-5.md) | 2026-12-07 | see git log |
| 6 | Encrypted employer accounts: sign-up, login, recovery, locked storage (XL) | READY (after 4) | 2026-12-07 | — |
| 7 | Saved employer profile and employees, prefill, saved pay periods (L) | READY (after 6) | 2026-12-07 | — |

## Item 1 — Foundation + federal engine + tipped-wage engine

```
<role>
You are the builder for FreeChecque (folder: /Volumes/Projects-Vault/Projects/Free Check Today),
a free browser-only payroll calculator for US restaurants. Get current first (git state if any,
STATE.md, PROJECT-CONTEXT.md, BUILDER-PROMPTS.md table). This folder is not a git repo yet.
</role>

<task>
Plan, then (after approval) build the foundation: project scaffold, dated tax-data file schema,
a pure, unit-tested federal engine (income tax withholding, Social Security, Medicare,
Additional Medicare, YTD wage-cap handling) and a federal tipped-wage engine (tip credit,
make-up pay, overtime for tipped employees). No UI and no PDF in this item.
</task>

<why>
Everything else (form, states, PDFs) depends on a correct, auditable engine whose numbers come
from official sources and can be refreshed every January. Accuracy is the product's main risk.
</why>

<context>
- Nothing is built. Read PROJECT-CONTEXT.md and ROADMAP.md (Phase 1, Item 1).
- Planning research (secondary sources, VERIFY from primary sources before using any number):
  IRS 2026 Pub. 15-T exists and includes OBBBA changes; the federal "no tax on tips" deduction
  does not change employer withholding; 2026 Form W-2 reports tips and qualified overtime
  separately; SS wage base for 2026 believed to be $184,500 (check SSA); federal tipped cash
  wage $2.13, tip credit up to $5.12, minimum $7.25 (check DOL).
- Pub. 15-T 2026: Worksheet 1A, percentage-method tables for automated payroll systems, 2020-or-later
  Form W-4 only (inputs: filing status, Step 2 checkbox, Step 3 credits, Step 4a/4b/4c).
- Pay periods to support: weekly, biweekly, semimonthly, monthly (daily optional; propose in plan).
</context>

<constraints>
- Privacy: no network calls at runtime, no analytics, no third-party scripts/fonts, no storage of
  any input. Engine is pure functions with no DOM.
- Tax numbers live ONLY in data files: data/2026/federal.json (and a separate tipped-wage file),
  each with taxYear, sourceUrl, sourceTitle, retrievedOn. No rate or threshold hard-coded in code.
- Never fabricate numbers or test expectations. Test cases must be worked from the official
  Pub. 15-T worksheet by hand or from an official example, with the derivation written in the test.
  If a figure cannot be verified, stop and ask.
- Minimal dependencies; justify each in the plan (privacy, supply chain, size). Prefer TypeScript
  + Vite + Vitest, or propose better. Install caches go to $TMPDIR, e.g.
  `npm ci --cache "$TMPDIR/npmcache-freechecque"`, never into this folder; flag anything over 200 MB.
- Money math in integer cents (or a decimal strategy you justify). State the rounding rule used
  per source (IRS rounding) in the data file or doc.
- `Payroll/` in this folder contains real people's pay data. First action after `git init`: add it
  (and PROMPT-FOR-PROMPT-ENGINEER.md) to .gitignore and verify with `git status` / `git check-ignore`
  that nothing from it is staged. Never read it into tests, data files or docs.
- Out of scope: UI, PDF, state taxes, check printing, pre-2020 W-4, employer-side taxes (FUTA/SUTA).
- Do NOT create the GitHub repo, a Cloudflare project, or buy/point any domain. `git init` locally
  is allowed. Commits are SSH-signed: if signing fails, STOP and tell the user to run `ssh-add`
  (never disable signing, never ask for the passphrase).
- Key naming: if any key/token is ever needed, give the user the exact name BEFORE creating it, in
  the form freechecque-<website>-<type>-<MM-DD-YY>, say it every time they must enter it, and
  add a names-only line to KEYS.md.
- Commit trailer: Co-Authored-By per PROJECT-CONTEXT.md.
</constraints>

<reference_material>
IRS Pub. 15-T (2026) https://www.irs.gov/publications/p15t ; IRS Pub. 15 (2026) ; SSA contribution and
benefit base ; DOL minimum wage and tip credit pages. Quote the exact table/section and page you
rely on, with retrieval date.
</reference_material>

<process>
1. In <thinking>: restate the goal, list the files you will create, name the risks. No edits yet.
2. Get current; confirm the folder is not a repo; read the coordination files.
3. Stop and ask me if any figure cannot be verified from a primary source, or if the 2026 Pub. 15-T
   tables differ from what <context> assumes. Never guess.
4. Present the PLAN and STOP for approval: stack choice with reasons, folder layout, data-file schema
   (with a sample header), engine function signatures, test strategy with the worked examples you
   intend to use, how the January update will work, the rounding rules, size estimate.
5. After approval: `git init`, scaffold, add data files from official sources, implement engine +
   tipped-wage engine (cash wage + tips vs full minimum wage make-up; overtime regular rate for
   tipped employees; SS/Medicare on tips; SS cap and Additional Medicare via a YTD gross input),
   write tests, run them and show real output.
6. Write a short docs/DATA-UPDATE.md: how to refresh tables each January.
7. Update the coordination files: append a dated PROGRESS.md entry, update the BUILDER-PROMPTS.md
   status table, overwrite STATE.md, then push a backup only if a remote exists (none yet: say so).
</process>

<output_format>
Plan first (step 4). After approval: files created, test results (real command output), a table of
every data value with its source URL and page/section, and open questions.
</output_format>

<self_check>
1. No tax number appears in code outside data files; every data file has taxYear, sourceUrl, retrievedOn.
2. Every test expectation is derived from an official source and the derivation is in the test.
3. No runtime network access, storage, analytics or third-party code added.
4. Nothing outside scope changed; no repo/Cloudflare/domain actions taken.
5. Tests were actually run; failures reported plainly.
6. STATE.md, PROGRESS.md, BUILDER-PROMPTS.md agree with each other and with git; STATE.md "at commit" == HEAD.
</self_check>
```

**Assumptions & knobs:** stack left to the builder's plan (change the "Prefer TypeScript…" line to force one); pay periods weekly–monthly (edit `<context>`); employer-side taxes excluded (edit `<constraints>`); builder stops for plan approval before any code.
**Compute estimate:** L (lower end), ~3–6M cached input / 80–150k output, about $3–5 at Opus 5.5 list prices (≈ credits). Driver: reading Pub. 15-T tables and writing worked-example tests; no browser QA.

## Item 2 — New repo, FreeChecque naming, form UI, results screen, no-income-tax states

```
<role>
You are the builder for FreeChecque (folder: /Volumes/Projects-Vault/Projects/Free Check Today), a
free browser-only payroll calculator for US restaurants, domain freechecque.com. Get current first
(git fetch, git status, git log, STATE.md, PROJECT-CONTEXT.md, BUILDER-PROMPTS.md table); rebase if behind.
</role>

<task>
Plan, then (after approval) deliver three things: (A) housekeeping: a NEW private GitHub repo named
freechecque and FreeChecque naming everywhere; (B) a mobile-first form + on-screen results screen wired
to the Item 1 engine; (C) a state-data mechanism with the five no-income-tax Phase 1 states
(FL, TX, NV, WA, TN) including each state's tipped-wage rules. No PDF in this item.
</task>

<why>
Users must be able to enter a restaurant employee's pay and see correct, explained numbers before the
PDF work starts. The state mechanism must work for the easy states first so flat-rate (IL, NC, AZ) and
complex states (PA, CA, NY) can be added later as data + small rule modules.
</why>

<context>
- User decisions (2026-11-29): main domain is freechecque.com (bought; "cque" spelling is intentional).
  Brand is FreeChecque. The business name in repo docs is FreeChecque (never the user's restaurant name). The .today
  domains are dropped: no work on them. The user APPROVED creating a new GitHub repo. The old repo
  jsplett7360/free-checks-today stays untouched (never delete it; ask first about archiving).
- Item 1 is done (commit 4fcbea5, 50 tests). Engine API: src/engine/index.ts exports paycheck(input,
  federal, tipped), PaycheckInput/PaycheckResult, fica, federal-income-tax, tipped-wage, money (cents,
  BigInt). Read docs/PLAN-ITEM-1.md and src/engine/paycheck.ts first and quote what you rely on.
  Known limits: daily pay period unsupported; FICA cent-rounding is a house rule (flag in UI docs).
- Phase 1 states: FL, TX, NV, WA, TN (this item); IL, NC, AZ next item; PA/CA/NY after.
  Known to verify from state labor/revenue sites (do NOT trust this list): WA and NV have no tip credit
  (full state minimum wage cash); TN follows the federal tip credit; FL and TX state rules; WA also has
  PFML and WA Cares premiums, and the state minimum wage changes each year (WA, FL step up).
- Layout reference for later PDFs only: path in git-ignored LOCAL-NOTES.md (real pay data: do not read it here).
</context>

<constraints>
- Privacy: no network at runtime, no analytics, no third-party scripts/fonts/CDNs, no storage of any
  input (no localStorage/cookies/URL params for form values), add a strict CSP meta/headers file
  (_headers for Cloudflare Pages). Page states plainly: everything stays on your device.
- Tax and wage numbers only in dated data files under data/<taxYear>/ with taxYear, sourceUrl,
  sourceTitle, retrievedOn. State minimum wage / tip credit values come from the state labor department
  or DOL, each with its URL. If a state figure cannot be verified, stop and ask. Never fabricate.
- State extras not computed (PFML, WA Cares, SDI, local taxes) must be shown as an explicit
  "not included" line for the chosen state, never silently omitted.
- Honest disclaimer on the results screen and in the footer: estimates only, not tax or legal advice,
  verify with a payroll professional. Pay stubs are for real payroll records only. Tax year shown.
- Plain language, no jargon, mobile-first, fast, accessible (labels, keyboard, contrast, 16px inputs).
  Minimal dependencies (justify each); zero runtime dependencies is the target. No frameworks unless
  the plan shows why.
- Inputs: employer name/address, employee name, state, pay period (weekly/biweekly/semimonthly/monthly),
  period dates + pay date, W-4 (2020+) filing status/Step 2/3/4, hours (regular, overtime), hourly rate
  or tipped cash wage, cash tips, credit-card tips, other deductions, year-to-date gross (for the SS cap
  and Additional Medicare). Never ask for SSN or bank numbers in this item.
- Naming: rename package.json name and any old-brand or restaurant-name text in repo docs to
  FreeChecque/freechecque. Commit-history mentions are NOT rewritten without asking.
- GitHub: create the new repo as PRIVATE named freechecque (gh), set origin to it, push main. Before
  pushing, STOP and ask me whether to push the full history or start the new repo with a fresh
  squashed history (old commits mention the restaurant name). Do not make anything public. Do not create the
  Cloudflare project, set DNS, or deploy; those need my explicit OK.
- Commits are SSH-signed: if signing fails, STOP and tell me to run `ssh-add` (never disable signing,
  never ask for the passphrase). Commit pending coordination-file edits first (domain/brand/Item 2).
- Payroll/ and PROMPT-FOR-PROMPT-ENGINEER.md stay gitignored; never read or stage Payroll/.
- Install caches to $TMPDIR (npm ci --cache "$TMPDIR/npmcache-freechecque"); flag anything over 200 MB.
- Key naming: give me the exact name BEFORE any key/token is created, format
  freechecque-<website>-<type>-<MM-DD-YY>, add a names-only line to KEYS.md.
- Out of scope: PDF, check, IL/NC/AZ and other states, YTD carry-over/storage, accounts.
</constraints>

<reference_material>
src/engine/*, data/2026/*, docs/PLAN-ITEM-1.md, docs/DATA-UPDATE.md. State sources: each state's labor
department (minimum wage, tip credit, overtime) and revenue department (confirm no income tax). DOL
state minimum wage table as a cross-check only. Quote every source relied on, with retrieval date.
</reference_material>

<process>
1. In <thinking>: restate goal, list files to touch/create, note risks. No edits yet.
2. Get current. Confirm Item 1 files exist and tests pass (`npm test`), show real output.
3. Stop and ask me if any state rule is ambiguous or unverifiable, or if the form needs a choice I
   haven't covered. Never guess.
4. Present the PLAN and STOP for approval: stack/build tool for the static site, folder layout, state-data
   schema (with a sample header), how a state rule module plugs into paycheck(), form field list and
   validation, results-screen layout (earnings, each tax with the rule behind it, net pay, tip-credit
   make-up warning, state "not included" lines), CSP/_headers, test plan (engine tests + a browser QA
   checklist), the repo-history question for step 6.
5. After approval: A) naming cleanup + commit coordination edits. B) state-data + rule mechanism and the
   five states with tests whose expectations are derived from official sources (derivation in the test).
   C) form + results UI. Run unit tests; QA in the built-in browser at mobile (375px) and desktop widths,
   with screenshots; verify in the Network panel that no requests carry form data.
6. Ask me the history question, then create the private repo, set origin, push main. Report the URL.
7. Update the coordination files: append a dated PROGRESS.md entry, update BUILDER-PROMPTS.md status,
   overwrite STATE.md, and push a backup (non-deploying backup/item-2 branch) to the new repo.
</process>

<output_format>
Plan first (step 4). After approval: change summary table (file | what), real test output, screenshots
of the form and results at mobile and desktop widths, a table of every state value with source URL,
and open questions.
</output_format>

<self_check>
1. No tax or wage number in code outside data files; every data file has taxYear, sourceUrl, retrievedOn.
2. Every new test expectation is derived from an official source with the derivation written in the test.
3. No runtime network request, storage, analytics, third-party code, or form values in URLs.
4. Each state shows its "not included" extras; disclaimer and tax year visible on the results screen.
5. No old brand name or restaurant name remains in tracked files (history excepted).
6. New repo is private; nothing public, no Cloudflare/DNS/deploy action taken; Payroll/ not staged.
7. Tests and browser QA were actually run; failures reported plainly.
8. STATE.md, PROGRESS.md, BUILDER-PROMPTS.md agree with each other and git; STATE.md "at commit" == HEAD.
</self_check>
```

**Assumptions & knobs:** form-only UI, no PDF (edit `<task>`); no-income-tax states only (edit the state list in `<task>`); builder asks before pushing history (step 6); stack left to the plan.
**Compute estimate:** L, about 4–10M cached input / 100–200k output, roughly $3–7 at Opus 5.5 list prices (≈ credits). Drivers: live browser QA and official-source state research.

## Item 3 — PDF pay stubs + check, no required fields

```
<role>
You are the builder for FreeChecque, a free browser-only payroll calculator for US restaurants
(live at freechecque.com). Get current first (git fetch, status, log, STATE.md, PROJECT-CONTEXT.md,
this table); rebase if behind.
</role>

<task>
Plan, then (after approval) add PDF output and make every form field optional: (A) no required
fields; (B) one downloadable PDF with employee pay stub, employer pay stub, and check front and back;
(C) a quick "Print a check" button; (D) a VOID option; (E) signature image upload.
</task>

<why>
The owner wants to produce a check fast, with as much or as little filled in as they like, and print
both sides on one sheet of paper.
</why>

<context>
- Items 1-2 are done and live. Read src/ui/*, src/engine/paycheck.ts, src/engine/state.ts,
  public/_headers, scripts/check-bundle.ts and the privacy tests; confirm by reading.
- Owner requests (2026-12-07): no required fields; a quick button to generate checks; the back lines
  up when the sheet is flipped over and printed again; optional word VOID across the check; a
  signature section where they upload their signature.
- Check decision already made: NO MICR line and NO routing/account numbers.
  CHANGED by the owner 2026-12-07: optional routing/account numbers print as a MICR line (Item 3B,
  docs/PLAN-ITEM-3B.md). Numbers are never stored or sent; the page warns that plain toner is not magnetic.
</context>

<constraints>
- No required fields: nothing blocks Calculate or any PDF button. Blank text fields print as blank
  writing lines. Blank numbers count as zero. Where a calculation needs a choice (state, pay period,
  filing status, pay date), apply a documented default and LIST every assumption on screen and on the
  stub. With no state chosen, show "state taxes not calculated". Verify the no-W-4 default in Pub. 15.
  Still reject impossible values (negative hours, text in number boxes) with a plain message.
- Quick check button: works with no pay calculation (payee, amount, date, memo typed directly, all
  optional) and also prefills from a calculated net pay. Amount in words must match the number.
- Check layout: US Letter, standard check size. Page 1 front, page 2 back, positioned so the back
  lands behind the front when the sheet is re-fed (and with duplex printing). Printers differ: offer
  the flip direction (long edge default / short edge), short on-screen instructions with "print at
  100% / actual size", and a plain-paper alignment test with registration marks. The back has employee
  and employer endorsement areas; verify endorsement placement rules (Regulation CC / bank guidance)
  and quote the source.
- A printable "check only" PDF is available as well as the full 4-part PDF.
- VOID: a toggle that prints large VOID across the check front (and back), still readable underneath.
- Signature: upload PNG/JPG, preview, remove; placed on the front signature line, scaled without
  distortion. Held in memory only: never stored, uploaded, logged or put in a URL; gone on reload.
  Say so next to the control. Blank means an empty line to sign by hand. Never pre-sign endorsements.
- Privacy and CSP stay as strict as now: no network, no storage, no third-party scripts or fonts.
  Widen CSP only as far as a local preview/download needs (e.g. blob:) and explain it.
- PDF generation: choose between a small bundled library and a hand-written writer; justify size,
  license and supply chain in the plan.
- Disclaimer (estimates only, not tax or legal advice) and tax year on every stub page; keep it off
  the check face. Tell the user plainly a plain-printer check may not be accepted by every bank.
- Mobile-first, plain language, accessible. Test data is invented only; never use real pay data.
- This repo is PUBLIC: run `npm run check-public` before every push. Pushing main DEPLOYS: push
  backup/item-3 and ask before any deploy. Commits are SSH-signed; if signing fails, stop and say to
  run `ssh-add`. Key naming: give the exact name before any key is created
  (freechecque-<website>-<type>-<MM-DD-YY>) and add it to KEYS.md.
- Out of scope: New York (Item 4), other states, MICR, saving anything between visits.
</constraints>

<reference_material>
PROJECT-CONTEXT.md, docs/QA-CHECKLIST.md, docs/DATA-UPDATE.md, IRS Pub. 15 (2026), Regulation CC
endorsement standard. Quote what you rely on.
</reference_material>

<process>
1. In <thinking>: restate the goal, list files, note risks (duplex alignment, defaults hiding errors).
2. Get current; run npm test and show the result.
3. Stop and ask me if a default or layout choice changes what the owner would see on a check.
4. Present the plan (field defaults table, PDF approach, page layouts with measurements, flip logic,
   test plan) and STOP for approval.
5. Implement; unit tests for amount-in-words, defaults/assumptions and back-page positioning.
6. Browser QA at 375 px and desktop; render the PDFs and show images of each page; overlay front and
   back to show alignment; confirm no network requests and empty storage. Ask me to do one real
   two-sided print test.
7. Update PROGRESS.md, the status table and STATE.md; push backup/item-3.
</process>

<output_format>
Plan first. Then change-summary table, real test output, page images, and open questions.
</output_format>

<self_check>
1. Every button works with a completely empty form.
2. Assumed values are listed on screen and stub; none silent.
3. Front/back alignment verified for both flip options.
4. Signature never stored or sent; CSP change explained; no MICR or account fields.
5. check-public passes; nothing deployed without approval; coordination files agree with git.
</self_check>
```

**Assumptions & knobs:** blanks print as lines; quick check needs no calculation; long-edge flip default; no deploy without approval.
**Compute estimate:** L, about 5–12M cached input / 120–250k output, roughly $4–9 at Opus 5.5 list prices. Driver: PDF layout and visual QA.

## Item 4 — New York

```
<role>
You are the builder for FreeChecque. Get current first (git, STATE.md, PROJECT-CONTEXT.md, this
table); rebase if behind. Start only after Item 3 is done.
</role>

<task>
Plan, then (after approval) add New York as a selectable work state, including its taxes and
restaurant wage rules, on screen and in the PDFs.
</task>

<why>
The owner needs New York employees covered now; it was planned for a later batch.
</why>

<context>
- The state mechanism is in src/engine/state.ts and data/2026/states/*.json. New York is far more
  complex than the five no-income-tax states already supported.
- Verify every item from NY Tax Department, NY DOL, NY Workers' Compensation Board and paidfamilyleave
  sources: state withholding method (NYS-50-T series), NYC resident tax, Yonkers resident surcharge and
  nonresident earnings tax, IT-2104 inputs, SDI and Paid Family Leave employee deductions and caps,
  minimum wage by region (NYC, Long Island and Westchester, rest of state), tip credit for food service
  workers vs service employees, overtime, spread-of-hours pay, call-in pay.
</context>

<constraints>
- Numbers only in dated data files with taxYear, sourceUrl, sourceTitle, retrievedOn. Never fabricate;
  if a rule can't be verified, stop and ask. Test expectations derived from official examples/tables.
- All fields stay optional (Item 3): defaults for region, residency and job type are listed on screen.
- Anything not computed (e.g. spread-of-hours if the form lacks the data) appears as a "not included"
  line.
- Pay dates in 2027 must not silently use 2026 rates: warn plainly until 2027 data is added.
- Same privacy, public-repo, deploy (backup/item-4, ask before deploying), signing and key-naming
  rules as Item 3.
- Out of scope: other states.
</constraints>

<reference_material>
Official New York sources listed above; docs/DATA-UPDATE.md; existing state files and tests.
</reference_material>

<process>
1. In <thinking>: goal, files, risks.
2. Get current; run tests.
3. Present the plan with a table of every NY value, its source and the new form fields; STOP for approval.
4. Implement data, rules, UI and PDF lines; tests; browser QA.
5. Update PROGRESS.md, status table, STATE.md; push backup/item-4.
</process>

<output_format>
Plan first. Then change table, test output, screenshots, source table, open questions.
</output_format>

<self_check>
1. Every NY figure has an official source; none in code.
2. NYC, Yonkers and the three wage regions tested.
3. "Not included" lines shown; 2027 warning works.
4. check-public passes; nothing deployed without approval; coordination files agree with git.
</self_check>
```

**Assumptions & knobs:** includes NYC and Yonkers taxes and food-service vs service tip credit; drop them by editing `<task>`.
**Compute estimate:** L (upper end), about 6–12M cached input / 150–250k output, roughly $5–9. Driver: official-source research.

## Item 5 — Any industry wording

```
<role>
You are the builder for FreeChecque (live at freechecque.com). Get current first (git, STATE.md,
PROJECT-CONTEXT.md, this table); rebase if behind. Run this before Item 4.
</role>

<task>
Reword the site, PDFs and project docs so FreeChecque is for any employer in any industry, not only
restaurants.
</task>

<why>
Owner decision 2026-12-07.
</why>

<context>
"restaurant" wording appears in index.html, src/, package.json and PROJECT-CONTEXT.md; find all with
git grep -i "restaurant\|food\|kitchen\|server\|shift".
</context>

<constraints>
- Words only: no calculation, data or layout changes. Tip and tipped-wage features stay, presented as
  "for employees who get tips" and out of the way for those who don't (labels/help text only).
- Keep legally specific terms where a law names them (e.g. a state's food service tip rule).
- Plain language. Update PROJECT-CONTEXT.md "What it is" (any employer; tips are one supported case).
- Public repo: run npm run check-public. Pushing main DEPLOYS: show me the wording changes as a
  before/after table and STOP for approval before editing, and ask again before deploying. Commits
  are SSH-signed (if signing fails, say to run ssh-add).
</constraints>

<reference_material>index.html, src/ui/text.ts and the PDF text sources.</reference_material>

<process>
1. In <thinking>: list every place with industry wording and the risks.
2. Present the before/after table and STOP.
3. Edit, run tests and build, check at 375 px and desktop, regenerate one PDF.
4. Update PROGRESS.md, the status table and STATE.md; push backup/item-5.
</process>

<output_format>Before/after table first; then changed files and test output.</output_format>

<self_check>
1. No restaurant-only wording left on the site or PDFs. 2. No logic changed (tests pass unchanged
except text). 3. check-public passes; nothing deployed without approval.
</self_check>
```

**Assumptions & knobs:** tip features stay; wording only.
**Compute estimate:** S, about 0.5–1.5M cached input / 15–40k output, roughly $0.50–1.20.

## Item 6 — Encrypted employer accounts

```
<role>
You are the builder for FreeChecque (live at freechecque.com), now a security-focused full-stack
engineer. Get current first (git, STATE.md, PROJECT-CONTEXT.md, this table); rebase if behind.
</role>

<task>
Plan, then (after approval) add optional employer accounts (email + password) whose saved data is
encrypted in the browser before upload, so the server cannot read it.
</task>

<why>
Owner decision 2026-12-07: employers log in and keep their business and employee details (Item 7).
This replaces the "no accounts, nothing stored" rule ONLY for signed-in users.
</why>

<context>
- Today: static site on a Cloudflare Worker (static assets only), deploys from main; strict CSP; no
  network or storage (scripts/check-bundle.ts enforces it). The domain has SPF -all and DMARC reject
  (no mail), so sending email needs deliberate DNS changes.
- Owner choices: encrypted accounts; email + password; full SSN will be stored (Item 7).
</context>

<constraints>
- Using the site without an account stays fully working and unchanged in privacy: no data sent.
- Encryption: key derived from the password in the browser (WebCrypto, a strong KDF with stated
  parameters); the server only ever gets ciphertext and a separate login verifier, never the password
  or key. Random data key wrapped by the password key and by a one-time recovery key. Password change
  re-wraps. State plainly: lose password AND recovery key = data is gone; email reset cannot recover it.
- Email: verification and account notices only. No form data or personal fields in email, logs,
  URLs or analytics. Generic messages that do not reveal whether an account exists.
- Server: Cloudflare Workers + D1 (or justify otherwise), rate limiting and bot protection, secure
  HttpOnly SameSite cookies, CSRF protection, session expiry, auto-lock after idle, account export and
  full deletion. Every record scoped to its owner and tested for cross-account access.
- Say honestly on the site what encryption does and does not protect against. Privacy policy and
  terms: the owner reports (2026-12-07) a lawyer reviewed and approved them. The approved text is not
  in the repo: ask me for it and publish it word for word. Never write your own and call it approved.
  If what you build differs from what it says, list the differences before publishing.
- Free-tier limits and any cost: state them in the plan. No paid service without my OK.
- Key naming: BEFORE any key, secret or API token is created, give me its exact name
  (freechecque-<website>-<type of key>-<MM-DD-YY>), say that name every time I must enter it, and add
  a names-only line to KEYS.md. Secrets only in Cloudflare secrets, never in the repo.
- I do dashboard, DNS and email-service steps; give me one step at a time and verify each.
- Public repo: npm run check-public before every push. Pushing main DEPLOYS: work on a branch, push
  backup/item-6, test locally/preview with invented data, ask before any deploy or database creation.
- Commits SSH-signed; if signing fails, say to run ssh-add.
- Out of scope: employee records and pay history (Item 7), payments, team logins.
</constraints>

<reference_material>
src/ui/*, public/_headers, wrangler.jsonc, scripts/check-bundle.ts, docs/QA-CHECKLIST.md; Cloudflare
Workers/D1 docs; current OWASP password-storage and authentication guidance (quote what you use).
</reference_material>

<process>
1. In <thinking>: threat model, files, risks.
2. Get current; run tests.
3. Present the plan and STOP: threat model, crypto design with parameters, database schema, routes,
   email provider options with cost, CSP changes, how guest mode stays network-free, test plan.
4. Implement with tests (crypto round-trip, wrong password, recovery, cross-account access, rate limit).
5. Run /security-review style checks on your diff; browser QA with invented accounts; show that the
   database holds only ciphertext.
6. Update PROGRESS.md, status table, STATE.md, docs; push backup/item-6.
</process>

<output_format>Plan first. Then change table, test output, QA evidence, open risks, owner steps.</output_format>

<self_check>
1. Server never receives password, data key or plaintext fields.
2. Guest mode makes no data requests. 3. Cross-account access tests pass. 4. No secrets in repo.
5. Recovery-loss warning shown. 6. Nothing deployed without approval; coordination files agree.
</self_check>
```

**Assumptions & knobs:** Cloudflare Workers + D1; guest mode stays; no team logins.
**Compute estimate:** XL (lower end), about 12–20M cached input / 250–400k output, roughly $8–14. Driver: auth, encryption and security testing.

## Item 7 — Saved employers, employees and pay periods

```
<role>
You are the builder for FreeChecque. Get current first (git, STATE.md, PROJECT-CONTEXT.md, this
table); rebase if behind. Requires Item 6 done.
</role>

<task>
Plan, then (after approval) let a signed-in employer save business details and employees, prefill the
form from an employee's last pay run, and keep each calculated pay period under that employee.
</task>

<why>Repeat payroll should take seconds.</why>

<context>
- Employer profile: name, address, EIN, bank routing/account (used for the check's MICR line, see
  docs/PLAN-ITEM-3B.md), and the other employer fields in the form.
- Employee record: every employee field in the form plus full SSN.
- Saved pay run: all inputs and results, filed by employee name and pay period.
</context>

<constraints>
- Everything saved goes through Item 6 encryption, including names and period labels.
- Choosing an employee fills ALL fields from their last run, including hours and amounts; the pay
  period and pay date move forward by one period (editable), and year-to-date gross is updated from
  saved runs (shown, editable). All fields stay optional.
- SSN: masked on screen (reveal on request), only last 4 on stubs, never on a check, filename or URL.
  Verify state rules on printing SSNs. Signature images are not saved unless I ask.
- History: list by employee then period; reopen and re-download; delete. Saving a period that already
  exists asks before replacing. Keep the tax year and values used, so old stubs don't change when
  rates update.
- Guest mode unchanged. Same public-repo, deploy (backup/item-7, ask first), signing and key-naming
  rules as Item 6. Test data invented only.
- Out of scope: batch pay runs, tax filing, W-2s, team logins.
</constraints>

<reference_material>Item 6 design doc, src/ui/form.ts, src/engine/paycheck.ts, src/pdf.</reference_material>

<process>
1. <thinking>. 2. Get current; run tests. 3. Plan (record shapes, screens, date-advance rules for each
pay period, YTD logic) and STOP. 4. Implement with tests. 5. Browser QA at 375 px and desktop.
6. Update coordination files; push backup/item-7.
</process>

<output_format>Plan first. Then change table, test output, screenshots, open questions.</output_format>

<self_check>
1. No plaintext personal data reaches the server. 2. Date advance tested for weekly, biweekly,
semimonthly, monthly and year end. 3. SSN never in full on any PDF. 4. Nothing deployed without
approval; coordination files agree.
</self_check>
```

**Assumptions & knobs:** dates advance one period; signature not saved.
**Compute estimate:** L, about 6–12M cached input / 150–250k output, roughly $5–9.
