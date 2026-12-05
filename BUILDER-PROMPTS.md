# BUILDER-PROMPTS — FreeChecque

| # | Item | Status | Date | Commit |
| --- | --- | --- | --- | --- |
| 1 | Foundation + federal engine + tipped-wage engine (L) | DONE (50 tests pass; see PROGRESS.md) | 2026-11-28 | see git log |
| 2 | New repo + naming cleanup + form UI + results screen + no-income-tax states (L) | DONE (85 tests + browser QA; see PROGRESS.md) | 2026-12-05 | see git log |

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
