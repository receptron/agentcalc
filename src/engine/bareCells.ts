// A stored workbook may write a cell as a bare value (`"=A1+1"`, `5`) where the
// tool schema asks for `{ v }`. Reading the bare form as the `{ v }` form before
// calculation makes the two calculate alike: a bare "=…" is a formula, and a bare
// date text a date.

import type { SpreadsheetCell, StoredCellValue } from "./types";

const isBareValue = (cell: unknown): cell is StoredCellValue => typeof cell === "string" || typeof cell === "number" || typeof cell === "boolean";

/** The rows with every bare value written as `{ v }`; other cells, `null` gaps included, as they are. */
export function bareCellsAsObjects(data: SpreadsheetCell[][]): SpreadsheetCell[][] {
  return data.map((row) => row.map((cell) => (isBareValue(cell) ? { v: cell } : cell)));
}
