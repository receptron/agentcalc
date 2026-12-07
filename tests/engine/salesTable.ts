// A small sales table, header row first, whose regions differ in case, for the grouping and query tests.

import type { CellValue } from "../../src/engine/index.ts";
import { spilledBeside } from "./formulaAnswers.ts";

export const SALES: CellValue[][] = [
  ["Region", "Rep", "Sales"],
  ["East", "Ann", 10],
  ["West", "Bob", 20],
  ["east", "Cy", 5],
  ["North", "Ann", 7],
  ["West", "Ann", 1],
];

/** What `formula`, written a column beside `rows`, spills. */
export function answer(formula: string, rows: CellValue[][] = SALES): CellValue[][] {
  return spilledBeside(formula, rows);
}
