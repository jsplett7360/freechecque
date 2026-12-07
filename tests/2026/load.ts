import federalRaw from '../../data/2026/federal.json';
import tippedRaw from '../../data/2026/federal-tipped-wage.json';
import flRaw from '../../data/2026/states/FL.json';
import nvRaw from '../../data/2026/states/NV.json';
import nyRaw from '../../data/2026/states/NY.json';
import tnRaw from '../../data/2026/states/TN.json';
import txRaw from '../../data/2026/states/TX.json';
import waRaw from '../../data/2026/states/WA.json';
import { parseFederalData, parseStateData, parseTippedWageData, type StateCode, type StateData } from '../../src/engine/index.ts';

export const federal = parseFederalData(federalRaw);
export const tipped = parseTippedWageData(tippedRaw);
export const rawFederal = (): Record<string, unknown> => structuredClone(federalRaw) as Record<string, unknown>;
const stateRaw = { FL: flRaw, NV: nvRaw, NY: nyRaw, TN: tnRaw, TX: txRaw, WA: waRaw } as const;
export const states: Record<StateCode, StateData> = {
  FL: parseStateData(flRaw, 'FL.json'),
  NV: parseStateData(nvRaw, 'NV.json'),
  NY: parseStateData(nyRaw, 'NY.json'),
  TN: parseStateData(tnRaw, 'TN.json'),
  TX: parseStateData(txRaw, 'TX.json'),
  WA: parseStateData(waRaw, 'WA.json'),
};
export const rawState = (c: StateCode): Record<string, any> => structuredClone(stateRaw[c]) as Record<string, any>;
export const rawTipped = (): Record<string, unknown> => structuredClone(tippedRaw) as Record<string, unknown>;

/** "$12.34" style helper for readable expectations: d('12.34') -> 1234n */
export const d = (dollars: string): bigint => {
  const [w, f = ''] = dollars.split('.');
  return BigInt(w!) * 100n + BigInt((f + '00').slice(0, 2)) * (dollars.startsWith('-') ? -1n : 1n);
};
