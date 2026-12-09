// A small sales table, header row first, whose regions differ in case, for the grouping and query tests.

import type { CellValue } from "../../src/engine/index.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

export const SALES: StoredCellValue[][] = [
  ["Region", "Rep", "Sales"],
  ["East", "Ann", 10],
  ["West", "Bob", 20],
  ["east", "Cy", 5],
  ["North", "Ann", 7],
  ["West", "Ann", 1],
];

/** What `formula`, written a column beside `rows`, spills. */
export function answer(formula: string, rows: StoredCellValue[][] = SALES): CellValue[][] {
  return spilledBeside(formula, rows);
}
