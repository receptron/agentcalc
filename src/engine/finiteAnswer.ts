/**
 * A function's answer as a cell can hold it. JavaScript arithmetic overflows to Infinity or gives
 * NaN where Excel answers #NUM!, and an Infinity left in place would also be written back into a
 * larger formula as the text `Infinity`, which then reads as an undefined name.
 */

import { isCellArray } from "./cellArray";
import { finiteOrNum } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";

const isNonFinite = (value: CellValue): boolean => typeof value === "number" && !Number.isFinite(value);

const finiteCell = (value: CellValue): CellValue => (typeof value === "number" ? finiteOrNum(value) : value);

/** `value` with every number that is not finite as #NUM!; a table without one is returned as it is. */
export function finiteAnswer(value: FormulaValue): FormulaValue {
  if (!isCellArray(value)) return finiteCell(value);
  return value.some((row) => row.some(isNonFinite)) ? value.map((row) => row.map(finiteCell)) : value;
}
