# Item 4 plan: New York

Status: APPROVED 2026-12-07 (owner: "Approve plan"). BUILT 2026-12-07; DEPLOYED 2026-12-07 (main 342afb3).
179 tests pass. See "Built: what differs from the plan" at the end.

## What the user gets

"New York" in the state list. With it: NY State income tax, NYC resident tax, Yonkers resident surcharge or
nonresident earnings tax, Paid Family Leave (PFL) and disability (DBL) deductions, NY minimum wage and tip
credit by region and job type, NY overtime, and spread-of-hours pay. Shown on screen and on the PDF stub.
Every new field is optional; each default is listed under "What we assumed".

## Values and sources (all go in data/2026/states/NY.json with taxYear, sourceUrl, sourceTitle, retrievedOn)

| Item | 2026 value | Official source |
| --- | --- | --- |
| NYS withholding | Method II exact calculation: Table A allowances (e.g. weekly single 0 = $142.30, +$19.25 each), Tables II-A..E single and married brackets (weekly single: 3.90% to $163, ... 7.35% from $5,104), Method III top rates 10.45% / 11.10% / 11.70% | NYS-50-T-NYS (1/26), pages 14, 17, 19, 22 (tax.ny.gov) |
| NYC resident tax | Method II: Table A (weekly single 0 = $96.15, +$19.25 each), brackets 2.05% to 4.25% | NYS-50-T-NYC (1/26), pages 24-26 |
| Yonkers resident | 16.75% of the NYS amount withheld | NYS-50-T-Y (1/26), section A and page with "Multiply by 16.75%" |
| Yonkers nonresident (works in Yonkers) | 0.50% of wages | NYS-50-T-Y (1/26), section B |
| IT-2104 | Filing status (single/HoH, married, married-withhold-at-single), allowances NYS (line 1) and NYC (line 2), extra amounts lines 3-5 | IT-2104 (2026) and its instructions: no IT-2104 -> employer "may use zero as your number of allowances" |
| Paid Family Leave | 0.432% of gross wages per pay period, annual maximum $411.91 | WCB press release "NYS Paid Family Leave Updates for 2026"; WCB form PFL-PayDeduction-notice-2026 |
| Disability (DBL) | 0.5% of wages, at most $0.60 a week; employer may, but need not, deduct | WCB "Disability Benefits" employer and employee pages (WCL sec. 209) |
| Minimum wage | NYC $17.00; Long Island & Westchester $17.00; rest of state $16.00 | NY DOL P700 (12/25); 12 NYCRR 146-1.2 (CR146) |
| Food service worker (wait staff, bartenders, bussers) | cash wage / max tip credit: NYC and LI-W $11.35 / $5.65; rest $10.70 / $5.30 | 12 NYCRR 146-1.3(b); DOL Part 146 summary (02/26) |
| Service employee (other tipped) | NYC and LI-W $14.15 / $2.85, tip threshold $3.65/h; rest $13.30 / $2.70, threshold $3.40/h (weekly average, else no tip credit) | 146-1.3(a), 146-3.3, 146-3.12 |
| Fast food employee | no tip credit; same minimums in 2026 | 146-1.3(c); Part 146 summary |
| Overtime | 1.5 x regular rate (before tip credit) minus tip credit, over 40 h a week | 146-1.4 (same result as our federal formula; tested with the reg's own example) |
| Spread of hours | each day the workday spans more than 10 h: one extra hour at the basic minimum wage, any pay rate, not in the regular rate | 146-1.6 |

## New form fields (shown only for New York)

| Field | Default if blank (listed) |
| --- | --- |
| Work region: New York City / Long Island & Westchester / Rest of the state | New York City (the higher minimum, so pay is never short) |
| Job type: food service worker / service employee / not tipped / fast food | Food service worker |
| Where the employee lives: NYC / Yonkers / elsewhere | Elsewhere (no NYC or Yonkers resident tax) |
| Works in Yonkers (checkbox, for nonresidents) | No |
| IT-2104 filing status | Single, as for a missing W-4 (house choice; IT-2104 instructions only cover allowances) |
| IT-2104 allowances: NYS (line 1), NYC (line 2) | 0 (IT-2104 instructions) |
| IT-2104 extra withholding: NYS, NYC, Yonkers (lines 3-5) | $0 |
| Employer deducts PFL / DBL (two checkboxes) | Both on |
| Per workweek: days with a workday spread over 10 hours | 0 |

PFL year cap: this check's PFL = min(0.432% of (YTD wages + this check), $411.91) minus the same for YTD
wages, i.e. it assumes earlier checks this year were deducted at 0.432% (listed). DBL: $0.60 per workweek.

## Engine and data

- data.ts: NY state file gets `incomeTax.type: "ny"` (tables as data), `regions` with wage periods per job
  type, `pfl`, `dbl`, `spreadOfHours`. No numbers in code.
- New src/engine/ny.ts: Method II/III per pay frequency, NYC, Yonkers, PFL, DBL. Withholding rounded to
  cents as the booklet examples do.
- state.ts: tip credit by region and job type (service employee: none in weeks below the tip threshold);
  spread-of-hours lines added as earnings ("Spread of hours").
- Results and PDF stub: separate lines for NY State tax, NYC tax, Yonkers tax, NY PFL, NY disability (DBL).

## "Not included" lines for New York

Call-in pay (146-1.5); uniform maintenance pay (146-1.7); meal and lodging credits (146-1.9); the
2-hour / 20% non-tipped work rule that removes the tip credit for a day (146-2.9); NY pay-stub notice items
beyond what the stub shows (Labor Law 195); local taxes other than NYC and Yonkers; resort hotels.

## 2027

A pay date in 2027 shows a plain warning that 2026 NY rates and tables were used, until 2027 data is added
(the 2027 NYS-50-T and PFL pages already exist; adding them is a separate item).

## Tests (from official examples)

NYS: the 8 worked examples in NYS-50-T-NYS (pages 16, 18). NYC and Yonkers: the worked examples in
NYS-50-T-NYC page 27 and NYS-50-T-Y. 146-1.4 overtime example. PFL cap crossing, DBL $0.60 cap, the three
regions, four job types, service-employee threshold, spread of hours, 2027 warning, all-blank NY form.

## Decided

Reported tips count as wages for PFL and DBL (owner, 2026-12-07: "Include tips"). Basis: WCB "0.432% of
their gross wages" and the PFL-5 form's gross wage including tips; the law text (WCL sec. 201) could not be read
automatically. The page says tips are included.

## Size and risk

L. About +10-15 KB of JS (tables are data). Biggest risk: typing errors in the tables, caught by the official
examples. Nothing deploys until you approve (backup/item-4).

## Built: what differs from the plan

- **Tip credit when the state minimum is higher (fix in state.ts).** The old rule took the lower of the
  federal ($5.12) and state tip credits, which would have made New York employers pay $11.88 cash instead
  of the legal $11.35. The federal $5.12 is measured against the federal $7.25, so the combined rule is now:
  required cash wage = the higher of federal ($2.13) and state; tip credit = minimum wage - that. Florida,
  Texas, Tennessee, Nevada and Washington give exactly the same numbers as before (all old tests unchanged).
- **Rounding.** Each amount is figured exactly and rounded once to the cent, half up. This matches every
  booklet example except two booklet slips, tested with comments: NYS single semimonthly (booklet rounds
  $12.4245 up: $258.51, ours $258.50) and NYS married semimonthly (booklet misprints 0.0707 as 0.070:
  $248.11, ours $248.12). Yonkers resident = exact State amount x 16.75%, which is what the booklet's own
  examples do ($599.08). Daily-payroll examples are not tested (daily pay is not supported).
- **Method III** is chosen by the annualized net (booklet note), so a semimonthly net just under Method II's
  last row limit can still be Method III (tested).
- **PFL formula:** this check = the lower of 0.432% x this check and ($411.91 - 0.432% x earlier wages this
  year), each rounded to the cent. Listed as an assumption when year-to-date wages are entered.
- **DBL cap:** $0.60 x workweek rows; with no rows, 52 / pay periods weeks (house rule).
- **Service employee threshold:** weekly tips / hours at least the threshold keeps the credit ("at least").
- **2027:** no separate warning was needed: the form already refuses pay dates and workweek dates outside
  2026 ("Only 2026 tax tables are loaded"), so no 2027 New York calculation can happen until 2027 data is added.
- **Hourly (not tipped) staff:** a blank job type means "not tipped", with no assumption line.
- **Pay stub:** shows "Tip credit claimed" in its notes for New York (146-2.3). Layout fix found in QA: the
  longer New York tax list pushed the "Continued on the back" line onto the disclaimer. Now the deductions
  table goes under the shorter column, and notes or assumptions that do not fit go to the back (all states).
- **Size:** JS 118.9 KB (38.7 KB gzipped), +31 KB raw / +9 KB gzipped, more than the +10-15 KB estimate
  (the NY tables and their source notes).
