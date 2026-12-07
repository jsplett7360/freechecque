/** All tax data, bundled at build time. Nothing is fetched at runtime. */
import federalRaw from '../../data/2026/federal.json';
import tippedRaw from '../../data/2026/federal-tipped-wage.json';
import flRaw from '../../data/2026/states/FL.json';
import nvRaw from '../../data/2026/states/NV.json';
import nyRaw from '../../data/2026/states/NY.json';
import tnRaw from '../../data/2026/states/TN.json';
import txRaw from '../../data/2026/states/TX.json';
import waRaw from '../../data/2026/states/WA.json';
import { assertSameYear, parseFederalData, parseStateData, parseTippedWageData, type StateCode, type StateData } from '../engine/index.ts';

export const federal = parseFederalData(federalRaw);
export const tipped = parseTippedWageData(tippedRaw);
assertSameYear(federal, tipped);
export const states: Record<StateCode, StateData> = {
  FL: parseStateData(flRaw, 'FL.json'),
  NV: parseStateData(nvRaw, 'NV.json'),
  NY: parseStateData(nyRaw, 'NY.json'),
  TN: parseStateData(tnRaw, 'TN.json'),
  TX: parseStateData(txRaw, 'TX.json'),
  WA: parseStateData(waRaw, 'WA.json'),
};
for (const s of Object.values(states)) assertSameYear(federal, s);
export const TAX_YEAR = federal.taxYear;
