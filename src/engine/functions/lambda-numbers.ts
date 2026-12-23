// What a LAMBDA a solver calls answered, read as numbers.

import { isCellArray } from "../cellArray";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import type { Read } from "./table-args";

/** Every cell of the answer, in reading order, as numbers: its first error is itself, any other cell that is no number #VALUE!. */
export function answeredNumbers(value: FormulaValue): Read<number[]> {
  if (isSpreadsheetErrorValue(value)) return value;
  const cells = isCellArray(value) ? value.flat() : [value];
  const error = cells.find(isSpreadsheetErrorValue);
  if (error) return error;
  const numbers = cells.filter((cell) => typeof cell === "number");
  return numbers.length === cells.length ? numbers : VALUE_ERROR;
}
