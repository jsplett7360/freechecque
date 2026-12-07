/** Plain-language labels. No numbers here: amounts come from the engine and data files. */
import type { EarningsLine, FilingStatus, NyFilingStatus, NyTaxCode, PayFrequency, PaycheckResult } from '../engine/index.ts';

export const EARNINGS_LABEL: Record<EarningsLine['code'], string> = {
  regular: 'Regular pay',
  overtime: 'Overtime pay',
  'spread-of-hours': 'Spread of hours pay',
  'minimum-wage-shortfall': 'Minimum wage top-up',
  'tip-make-up': 'Tip credit make-up',
  'service-charges': 'Service charges (wages, not tips)',
  'other-wages': 'Other wages',
  'tips-received': 'Tips the employee already has (cash tips)',
  'tips-on-check': 'Card tips paid on this check',
};

export const EARNINGS_NOTE: Partial<Record<EarningsLine['code'], string>> = {
  'minimum-wage-shortfall': 'Your cash wage is below the legal minimum for this work, so you owe the difference.',
  'tip-make-up': 'Tips were not enough to cover the tip credit you took, so you pay the difference.',
  'tips-received': 'Taxed as wages, but not paid again on the check.',
  'spread-of-hours': 'New York: one extra hour at the minimum wage for each day the workday spanned more than 10 hours (12 NYCRR 146-1.6).',
};

type Warning = PaycheckResult['warnings'][number];

export const WARNING_TEXT: Record<Warning, string> = {
  'cash-wage-below-tipped-minimum': 'The cash wage is below the minimum cash wage for tipped employees. The top-up line brings it up to the legal minimum.',
  'rate-below-minimum-wage': 'The hourly rate is below the minimum wage. The top-up line brings it up to the legal minimum.',
  'tip-credit-make-up-paid': 'Tips did not cover the tip credit in at least one workweek, so make-up pay was added.',
  'not-tipped-employee-this-month': 'This employee may not count as "tipped" this month (too little in tips), so a tip credit may not be allowed.',
  'daily-overtime-not-applicable': 'Hours over 8 in a day were ignored: daily overtime only applies to employees paid under 1.5 times the state minimum wage.',
  'uncollected-taxes-on-tips': 'The pay was not enough to withhold all taxes on tips. See "Taxes not withheld" below.',
  'uncollected-taxes-on-wages': 'The pay was not enough to withhold all taxes on wages. See "Taxes not withheld" below.',
  'workweek-tips-differ-from-reported-tips': 'The tips by workweek do not add up to the tips on this check.',
  'workweek-spans-rate-change': 'A workweek crosses a minimum wage change. The higher rate was used for the whole week.',
  'deductions-exceed-pay': 'The other deductions are more than what was left after taxes, so only part of them was taken.',
  'uncollected-state-taxes': 'The pay was not enough to withhold all state and local taxes. See "Taxes not withheld" below.',
  'ny-tips-below-service-threshold': 'In at least one workweek, tips averaged less per hour than New York requires for a service employee tip credit, so no tip credit was taken that week.',
};

export const FILING_LABEL: Record<FilingStatus, string> = {
  single_mfs: 'Single or Married filing separately',
  mfj: 'Married filing jointly',
  hoh: 'Head of household',
};

export const FREQUENCY_LABEL: Record<PayFrequency, string> = {
  weekly: 'weekly',
  biweekly: 'every two weeks',
  semimonthly: 'twice a month',
  monthly: 'monthly',
};

export const STATE_TAX_LABEL: Record<NyTaxCode, string> = {
  'ny-state': 'New York State income tax',
  nyc: 'New York City income tax',
  'yonkers-resident': 'Yonkers resident tax',
  'yonkers-nonresident': 'Yonkers nonresident earnings tax',
  'ny-pfl': 'NY Paid Family Leave',
  'ny-dbl': 'NY disability (DBL)',
};

export const NY_STATUS_LABEL: Record<NyFilingStatus, string> = {
  single: 'Single or Head of household',
  married: 'Married',
  'married-single-rate': 'Married, withhold at single rate',
};
