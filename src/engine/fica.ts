/**
 * Employee Social Security, Medicare and Additional Medicare withholding (IRS Pub. 15 (2026), section 9).
 * Year-to-date wages decide the Social Security wage-base cap and the Additional Medicare threshold.
 * Employer-side taxes (employer match, FUTA, SUTA) are out of scope.
 */
import { type Cents, mul, fromCents, roundToCent } from './money.ts';
import type { FederalData } from './data.ts';

export interface FicaInput {
  /** Social Security / Medicare wages this pay period (wages + reported tips), in cents. */
  wages: Cents;
  /** Same kind of wages this employer already paid this calendar year, before this check. */
  ytdWagesBefore: Cents;
}

export interface FicaResult {
  socialSecurityWages: Cents; // part of this period's wages under the wage base
  socialSecurity: Cents;
  medicareWages: Cents;
  medicare: Cents;
  additionalMedicareWages: Cents; // part of this period's wages above the threshold
  additionalMedicare: Cents;
}

const clamp0 = (v: bigint): bigint => (v < 0n ? 0n : v);
const minB = (a: bigint, b: bigint): bigint => (a < b ? a : b);

export function fica(input: FicaInput, data: FederalData): FicaResult {
  const { wages, ytdWagesBefore } = input;
  if (wages < 0n) throw new RangeError('wages cannot be negative');
  if (ytdWagesBefore < 0n) throw new RangeError('year-to-date wages cannot be negative');
  const f = data.fica;

  const socialSecurityWages = minB(wages, clamp0(f.socialSecurityWageBase - ytdWagesBefore));
  const additionalMedicareWages = minB(wages, clamp0(ytdWagesBefore + wages - f.additionalMedicareThreshold));

  return {
    socialSecurityWages,
    socialSecurity: roundToCent(mul(fromCents(socialSecurityWages), f.socialSecurityRate)),
    medicareWages: wages,
    medicare: roundToCent(mul(fromCents(wages), f.medicareRate)),
    additionalMedicareWages,
    additionalMedicare: roundToCent(mul(fromCents(additionalMedicareWages), f.additionalMedicareRate)),
  };
}
