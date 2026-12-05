# Item 1 plan: Foundation, federal engine, tipped-wage engine

Status: APPROVED with defaults (2026-11-28) and BUILT. Deviation: daily pay period left out of the engine (its official table could not be reproduced, see docs/DATA-UPDATE.md). Payroll/ left in place, git-ignored (not moved).

## 1. Sources (checked 2026-11-28)

| Value (2026) | Figure | Source (primary) | Where |
| --- | --- | --- | --- |
| Pub. 15-T edition | "For use in 2026" | https://www.irs.gov/publications/p15t | title |
| Worksheet 1A line 1g | $12,900 MFJ / $8,600 otherwise (0 if Step 2 checked) | Pub. 15-T | sec. 1, Worksheet 1A |
| Annual percentage tables | 6 schedules x 8 rows (MFJ / Single-MFS / HoH, standard + Step 2 checkbox) | Pub. 15-T | sec. 1, "2026 Percentage Method Tables for Automated Payroll Systems" |
| Pay periods per year | weekly 52, biweekly 26, semimonthly 24, monthly 12, daily 260 | Pub. 15-T | Table 3 |
| FIT rounding | nearest whole dollar, under 50c dropped, used consistently | Pub. 15-T | Introduction, "Rounding" |
| Tips/overtime deduction | does not change the method; only via the employee's new W-4 | Pub. 15-T + Pub. 15 | What's New |
| SS rate / wage base | 6.2% / $184,500 | Pub. 15 (2026) sec. 9; IRS Topic 751 | "Tax rates and the social security wage base limit" |
| Medicare rate | 1.45%, no wage base | Pub. 15 sec. 9 | same |
| Additional Medicare | 0.9% on wages over $200,000 in the calendar year, any filing status, employee only | Pub. 15 sec. 9; IRS Topic 560 | "Additional Medicare Tax withholding" |
| Tips | taxable wages when reported; $20/month rule; ordering rule; uncollected SS/Medicare to W-2 box 12 A/B | Pub. 15 sec. 6 | "Tips", "Ordering rule", "Reporting tips" |
| Service charges | wages, not tips | Pub. 15 sec. 7; DOL Fact Sheet #15 | |
| Federal minimum wage | $7.25 (since 2009-07-24) | https://www.dol.gov/agencies/whd/minimum-wage | |
| Tipped cash wage / max tip credit | $2.13 / $5.12 | https://www.dol.gov/agencies/whd/fact-sheets/15-tipped-employees-flsa | Fact Sheet #15 (Nov 2024) |
| Make-up pay | employer pays the difference each workweek | Fact Sheet #15 | |
| Overtime, tipped | based on full minimum wage; tip credit per OT hour = straight-time hour | Fact Sheet #15 | |
| Tipped employee | more than $30/month in tips | Fact Sheet #15 | |

I checked the 48 table rows myself against the IRS HTML text. They match, and each base amount is consistent with the bracket below it.
One gap: ssa.gov refused automated fetching. The $184,500 wage base is stated in Pub. 15 and Topic 751 (both IRS), so I use IRS as the source.

## 2. Stack (dev-only dependencies; zero runtime dependencies)

- **TypeScript** (types catch cents/dollars mix-ups). **Vitest** (test runner; pulls in Vite, which Item 2 needs anyway).
- No other packages. Money math uses built-in `BigInt`, with no decimal library.
- Estimated `node_modules` size is 60 to 90 MB, under the 200 MB flag. It lives in the project folder and syncs with the vault. I can remove it when the project is idle, and `npm ci` restores it.
- Install cache: `npm ci --cache "$TMPDIR/npmcache-freechecque"`.

## 3. Folder layout

```
.gitignore            Payroll/, PROMPT-FOR-PROMPT-ENGINEER.md, node_modules/, dist/, .DS_Store
package.json  tsconfig.json  vitest.config.ts
data/2026/federal.json              income tax tables, FICA, pay periods, rounding
data/2026/federal-tipped-wage.json  minimum wage, cash wage, tip credit, OT multiplier, $30 rule
src/engine/money.ts        cents + exact rational helpers, rounding functions
src/engine/data.ts         loads and validates data files (hand-written checks, no schema lib)
src/engine/federal-income-tax.ts
src/engine/fica.ts
src/engine/tipped-wage.ts
src/engine/paycheck.ts     combines all of the above + ordering rule -> one result
tests/2026/*.test.ts       one file per engine part, derivation in comments
scripts/diff-years.ts      prints every value that changed between data/2026 and data/2027
docs/DATA-UPDATE.md        January refresh checklist
```

## 4. Data-file schema (sample header)

```json
{
  "schemaVersion": 1,
  "taxYear": 2026,
  "sourceTitle": "Publication 15-T (2026), Federal Income Tax Withholding Methods",
  "sourceUrl": "https://www.irs.gov/publications/p15t",
  "retrievedOn": "2026-11-28",
  "sources": {
    "p15t": { "title": "Pub. 15-T (2026)", "url": "https://www.irs.gov/publications/p15t", "retrievedOn": "2026-11-28" },
    "p15":  { "title": "Pub. 15 (2026), Circular E", "url": "https://www.irs.gov/publications/p15", "retrievedOn": "2026-11-28" }
  },
  "rounding": { "incomeTax": "nearest-dollar-half-up", "src": "p15t", "section": "Introduction > Rounding" },
  "payPeriodsPerYear": { "weekly": 52, "biweekly": 26, "semimonthly": 24, "monthly": 12, "daily": 260, "src": "p15t", "section": "Table 3" },
  "worksheet1A": { "line1g": { "mfj": "12900.00", "other": "8600.00" }, "src": "p15t" },
  "annualPercentageTables": {
    "standard": { "mfj": [ { "atLeast": "0.00", "lessThan": "19300.00", "base": "0.00", "rate": "0.00", "over": "0.00" } ] },
    "step2Checkbox": { }
  },
  "fica": { "socialSecurityRate": "0.062", "socialSecurityWageBase": "184500.00", "medicareRate": "0.0145",
            "additionalMedicareRate": "0.009", "additionalMedicareThreshold": "200000.00", "src": "p15", "section": "9" }
}
```
Amounts and rates are **strings**, so no float ever enters the system. The loader converts them to integer cents and exact fractions. It fails loudly on a missing `taxYear`, `sourceUrl` or `retrievedOn`, an unsorted bracket, or a gap between brackets.

## 5. Engine signatures (pure functions, no DOM, no I/O)

```ts
type Cents = bigint;
type PayFrequency = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly' | 'daily';
interface W4 { filingStatus: 'single_mfs' | 'mfj' | 'hoh'; step2Checked: boolean;
  step3Credits: Cents; step4aOtherIncome: Cents; step4bDeductions: Cents; step4cExtra: Cents; exempt?: boolean }

federalIncomeTax(wages: Cents, freq: PayFrequency, w4: W4, d: FederalData)
  -> { withholding: Cents, lines: Worksheet1ALines }          // every worksheet line, for audit

fica(input: { wages: Cents, ytdWagesBefore: Cents }, d: FederalData)
  -> { socialSecurity, medicare, additionalMedicare, ssTaxableWages, ... }

tippedWorkweek(input: { straightHours, overtimeHours, cashRatePerHour, tipsReceived, serviceChargesPaid }, t: TippedData)
  -> { straightPay, overtimePay, tipCreditPerHour, tipCreditTaken, makeUpPay, regularRate, warnings[] }

paycheck(input: { freq, w4, workweeks[] | salary, tips{cash, charged, paidOnCheck}, ytd }, data)
  -> { earnings[], taxes[], uncollectedSS, uncollectedMedicare, netPay, warnings[] }
```

Tipped-wage rules:
- tip credit per hour = min(max credit, minimum wage − cash rate), and never below 0
- tip credit taken = tip credit per hour × all hours
- make-up pay = max(0, tip credit taken − tips received), per workweek
- OT pay per hour = 1.5 × regular rate − tip credit per hour, where regular rate = cash rate + tip credit per hour + service-charge share (DOL: service charges are in the regular rate)
- warning if tips are under $30/month; warning if a cash wage is below $2.13

Paycheck ordering rule (Pub. 15 sec. 6), applied when employer-paid funds run short:
1. withhold on regular wages
2. withhold SS/Medicare on tips
3. withhold income tax on tips

Any shortfall is reported as uncollected (W-2 box 12 A/B), and net pay is never negative. Tips are taxed with income tax as regular wages (combined with the period's pay).

## 6. Rounding

| What | Rule | Basis |
| --- | --- | --- |
| Income tax | Exact math through Worksheet 1A; round the final per-period amount (line 4b) to the nearest dollar, half up | Pub. 15-T "Rounding" (optional, applied consistently; matches the wage-bracket tables) |
| SS, Medicare, Add'l Medicare | per-period amount to the nearest cent, half up | standard practice; I will look for an IRS citation during the build and record it, or flag that none was found |
| Wage lines (e.g. OT $5.755/h) | each earnings line to the nearest cent, half up | no federal rule found; house rule, recorded in the data file and the docs |

## 7. Tests (each expectation derived in a comment, nothing invented)

1. **Income tax vs. official wage-bracket tables.** The weekly wage-bracket rows in Pub. 15-T sec. 2 are worked at the row midpoint, so the percentage method at that wage must give the table's figure. For the weekly $485–$495 row (midpoint $490), annual = $25,480:
   - MFJ std: 25,480 − 12,900 = 12,580, which is under 19,300, so **$0**
   - MFJ box: 10% × (25,480 − 16,100) = 938 / 52 = 18.04, so **$18**
   - HoH std: 10% × (16,880 − 15,550) = 133 / 52 = 2.56, so **$3**
   - HoH box: 885 + 12% × 4,555 = 1,431.60 / 52 = 27.53, so **$28**
   - Single std: 10% × (16,880 − 7,500) = 938 / 52 = 18.04, so **$18**
   - Single box: 620 + 12% × 11,230 = 1,967.60 / 52 = 37.84, so **$38**

   All six match the official row ($0 / $18 / $3 / $28 / $18 / $38). The $985–$995 row also checks: Single std **$77**, MFJ std **$37**. I'll add about 4 more rows (biweekly, monthly) taken from the official tables.
2. **Worksheet 1A by hand.** Cases with Step 3 credits, 4(a), 4(b), 4(c), the zero floor, and exempt. Each walks the worksheet lines.
3. **FICA.**
   - $1,000.00 gives SS $62.00 and Medicare $14.50.
   - YTD $184,000 + $1,000 means SS applies to $500 only: **$31.00**.
   - YTD $199,500 + $1,000 means Add'l Medicare applies to $500: **$4.50**.
   - Above the wage base, SS is $0.
4. **Tipped workweek** (rules from Fact Sheet #15; DOL gives no numeric example, so these are worked from its rules):
   - 40 h at $2.13 with $300 tips: credit $204.80, cash $85.20, make-up $0.
   - Same with $150 tips: make-up **$54.80**.
   - 45 h: straight $85.20, OT 5 × (10.875 − 5.12) = $28.775, which rounds to **$28.78**. Check: 85.20 + 28.775 + 5.12 × 45 = 344.375 = 40 × 7.25 + 5 × 10.875.
5. **Ordering rule.** A server with $2.13 cash wage and large tips. Withholding goes beyond the check, and the shortfall lands in uncollected A/B.
6. **Data validation.** A bad file fails to load (missing source, gap between brackets).

## 8. January update (docs/DATA-UPDATE.md)

1. Copy `data/2026` to `data/2027`.
2. Replace every value from the new Pub. 15-T, Pub. 15 and DOL pages, and set `retrievedOn`.
3. Run `scripts/diff-years.ts` and check each changed value against its source.
4. Add `tests/2027` with new wage-bracket cross-check rows.
5. Keep the old years so stubs for past periods still work.

## 9. Size estimate

About 15 source files and 6 test files, roughly 1,500 lines. Dev dependencies 60–90 MB. Band L, lower end, as planned.

## 10. Decisions needed from you

1. Approve this plan (stack, layout, rounding).
2. Commit the two template files (`PROMPTENGINEERTEMPLATE.md`, `BUILDERRESUMETEMPLATE.md`)? Recommended: yes. `PROMPT-FOR-PROMPT-ENGINEER.md` and `Payroll/` are ignored in any case.
3. Pre-tax deductions (401(k), Section 125): recommended **later item**, not Item 1.
4. Tips income-tax method: combine with regular wages only (recommended). The 22% flat-rate option can come later if asked.
5. Daily pay period: supported in the engine (free, Table 3), hidden in the UI.
6. Recommended: move `Payroll/` out of this folder before `git init` (you do it, or say so and I will).
7. Not covered in Item 1 (by design): the "additional overtime tip credit", partial workweeks split across semimonthly/monthly periods (the engine takes whole workweeks; Item 2 decides the UI), and state rules.
