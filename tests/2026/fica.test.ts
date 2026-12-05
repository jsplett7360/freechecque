import { describe, it, expect } from 'vitest';
import { fica } from '../../src/engine/index.ts';
import { federal, d } from './load.ts';

// Rates from Pub. 15 (2026) sec. 9: SS 6.2% up to $184,500; Medicare 1.45%; Additional Medicare 0.9%
// on wages over $200,000 in the calendar year (any filing status). Rounding: nearest cent, half up.
describe('FICA withholding', () => {
  it('$1,000.00, no YTD: SS 6.2% = $62.00, Medicare 1.45% = $14.50', () => {
    expect(fica({ wages: d('1000'), ytdWagesBefore: 0n }, federal)).toMatchObject({
      socialSecurity: d('62.00'), medicare: d('14.50'), additionalMedicare: 0n,
    });
  });

  it('crossing the SS wage base: YTD $184,000 + $1,000 -> SS on $500 = $31.00', () => {
    const r = fica({ wages: d('1000'), ytdWagesBefore: d('184000') }, federal);
    expect(r.socialSecurityWages).toBe(d('500'));
    expect(r.socialSecurity).toBe(d('31.00'));
    expect(r.medicare).toBe(d('14.50')); // no Medicare wage base
  });

  it('above the SS wage base: no SS', () => {
    expect(fica({ wages: d('1000'), ytdWagesBefore: d('184500') }, federal).socialSecurity).toBe(0n);
  });

  it('crossing $200,000: YTD $199,500 + $1,000 -> Additional Medicare 0.9% x $500 = $4.50', () => {
    const r = fica({ wages: d('1000'), ytdWagesBefore: d('199500') }, federal);
    expect(r.additionalMedicareWages).toBe(d('500'));
    expect(r.additionalMedicare).toBe(d('4.50'));
  });

  it('fully above $200,000: YTD $250,000 + $1,000 -> Additional Medicare $9.00, SS $0', () => {
    expect(fica({ wages: d('1000'), ytdWagesBefore: d('250000') }, federal)).toMatchObject({
      additionalMedicare: d('9.00'), socialSecurity: 0n, medicare: d('14.50'),
    });
  });

  it('cent rounding: $123.45 -> SS 7.6539 -> $7.65, Medicare 1.790025 -> $1.79; $2.50 -> SS 15.5c -> $0.16', () => {
    expect(fica({ wages: d('123.45'), ytdWagesBefore: 0n }, federal)).toMatchObject({ socialSecurity: d('7.65'), medicare: d('1.79') });
    expect(fica({ wages: d('2.50'), ytdWagesBefore: 0n }, federal).socialSecurity).toBe(d('0.16'));
  });

  it('rejects negative inputs', () => {
    expect(() => fica({ wages: -1n, ytdWagesBefore: 0n }, federal)).toThrow(RangeError);
    expect(() => fica({ wages: 0n, ytdWagesBefore: -1n }, federal)).toThrow(RangeError);
  });
});
