import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseFederalData, parseTippedWageData, DataFileError } from '../../src/engine/index.ts';
import { federal, tipped, rawFederal, rawTipped } from './load.ts';

type J = Record<string, any>;

describe('data files load and carry their sources', () => {
  it('2026 files parse with year, source URL and retrieval date', () => {
    for (const f of [federal, tipped]) {
      expect(f.taxYear).toBe(2026);
      expect(f.sourceUrl).toMatch(/^https:\/\/www\.(irs|dol)\.gov\//);
      expect(f.retrievedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('spot-check values against the sources (Pub. 15 sec. 9, Pub. 15-T Table 3 / line 1g, DOL FS #15)', () => {
    expect(federal.fica.socialSecurityWageBase).toBe(18450000n);
    expect(federal.fica.additionalMedicareThreshold).toBe(20000000n);
    expect(federal.payPeriodsPerYear).toEqual({ weekly: 52n, biweekly: 26n, semimonthly: 24n, monthly: 12n });
    expect(federal.line1g).toEqual({ mfj: 1290000n, other: 860000n, step2Checked: 0n });
    expect([tipped.minimumWage, tipped.minimumCashWageTipped, tipped.maximumTipCredit]).toEqual([725n, 213n, 512n]);
  });
});

describe('data validation rejects bad files', () => {
  const bad = (mutate: (j: J) => void, parse: (j: unknown) => unknown = parseFederalData, raw = rawFederal) => {
    const j = raw() as J;
    mutate(j);
    return () => parse(j);
  };

  it('missing sourceUrl / retrievedOn / taxYear', () => {
    expect(bad((j) => delete j.sourceUrl)).toThrow(DataFileError);
    expect(bad((j) => (j.retrievedOn = 'Nov 28'))).toThrow(DataFileError);
    expect(bad((j) => (j.taxYear = '2026'))).toThrow(DataFileError);
  });

  it('a section citing a source that is not listed', () => {
    expect(bad((j) => (j.fica.src = 'blog'))).toThrow(/not listed in sources/);
  });

  it('a gap between brackets', () => {
    expect(bad((j) => (j.annualPercentageTables.standard.mfj[2].atLeast = '44200.00'))).toThrow(/gap or overlap/);
  });

  it('a typo in a base amount', () => {
    expect(bad((j) => (j.annualPercentageTables.standard.single_mfs[3].base = '5900.00'))).toThrow(/typo/);
  });

  it('a rate written as a number or above 100%', () => {
    expect(bad((j) => (j.fica.medicareRate = 0.0145))).toThrow(DataFileError);
    expect(bad((j) => (j.fica.medicareRate = '1.45'))).toThrow(/between 0 and 1/);
  });

  it('tipped file: cash wage + tip credit must equal minimum wage', () => {
    expect(bad((j) => (j.maximumTipCredit.value = '5.00'), parseTippedWageData, rawTipped)).toThrow(/must equal minimumWage/);
  });
});

describe('self-check: no tax numbers in engine code', () => {
  it('src/engine has no decimal literals and no integer literals over 2 digits (except 100n and the W-4 year 2020)', () => {
    const dir = join(import.meta.dirname, '../../src/engine');
    const offenders: string[] = [];
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
      const code = readFileSync(join(dir, f), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '')
        .replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');
      for (const m of code.matchAll(/\b\d+\.\d+\b|\b\d{3,}n?\b/g)) {
        if (!['100n', '2020'].includes(m[0])) offenders.push(`${f}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('self-check: engine is pure', () => {
  it('src/engine uses no DOM, storage or network APIs', () => {
    const dir = join(import.meta.dirname, '../../src/engine');
    const bad = /\b(document|window|localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|navigator)\b/;
    const offenders = readdirSync(dir)
      .filter((x) => x.endsWith('.ts'))
      .filter((f) => bad.test(readFileSync(join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
    expect(offenders).toEqual([]);
  });
});
