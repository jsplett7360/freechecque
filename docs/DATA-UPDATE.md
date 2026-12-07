# January data refresh

Every number the engine uses lives in `data/<taxYear>/*.json`. Each new tax year gets its own folder, and old years stay so stubs for past pay dates still work.

## When
- The IRS usually posts the next year's Pub. 15-T in December. Check each December, and again in January for corrections.
- DOL minimum wage changes only when Congress changes it, but check every January anyway.
- If a mid-year law changes withholding, do an out-of-cycle refresh using the same steps.

## Steps
1. **Copy the folder:** copy `data/2026` to `data/2027`, then set `taxYear` to 2027 in every file.
2. **Pub. 15-T (2027),** https://www.irs.gov/publications/p15t (use the HTML edition: the PDF text cannot be extracted with the tools we have):
   - Section 1, Worksheet 1A, line 1g amounts (`worksheet1A`).
   - Section 1, Table 3 pay periods (`payPeriodsPerYear`).
   - Section 1, the six annual tables (`annualPercentageTables`): standard and Step 2 checkbox, for MFJ, Single/MFS and HoH. Copy all four columns of every row.
   - Introduction > Rounding (`rounding`).
   - Read "What's New" for any change to the worksheet itself. A new worksheet line means a code change, not only data.
3. **Pub. 15 (2027),** https://www.irs.gov/publications/p15:
   - Section 9: SS rate, SS wage base, Medicare rate, Additional Medicare rate and threshold (`fica`).
   - Section 6: tips ordering rule and W-2 box 12 codes (`tips`).
   - Section 9, "Using Form W-4 to figure withholding": re-check the no-W-4 rule (2026: treat the employee as
     Single or Married filing separately, no entries in Steps 2-4). `src/ui/form.ts` uses it when the filing
     status is blank (`ASSUMPTION.noFilingStatus`).
   - Cross-check the wage base at https://www.ssa.gov/oact/cola/cbb.html in a normal browser (it refuses automated fetches).
4. **DOL:** check the minimum wage, tipped cash wage and maximum tip credit (`federal-tipped-wage.json`) on Fact Sheet #15 and https://www.dol.gov/agencies/whd/minimum-wage.
5. In every file, set `retrievedOn`, and update the source titles (edition year, page "last reviewed" date).
6. Run the diff and check each changed line against its source:
   ```bash
   cd "/Volumes/Projects-Vault/Projects/Free Check Today"
   ```
   ```bash
   node scripts/diff-years.ts 2026 2027
   ```
7. **New official fixture:** extract the 2027 wage-bracket rows (Pub. 15-T section 2) into `tests/fixtures/2027/wage-bracket-rows.json`, in the same format as the 2026 file. Then copy `tests/2026` to `tests/2027`. Rework every hand-derived expectation with the new figures, and write the new derivation in each comment. Never copy old expectations forward unchecked.
8. Run the type check and the tests: `npm run typecheck`, then `npm test`. The loader rejects a missing source, an unsorted or gapped bracket, and a base amount that does not follow from the row before it.
9. Add an entry to PROGRESS.md listing what changed and the sources, then commit.

## State files (data/<year>/states/XX.json)
Every state file must cover January 1 to December 31 with no gaps (the loader checks). Mid-year changes
are a new `wagePeriods` row (Florida changes on September 30). For each state, every January:
- **FL:** floridajobs.org/florida-minimum-wage (from 2027 the rate is inflation-adjusted, published Sept 30, in force
  January 1). Tip credit stays $3.02 (the FLSA 2003 amount, Fla. Const. Art. X s.24).
- **WA:** L&I minimum wage page (2027 is announced as $17.73). The no-tip-credit rule is unchanged.
- **NV:** the Labor Commissioner's annual minimum wage and daily overtime bulletins (labor.nv.gov). **That site and
  the Nevada Legislature site block automated and in-app browsers: open them in a normal browser.** Also check
  NRS 608.018 for the daily-overtime method (it is an assumption today; see NV.json `overtime.daily.method`).
- **TX, TN:** these follow federal. Re-check the DOL state tables (dol.gov/agencies/whd/minimum-wage/state and
  /state/minimum-wage/tipped).
- **No-income-tax sources:** WA DOR (note the 9.9% tax on income over $1 million starting January 1, 2028; that is not wage withholding, but
  re-check it), the FL/TX/NV constitutions, and TN Revenue GEN-34.
- **NY:** tax.ny.gov withholding publications (NYS-50-T-NYS, -NYC, -Y for the new year: Tables A-C, Method II
  brackets for single and married, Method III rates and threshold, Yonkers 16.75% / 0.50% and exclusions);
  12 NYCRR Part 146 at forms.labor.ny.gov/WP/CR146.pdf (dol.ny.gov links may 403 for automated reads) and the
  P700 minimum wage notice (minimum wage, cash wage, tip credit, service-employee tip threshold, by region);
  WCB Paid Family Leave press release for the year (rate and yearly maximum) and the disability pages ($0.60 a
  week). paidfamilyleave.ny.gov shows a bot check: open it in a normal browser. The loader checks bracket
  continuity, so a typo in one row fails `npm test`. The tests in tests/2026/ny.test.ts use the booklet's worked
  examples: copy them for the new year.
- Bump `retrievedOn` in each file, run `npm test`, `npm run build`, `npm run check-bundle`.

## Known gaps (update as they are resolved)
- **FICA rounding to the cent:** the house rule is half up per paycheck. No IRS publication read so far states a per-paycheck rule. If one is found, record it in `rounding.fica`.
- **Daily pay period:** Pub. 15-T Table 3 lists 260 daily periods, but the official 2026 daily wage-bracket table does not match the percentage method at the row midpoint (238 of 492 values differ). The weekly, biweekly, semimonthly and monthly tables all match (4,350 of 4,350). Daily stays unsupported until the IRS method for that table is understood.
- **Tips income tax:** combined with regular wages. The 22% optional flat rate for supplemental wages is not implemented.
- **Ordering inside step 1** (wages short of covering taxes on wages): FICA is taken before income tax. The IRS gives no order for this case. It is rare and shows a warning.
