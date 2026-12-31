// Formulas calculated one per row below stored rows of sheet S, so a bare reference names S's cells.

import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** A1:A3 hold 1, 2, 3 and A4 is blank; B1:B4 hold 10, 20, 30, 40. */
export const LOOKUP_ROWS: SheetData["data"] = [
  [{ v: 1 }, { v: 10 }],
  [{ v: 2 }, { v: 20 }],
  [{ v: 3 }, { v: 30 }],
  [{ v: null }, { v: 40 }],
];

/** What each formula answers, one per row below `rows` on sheet S, the workbook holding `others` after S. */
export function answersBelowOnS(rows: SheetData["data"], formulas: readonly string[], others: readonly SheetData[] = []): CellValue[] {
  const data = [...rows, ...formulas.map((formula) => [{ v: formula }])];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }, ...others]);
  return formulas.map((_, row) => sheet?.data[rows.length + row]?.[0] ?? null);
}

/** What each formula answers, one per row below `LOOKUP_ROWS` on sheet S. */
export const answersOnLookupRows = (formulas: readonly string[]): CellValue[] => answersBelowOnS(LOOKUP_ROWS, formulas);
