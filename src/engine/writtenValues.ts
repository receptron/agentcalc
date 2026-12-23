/**
 * Whether a reference holds only values written in the sheet: reading it calculates no formula and meets no blank a
 * spill could fill. Pure: the sheet's written rows are injected.
 */

import { rangeOrCellArea } from "./formulaRefs";
import { areaCells } from "./cellArea";
import { isRecord } from "./guards";
import type { SourceCell } from "./types";

/** Whether a cell as written holds a value: a number, a logical, or text that is no formula. */
function isWrittenValue(cell: SourceCell | undefined): boolean {
  const value: unknown = isRecord(cell) ? cell["v"] : cell;
  if (typeof value === "number" || typeof value === "boolean") return true;
  return typeof value === "string" && value !== "" && !value.startsWith("=");
}

/** Whether every cell `reference` names holds a written value, `rowsOf` giving the written rows of its sheet. */
export function holdsWrittenValues(reference: string, rowsOf: (reference: string) => readonly (readonly SourceCell[])[] | undefined): boolean {
  const area = rangeOrCellArea(reference.slice(reference.lastIndexOf("!") + 1));
  const rows = rowsOf(reference);
  if (area === null || rows === undefined) return false;
  return areaCells(area).every(({ row, col }) => isWrittenValue(rows[row]?.[col]));
}
