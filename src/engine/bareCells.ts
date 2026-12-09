// A stored workbook may write a cell as a bare value (`"=A1+1"`, `5`) where the
// tool schema asks for `{ v }`. Reading the bare form as the `{ v }` form before
// calculation makes the two calculate alike: a bare "=…" is a formula, and a bare
// date text a date.

import type { SpreadsheetCell, StoredCellValue } from "./types";

const isBareValue = (cell: unknown): cell is StoredCellValue => typeof cell === "string" || typeof cell === "number" || typeof cell === "boolean";

/** A bare value written as `{ v }`; any other cell, a `null` gap included, as it is. */
export const bareCellAsObject = (cell: SpreadsheetCell): SpreadsheetCell => (isBareValue(cell) ? { v: cell } : cell);

/** What is written in a cell: its `v`, or the cell itself when it is written as a bare value. */
export const storedValue = (cell: unknown): unknown => {
  if (typeof cell !== "object" || cell === null) return cell;
  return "v" in cell ? cell.v : undefined;
};
