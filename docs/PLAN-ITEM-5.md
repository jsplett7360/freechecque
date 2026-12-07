# Item 5 plan: any-industry wording

Status: APPROVED 2026-12-07 (owner: "Approve, words only": the tips question keeps "Yes, gets tips" as the start). BUILT 2026-12-07; DEPLOYED 2026-12-07 (main 4eb8805). Branch backup/item-5 (from backup/item-4 = live
main 342afb3 + coordination note). Words only: no calculation, data values or layout changes.

## Before / after

| # | Where | Before | After |
| --- | --- | --- | --- |
| 1 | Browser tab title | FreeChecque — free restaurant paycheck calculator | FreeChecque — free paycheck calculator |
| 2 | Search description (meta) | Free paycheck calculator for US restaurants: tips, tip credit, overtime, federal taxes. … | Free paycheck calculator for any US employer: hourly pay, overtime, tips, federal and state taxes. … |
| 3 | Header line | Free paycheck calculator for restaurants · tax year 2026 | Free paycheck calculator for any employer · tax year 2026 |
| 4 | Print a check | Restaurant (payer) name / Restaurant address | Business (payer) name / Business address |
| 5 | Who | Restaurant (employer) name / Restaurant address | Employer (business) name / Business address |
| 6 | Pay: tips question | Yes, tipped (server, bartender…) / No, hourly (cook, dishwasher…) | Yes, gets tips / No tips |
| 7 | Pay: workweek heading | Hours and tips, one row per workweek | Hours (and tips, if any), one row per workweek |
| 8 | NY job type hint | Sets the New York tip credit. Fast food and non-tipped staff get no tip credit. | New York's hospitality rules (restaurants and hotels) set this tip credit. Other businesses: choose "Not tipped". Fast food and non-tipped staff get no tip credit. |
| 9 | NY spread-of-hours label | Days the workday spanned over 10 hours, start to finish (spread of hours) | Days the workday spanned over 10 hours, start to finish (spread of hours, restaurants and hotels) |
| 10 | NY "Not included" list (text in NY.json, no numbers) | — | New line: "Businesses outside restaurants and hotels: New York's tip credit and spread-of-hours rules here are the Hospitality Wage Order's (12 NYCRR Part 146). Other industries follow a different wage order, not covered." |
| 11 | package.json description | … payroll calculator for US restaurants … | … payroll calculator for US employers … |
| 12 | PROJECT-CONTEXT.md "What it is" | any US restaurant owner …; Restaurant rules come first: tipped employees, … | any US employer in any industry …; tips are one supported case: tipped employees, … |
| 13 | Code comment (tipped-wage.ts) | built for tipped restaurant staff | built for tipped staff |

## Kept on purpose

- Legal terms in New York's rules: "food service worker", "service employee", "fast food" (12 NYCRR 146-1.3),
  and the New York job type default text.
- "shift" (card tips paid at the end of each shift): not restaurant-only.
- Invented test names ("Sample Bistro LLC", "Test Diner"): test data only, never shown on the site.
- Older plans, BUILDER-PROMPTS, ROADMAP and PROGRESS history: records of past decisions, not changed.

## Open choice for the owner

The tips question starts on "Yes, gets tips" today. Starting on "No tips" (listed first) would keep tip fields
out of the way for most businesses, but it changes what an all-blank form calculates (no tip credit: the blank
wage is topped up as a minimum-wage shortfall instead of tip make-up pay; same total) and two tests. It is a
small behaviour change, so it needs your OK; the plan above does not include it.

## Checks after editing

Tests (text-only updates), typecheck, build, check-bundle, check-public; 375 px and desktop; regenerate one PDF
(the PDF has no restaurant wording today, so it should not change).
