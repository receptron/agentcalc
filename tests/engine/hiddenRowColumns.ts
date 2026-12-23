// What the hidden-row and filtered-row SUBTOTAL / AGGREGATE suites share: the generated column's values, the codes
// totalled, and column A of a calculated workbook.

import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, SheetData } from "../../src/engine/types.ts";
import { pick, type Random } from "./seededRandom.ts";

export const AGGREGATE_FUNCTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
export const AGGREGATE_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7];
export const LONGEST = 12;
const SPREAD = 200;

/** A generated cell: mostly a whole number, else a blank or a text. */
export const generatedValue = (random: Random): CellValue => {
  const roll = random();
  return roll < 0.7 ? Math.round(random() * SPREAD) - SPREAD / 2 : roll < 0.85 ? "" : pick(random, ["x", "TRUE", "n/a"]);
};

export const columnA = (sheets: SheetData[]): CellValue[] => (new SpreadsheetEngine().calculateWorkbook(sheets)[0]?.data ?? []).map((row) => row[0] ?? "");
