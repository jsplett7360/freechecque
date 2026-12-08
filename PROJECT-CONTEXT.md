# PROJECT-CONTEXT.md — FreeChecque

Canonical facts + house rules. Prompt engineer and builder read this first. Last verified: 2026-11-28.

## What it is
A free, static website where any US employer, in any industry, enters one employee's pay details and gets ONE downloadable PDF: employee pay stub, employer pay stub, and a printable check (front + back with endorsement area). Everything is calculated in the visitor's browser. Tips are one supported case (tipped employees, tip credit, tipped minimum wage, tip reporting, FICA on tips), alongside hourly pay, overtime and per-state rules. Estimates only, not tax or legal advice.

## Name and domain (DECIDED 2026-11-29)
- Domain: **freechecque.com** (bought by the user; note the "cque" spelling). This is the main and only project domain. NO work on the old .today domains (freecheck.today, freechecks.today): not referenced, not configured, not bought.
- Pages address to try: `freechecque.pages.dev` (looked free 2026-11-29; certain only at project creation). Creating the Pages project and DNS need the user's explicit OK.
- Brand name: **FreeChecque** (decided 2026-11-29; replaces the working name). Use it in the page title, header and every PDF. Keep the "cque" spelling in all URLs and copy.
- Superseded: .today domains dropped for renewal cost.

## Owner decisions 2026-12-07 (supersede older text below)
- For any employer in any industry; tips are one supported case.
- Optional encrypted accounts (email + password, data encrypted in the browser, server cannot read it) with saved employer profile, employees (full SSN, printed as last 4 only) and pay runs. The "no accounts / no storage" rules now apply to guest use only.

## Layout & key files (planned, nothing built yet)
- `data/<taxYear>/` dated tax and wage tables as JSON, each with `taxYear`, `sourceUrl`, `sourceTitle`, `retrievedOn`. No tax numbers in UI code.
- `src/engine/` pure calculation functions (no DOM), unit tested.
- `src/pdf/` PDF drawing (stub x2, check front/back). `src/ui/` form + results.
- Layout reference: the user's own restaurant paystubs, path in git-ignored `LOCAL-NOTES.md` (employee-only stub: Menlo/monospace, Letter page, teal #1f4d47 header rule, earnings table left / deductions table right, net pay line). LAYOUT ONLY. Those files hold real people's pay data: never copy names, amounts, addresses or numbers into this project.

## Coordination files
All in this folder: STATE.md, PROGRESS.md, BUILDER-PROMPTS.md, ROADMAP.md, KEYS.md.

## Build / deploy
Static build (Vite; `npm run build`, output `dist/` on Cloudflare, `$TMPDIR/freechecque-dist` locally), hosted as the Cloudflare Worker `freechecque` (static assets only, free plan) at https://freechecque.com. Workers Builds is connected to GitHub: build `npm run build`, deploy `npx wrangler deploy`, which reads `wrangler.jsonc` (uploads ./dist, unknown paths 404, no workers.dev or preview URLs). Custom domain, the www and http redirect rules and DNS live in the Cloudflare dashboard (owner's side, no API token). GitHub repo `jsplett7360/freechecque` is PUBLIC (owner approved 2026-11-29); started with a fresh single-commit history, older development history kept privately (local branch `old-history`, old private repo `free-checks-today`, untouched). Run `npm run check-public` before every push. Pushing `main` deploys: builders push `backup/item-N` until the owner approves a deploy.

## House rules for any change
- Privacy: no accounts, no server storage, no logging of any form value, no analytics on form fields, no third-party scripts, fonts or CDNs at runtime, no network calls carrying form data. Employee names, SSN fragments, bank numbers never leave the device. Say this plainly on the page. Strict CSP.
- Never store account or routing numbers anywhere (not localStorage, not URL, not logs).
- Tax data only from official sources (IRS Pub. 15-T, Pub. 15, SSA, DOL, state revenue departments). Each table records its source URL and tax year. Tax year printed on every PDF. Annual update procedure documented (every January).
- Never fabricate rates, thresholds or test expectations. If a number can't be verified from an official source, stop and ask.
- Disclaimer on the site and on every PDF page: estimates only, not tax or legal advice, verify with a payroll professional.
- Plain language, mobile-first, fast, minimal dependencies (privacy and supply-chain risk).
- Plan-first on every item.
- Scratch/caches go in the session scratchpad or $TMPDIR, never in this folder (it is an encrypted, cloud-synced folder). Flag anything over 200 MB.
- Commits are SSH-signed. If signing fails, STOP and tell the user to run `ssh-add`. Never disable signing, never ask for a passphrase.
- Key naming: `freechecque-<website>-<type>-<MM-DD-YY>`; give the exact name BEFORE anything is created, say it every time the user must enter it, add a names-only line to KEYS.md. Private keys also go in the user's password manager.

## Real pay data in this folder
`Payroll/` holds copies of real people's paystubs (reference only). It must NEVER be committed or pushed: first `.gitignore` entry in Item 1, and `git status` must show it untracked/ignored before any push. Prefer moving it out of the repo folder.

## Never touch without explicit approval
Domain purchase, GitHub repo creation/visibility, Cloudflare project creation, DNS, deploys, making the repo public, anything with keys or tokens.

## Commonly gotten wrong
- Federal tipped cash wage ($2.13) and tip credit rules are floors; many states differ (some have no tip credit). Verify per state from the state labor department.
- Tip credit needs make-up pay: if cash wage + tips < full minimum wage, the employer owes the difference.
- Overtime for tipped employees is based on the full minimum wage minus the tip credit, not the $2.13 cash wage. Some states have daily overtime.
- Tips are subject to FICA. Service charges are wages, not tips.
- SS wage cap and the 0.9% Additional Medicare tax depend on year-to-date wages: a stub needs a YTD gross input for those to be right.
- 2026: the federal "no tax on tips" deduction is claimed on the employee's return and does NOT change withholding (per IRS; builder re-verifies). Tips and qualified overtime are reported separately on the 2026 Form W-2.
- Pub. 15-T applies to 2020-or-later Form W-4 only. Pre-2020 W-4 is out of scope (say so).
- State and local taxes beyond income tax (SDI, PFML, WA Cares, local EIT, city taxes) are separate. Flag clearly when a state's extras are not included.
- Misuse risk: pay-stub generators get used to fake income proof. Terms of use and page copy must say stubs are for real payroll records only. No "verified" or official look-alike branding.

## Tracks
tax-engine · tipped-wage-rules · state-data · pdf-output · ui · privacy/security · deploy · research · docs

## Required commit trailer
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com> (builder; use the trailer the builder's own environment gives if different).

## Legal
- 2026-12-07: owner reports a lawyer reviewed and approved the privacy policy and terms. The approved text is not yet in the repo.
