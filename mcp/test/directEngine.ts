// The ground truth: agentcalc called directly on a grid written by hand, without the server's code.
import { calculateWorkbook, isSpreadsheetErrorValue, type SourceCell } from "agentcalc";

export const directValue = (grid: SourceCell[][], row: number, col: number): unknown => {
  const value = calculateWorkbook([{ name: "Sheet1", data: grid }], { skipFormatting: true })[0].data[row][col];
  return isSpreadsheetErrorValue(value) ? { error: value.code } : value;
};

/** A seeded generator, so a failing case can be run again from the printed seed. */
export const seededRandom = (seed: number): (() => number) => {
  const MODULUS = 2 ** 31 - 1;
  const MULTIPLIER = 48_271;
  let state = seed % MODULUS || 1;
  return () => {
    state = (state * MULTIPLIER) % MODULUS;
    return state / MODULUS;
  };
};
