# Plan — Item 2: FreeChecque naming, new repo, form + results, no-income-tax states

Status: APPROVED with defaults (2026-12-05) and BUILT. See PROGRESS.md.
Starting point: HEAD c0be113 on main, 50/50 tests pass, typecheck clean (run 2026-11-29).

## 0. Approvals given so far, and how this plan uses them
- 2026-11-29 (prompt): new private GitHub repo `freechecque`; brand FreeChecque.
- 2026-11-29 (chat): "Approved for public repo, cloudflare and domain is bought."
  - **Repo:** created private first, pushed with clean history, checked (no `Payroll/`, no
    restaurant name, no secrets), THEN switched to public. Old repo `free-checks-today` stays private and untouched.
  - **Cloudflare:** Pages project `freechecque` connected to the repo, only after the site passes QA.
    The owner clicks the Git connection in the Cloudflare dashboard, so no API token is created.
  - **Domain:** freechecque.com is pointed at Pages once the first deploy works (see question Q3).

## 1. Housekeeping (A)
- Commit the prompt engineer's pending edits (BUILDER-PROMPTS, KEYS, PROGRESS, PROJECT-CONTEXT,
  ROADMAP, STATE) first, as their own commit.
- Rename: package.json `name` → `freechecque`, the description, and every old-brand / restaurant-name
  text in tracked files → FreeChecque. Old PROGRESS.md entries that name the restaurant are reworded to
  "the user's restaurant" (facts unchanged).
- Check with `scripts/check-public.sh` (reads the private terms from git-ignored LOCAL-NOTES.md) → no matches.

## 2. Stack
- **Vanilla TypeScript + DOM, no framework.** The UI is one form and one results view; a framework adds
  ~40–150 KB and supply-chain risk for no gain.
- **Vite 8 as the build tool** (dev only, exact version). Vitest 5 already installs it, so this adds no new
  packages. It compiles TS, inlines the JSON data at build time (no runtime fetch) and hashes file names.
- **Runtime dependencies: 0.** Fonts are system fonts only.
- **Build output:** locally `$TMPDIR/freechecque-dist` (never in the vault). On Cloudflare (`CF_PAGES=1`), `dist/`.
- Estimated page weight: under 60 KB total, including all 2026 data.

## 3. Folder layout (new files *)
```
index.html*              form + results (one page)
public/_headers*         Cloudflare security headers (CSP etc.)
public/robots.txt*
src/ui/*                 main.ts, form.ts (read + validate), results.ts (render), format.ts, styles.css
src/engine/state.ts*     state rule mechanism (pure)
src/engine/paycheck.ts   gains: state + per-workweek dates
data/2026/states/FL.json* NV.json* TN.json* TX.json* WA.json*
tests/2026/states.test.ts*  tests/2026/paycheck-state.test.ts*
docs/QA-CHECKLIST.md*    browser QA steps
```

## 4. State data schema (sample: FL)
```json
{
  "schemaVersion": 1, "kind": "state", "state": "FL", "name": "Florida", "taxYear": 2026,
  "sourceTitle": "Florida minimum wage (FloridaCommerce) and Florida Constitution Art. X sec. 24",
  "sourceUrl": "https://floridajobs.org/florida-minimum-wage", "retrievedOn": "2026-11-29",
  "sources": { "flcommerce": {...}, "flconst": {...}, "dolTipped": {...}, "flconstTax": {...} },
  "incomeTax": { "type": "none", "src": "flconstTax", "note": "Florida has no personal income tax." },
  "wagePeriods": [
    { "from": "2026-01-01", "to": "2026-09-29", "minimumWage": "14.00", "minimumCashWageTipped": "10.98",
      "maximumTipCredit": "3.02", "src": "flconst" },
    { "from": "2026-09-30", "to": "2026-12-31", "minimumWage": "15.00", "minimumCashWageTipped": "11.98",
      "maximumTipCredit": "3.02", "src": "flcommerce" }
  ],
  "tippedEmployeeMonthlyTipsMoreThan": "30.00",
  "overtime": { "weeklyAfterHours": "40", "daily": null, "src": "dolState" },
  "notIncluded": [],
  "localMinimumWages": false
}
```
- `incomeTax.type` is `"none"` for these five. IL/NC/AZ will add `"flat"`, and later states will add `"table"`.
  Each type gets a small function; nothing is hard-coded per state.
- The loader validates: wage periods cover the whole tax year with no gaps or overlaps,
  cash wage + tip credit = minimum wage, and every `src` is listed in `sources`.

## 5. How a state plugs into paycheck()
- `effectiveWageRules(federalTipped, state, workweekEndDate)` → the same shape the tipped-wage engine
  already takes (`TippedWageData`: minimumWage, minimumCashWageTipped, maximumTipCredit,
  tippedEmployeeMonthlyTipsMoreThan, overtimeAfterHours, overtimeMultiplier). Rule: **whichever is
  better for the employee wins**:
  - minimum wage = the higher of federal and state
  - tip credit = the lower of the two
  - the $/month tips test = the higher of the two (TX state law says $20 and the FLSA says $30, so $30 applies)
- `paycheck(input, federal, tipped, state)`: each workweek gets an `endDate`, and the rules in force on that
  date are used. If a workweek spans a rate change (FL Sept 30), the **higher** rate is used for
  the whole week, with a warning. The result gains:
  - `state.incomeTax` (0, with the reason and source)
  - `state.notIncluded[]` (each with a plain-language line)
- No state rule lowers a federal result: the tipped-wage engine's overtime stays FLSA-based (service
  charges in the regular rate). WA excludes service charges from the regular rate, but federal law
  includes them, so the higher federal figure stands.

## 6. The five states: verified values (all retrieved 2026-11-29)
| State | Min wage 2026 | Tipped cash min | Max tip credit | Tips test | Overtime | Income tax | Not included (shown) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| FL | $14.00 to Sep 29; $15.00 from Sep 30 | $10.98; $11.98 | $3.02 | >$30 | weekly 40 | none | — |
| TX | $7.25 (federal, Labor Code 62.051) | $2.13 | $5.12 | state $20, federal $30 → $30 | weekly 40 | none | — |
| TN | $7.25 (no state law; federal) | $2.13 | $5.12 | >$30 | weekly 40 | none | — |
| NV | $12.00 | $12.00 (no tip credit) | $0 | n/a | weekly 40 **+ daily over 8 if paid < 1.5 × min ($18.00)** | none | — |
| WA | $17.13 | $17.13 (no tip credit) | $0 | n/a | weekly 40, no daily | none | PFML premium, WA Cares premium, L&I workers' comp employee share, city minimum wages (Seattle, SeaTac, Tukwila, Renton, Bellingham, Everett, Burien, unincorp. King County) |

Sources read:
- **DOL WHD tables:** the state minimum wage table ("Updated November 5, 2026") and the tipped table, at
  dol.gov/agencies/whd/minimum-wage/state and dol.gov/agencies/whd/state/minimum-wage/tipped.
- **Washington:**
  - L&I news 25-27 and the minimum wage page: $17.13 from Jan 1, 2026; "Businesses may not use tips and
    service charges … as part of an employee's hourly minimum wage"
  - L&I overtime page: no daily overtime
  - WA DOR: "Washington does not currently have an individual income tax"
- **Florida:**
  - FloridaCommerce page: "$15.00 per hour will be effective from September 30, 2026, to December 31, 2027"
  - Florida Constitution Art. X sec. 24: $1 steps to $15.00 on Sept 30, 2026, which makes Jan 1–Sep 29, 2026 $14.00;
    tip credit = "the allowable FLSA tip credit in 2003"
  - DOL tipped table: $3.02 credit, $11.98 cash
- **Texas:** Labor Code ch. 62, read in the browser: 62.051 adopts the federal minimum; 62.052 says "more than $20 a month in tips".
- **Tennessee:** DOL state table: "No state minimum wage law … must pay the current Federal minimum wage of $7.25".
- **Nevada:** DOL state table: $12.00, and "Employees earning less than 1.5 times the state minimum wage are entitled to
  premium pay for hours worked in excess of 8 in a single day or 40 in a single week". Listed under "full
  state minimum wage before tips".

Gaps, to close during the build:
- labor.nv.gov, the Nevada Legislature site, FloridaCommerce PDFs, twc.texas.gov and tn.gov reject automated
  and in-app browser access. Where the state's own page could not be read, the DOL table is used (the prompt allows
  "state labor department or DOL") and the data file says so.
- No-income-tax confirmations: WA done. FL/TX/NV/TN to be confirmed from their revenue departments or
  constitutions during the build. If none can be read, the build stops and asks.
- WA PFML and WA Cares rates are NOT needed: they are shown as "not included", not computed.

## 7. Form (one page, mobile-first)
Sections, in order:
1. **Who:**
   - employer name, employer address, employee name (all `autocomplete="off"`)
   - state (FL/NV/TN/TX/WA; others listed as "coming soon", not selectable)
2. **Pay period:** frequency (weekly/biweekly/semimonthly/monthly), period start, period end, pay date.
   Pay date must be in 2026 (the only tax year with data); any other year gives a plain error.
3. **Pay:**
   - pay type: hourly or tipped (cash wage)
   - rate per hour
   - for each workweek in the period, hours worked and the workweek's last day. The default number of rows
     comes from the frequency (1/2/2/4), with add/remove buttons, max 6.
   - The engine splits regular and overtime hours itself; the result shows the split. This replaces typing an
     "overtime hours" number, which is error-prone. Exception: Nevada daily overtime (Q2).
4. **Tips:** cash tips reported; credit-card tips paid on this check; service charges (optional, with help
   text that service charges are wages, not tips).
5. **W-4 (2020 or later):** filing status, Step 2 box, Step 3, 4(a), 4(b), 4(c), exempt. A note says
   pre-2020 W-4s are not supported.
6. **Year to date:** Social Security/Medicare wages paid this year before this check (for the $184,500 cap and
   the extra 0.9% Medicare).
7. **Other deductions (after tax):** up to 5 rows (label + amount).

Validation: money ≤ 2 decimals and ≥ 0; hours ≤ 168 per workweek; dates in order; every
error appears next to its field and in a summary at the top with links. Nothing is sent anywhere:
the "Calculate" button runs in the page, and there is no `<form action>`.

## 8. Results screen
- **Header:** employer, employee, state, period, pay date, **tax year 2026**.
- **Earnings table:** regular hours × rate, overtime hours × OT rate, minimum wage make-up (tip credit
  shortfall), service charges, card tips paid, cash tips (reported, not paid by employer), gross.
- **Taxes:** each line with a one-line "why":
  - federal income tax (W-4 method, Pub. 15-T Worksheet 1A)
  - Social Security 6.2% (shows the cap if hit)
  - Medicare 1.45%
  - extra Medicare 0.9%
  - state income tax $0 ("Florida has no state income tax")
- **Uncollected tax box** (when tips are larger than the wages): what goes on W-2 box 12 A/B.
- **Other deductions → Net pay** (large).
- **Warnings** in plain words: tip-credit make-up paid, cash wage below the tipped minimum, workweek spans a
  rate change, not a tipped employee this month, etc.
- **"Not included for <state>"** lines, always shown for WA, plus the local minimum wage note.
- **Disclaimer** here and in the footer: estimates only, not tax or legal advice, check with a payroll
  professional. Pay stubs are only for real payroll records. Also: "Everything stays on your device.
  Nothing you type is sent or saved."
- A **Known limits** link: FICA rounds to the cent (house rule), no daily pay period, no pre-2020 W-4, no
  pre-tax deductions yet.

## 9. Privacy and security
- **`public/_headers`, for all paths:**
  - `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self';
    manifest-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`
  - `Referrer-Policy: no-referrer`
  - `X-Content-Type-Options: nosniff`
  - `Permissions-Policy` denying camera, mic, geolocation, etc.
  - `Cross-Origin-Opener-Policy: same-origin`
- The same CSP goes in a `<meta>` tag (minus frame-ancestors) for local preview.
- **No storage:** no localStorage, sessionStorage, cookies, IndexedDB or URL params. A test greps the built JS for those APIs
  and for `fetch(`/`XMLHttpRequest`/`sendBeacon`.

## 10. Tests
- **Engine** (official derivation written in each test):
  - FL server, Oct 2026: $11.98 cash, tips cover → no make-up; OT rate = 1.5 × 15.00 − 3.02 = $19.48
  - FL Aug 2026: $10.98 cash, OT 1.5 × 14.00 − 3.02 = $18.02
  - FL server short on tips → make-up
  - FL workweek spanning Sep 30 → $15 rules + warning
  - TX $2.13 = federal case from Item 1, same numbers
  - TX $25 monthly tips → $30 threshold wins
  - TN same as federal
  - WA server $17.13, no tip credit; tips don't reduce wage; OT 1.5 × 17.13 = $25.695 → $25.70 per hour by the
    existing cent rule (check vs per-total rounding)
  - WA "not included" list present
  - NV $12.00 no credit; NV daily OT case (per Q2)
  - wage below state minimum → shortfall + warning
- **Data:** each state file validates; year coverage with no gaps; a mutation test (FL 15.00 → 14.00 fails tests).
- **UI logic:** form parsing and validation are pure functions, unit-tested (no DOM framework needed).
- **Browser QA** (docs/QA-CHECKLIST.md):
  - in the built-in browser at 375 px and desktop: each state once, the tipped short-tips case,
    validation errors, keyboard-only use, 200% zoom
  - screenshots
  - Network panel shows only same-origin GETs for the page's own files at load, and **zero requests** on Calculate

## 11. GitHub and Cloudflare (step 6+)
1. **Q1 history:** default = **fresh single-commit history** for `freechecque`, because older commits name the
   restaurant. The old repo keeps the full history, private.
2. `gh repo create freechecque --private`, push main, then check the remote tree with `git ls-tree -r`:
   no Payroll/, no restaurant name, no secrets. Then `gh repo edit --visibility public` (approved).
3. The owner connects Cloudflare Pages to the repo in the dashboard: project name `freechecque`, build
   `npm ci && npm run build`, output `dist`, Node 24. I give the exact clicks. No token is created; KEYS.md is unchanged
   unless a token turns out to be needed (name would be `freechecque-cloudflare-api-token-MM-DD-YY`, said first).
4. Custom domain freechecque.com + www, after the first deploy works and the headers are verified on the live URL.
5. Coordination files, `backup/item-2` push.

## 12. Questions (defaults in bold)
- **Q1 history for the public repo:** **fresh single commit (recommended)** / full history.
- **Q2 Nevada daily overtime** (official text could not be read; DOL summary only):
  - **(a) recommended:** per workweek, an extra "hours over 8 in a single day" field shown only for NV when the rate is
    under $18.00. Overtime hours = the larger of the daily total and the hours over 40 (no double counting), with a
    "verify with NRS 608.018" note.
  - (b) Nevada weekly overtime only, plus a visible "daily overtime not calculated" line.
- **Q3 domain:** where is freechecque.com registered? If it is at Cloudflare, DNS is one click. Otherwise you change the
  nameservers at the registrar (I give exact steps). This is only needed at the end.
- Defaults I will use unless you say otherwise:
  - a workweek spanning a rate change uses the higher rate
  - after-tax deductions only (pre-tax later)
  - the pay date must be in 2026
  - WA city minimum wages are shown as a warning, not computed

## 13. Size and risk
- **Size:** node_modules stays about 71 MB (Vite already present); the build is under 1 MB in $TMPDIR.
- **Main risk:** state sites block automated reads, so some values rest on DOL tables. Every data file names the
  exact source used, and docs/DATA-UPDATE.md gets a "check these in a normal browser" list.
