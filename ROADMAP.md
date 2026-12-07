# ROADMAP — FreeChecque

Bands per PROMPTENGINEERTEMPLATE.md (Opus 5.5 / high builder). Updated 2026-11-28.

## Phase 1 — Core, federal + small state set
| Item | What | Band |
| --- | --- | --- |
| 1 | Foundation: repo scaffold, dated data-file schema, federal engine (income tax, SS, Medicare, Additional Medicare, YTD cap), federal tipped-wage engine, tests | L |
| 2 | Form UI (mobile-first), results screen, no-income-tax states + state-data mechanism | L |
| 3 | PDF: employee stub, employer stub, check front/back (optional MICR line with routing/account numbers, owner 2026-12-07), disclaimer + tax year on every page | L |
| 4 | Privacy hardening (CSP, no third-party), accessibility, Cloudflare Pages deploy to private repo, QA | M |

Phase 1 states (CONFIRMED by user 2026-11-28):
- No state income tax: FL, TX, NV, WA, TN. Fast to ship, huge restaurant volume. Caveats: WA has PFML + WA Cares premiums, NV/WA/others differ on tip credit (WA and NV have no tip credit), TN follows the federal tip credit.
- Flat-rate income tax: IL, NC, AZ (simple formula, big markets). PA is flat but has local earned-income taxes that vary by town: Phase 1b with a clear "local tax not included" flag.
- Phase 1b (engine proven first): CA (SDI, no tip credit, daily overtime, DE 4 methods) and NY (tip credit rules, SDI/PFL, local) — biggest restaurant markets but the most complex; do them right, not first.

Update 2026-12-07: Item 3 = PDF + check (all fields optional, quick check, VOID, signature); Item 4 = New York (moved up from the later batch). Privacy/deploy work formerly listed as Item 4 was done with Item 2. IL, NC, AZ, PA, CA follow. 2027 data refresh is due in early January.

## Phase 2 — Remaining states
Batches of ~8 states per item (XL overall), graduated income-tax states (tables from each revenue department), local taxes flagged.

## Phase 3 — Launch and upkeep
Lawyer review of terms/disclaimer, public repo decision, domain + DNS, annual January data refresh procedure (checklist + diff script), optional extras (YTD carry-over, multi-employee batch) only if requested.

## Open decisions (user)
Domain: freechecque.com (bought 2026-11-29; .today dropped); MICR/account numbers: decided 2026-12-07, optional MICR line (Item 3B); builder/prompt-engineer chat settings stay Opus 5.5 / high and Sonnet 5.5 / medium.
