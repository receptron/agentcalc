// A formula in C1 of sheet S, where A1:A5 hold 2, 5, 7, 11, 13, beside a sheet T holding 3, 4, 6 in its first row.

import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { withCountedCalls } from "./countedCalls.ts";

/** What A1:A5 of sheet S hold. */
export const COLUMN_A = [2, 5, 7, 11, 13];
const OTHER_SHEET = { name: "T", data: [[{ v: 3 }, { v: 4 }, { v: 6 }]] };
const DRAWS = ["RAND", "RANDBETWEEN"];
const ITERATIONS = 5;
const SPILL_ROWS = [0, 1, 2];

/** What C1:C3 of sheet S hold once `formula` in C1 is calculated, iterating loops where `iterate`, with `c2` in C2. */
export function spillInC(formula: string, iterate = false, c2: number | null = null): CellValue[] {
  const data = COLUMN_A.map((v, row) => [{ v }, { v: null }, { v: row === 0 ? formula : row === 1 ? c2 : null }]);
  const sheet = iterate ? { name: "S", data, iterativeCalculation: { enabled: true, maxIterations: ITERATIONS } } : { name: "S", data };
  const [calculated] = new SpreadsheetEngine().calculateWorkbook([sheet, OTHER_SHEET]);
  return SPILL_ROWS.map((row) => calculated?.data[row]?.[2] ?? null);
}

/** What `formula` answers in C1 of sheet S, iterating loops where `iterate`. */
export const answerInC1 = (formula: string, iterate = false): CellValue => spillInC(formula, iterate)[0] ?? null;

/** What `formula` answers in C1 and how many times RAND and RANDBETWEEN are called while it is calculated. */
export function drawnInC1(formula: string, iterate = false): { answer: CellValue; draws: number } {
  const { answer, calls } = withCountedCalls(DRAWS, () => answerInC1(formula, iterate));
  return { answer, draws: calls };
}
