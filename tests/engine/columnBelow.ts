// A formula written below a column of stored values on one sheet, and the rows it answers from its own down.

import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** A1:A4 hold 1 to 4. */
export const ONE_TO_FOUR: readonly (number | string)[] = [1, 2, 3, 4];

/** The rows from `formula`'s own down, `formula` written below a column holding `values` on sheet `sheetName` (with
 *  `names` defined there, if given). */
export function rowsBelowColumn(
  values: readonly (number | string)[],
  formula: string,
  sheetName = "S",
  names?: { name: string; refersTo: string }[],
): CellValue[][] {
  const data = [...values.map((v) => [{ v }]), [{ v: formula }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: sheetName, data, ...(names === undefined ? {} : { names }) }]);
  return sheet?.data.slice(data.length - 1) ?? [];
}

/** Each row's cells that hold a value, blanks and empty text left out. */
export const filledCells = (rows: CellValue[][]): CellValue[][] => rows.map((row) => row.filter((cell) => cell !== null && cell !== ""));

/** What `formula` answers in B1 of sheet S, beside column A holding `column`. */
export function answerInB1(column: readonly (string | number | null)[], formula: string): CellValue {
  const data = column.map((v, row) => [{ v }, { v: row === 0 ? formula : null }]);
  return new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[1] ?? null;
}
