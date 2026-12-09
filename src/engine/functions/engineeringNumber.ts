import type { DateOrder } from "../timeText";
import { toScalarNumber } from "../numericCoercion";
import { VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";

/** What empty text is as an engineering function's number: 0 for most, #VALUE! for DEC2X's number (`DEC2BIN("")`). */
export type EmptyTextReading = "zero" | "refused";

/** A value read as an engineering function's number: a logical value or an array is #VALUE!, empty text as
 *  `emptyText` says, and other text the number it reads as. */
export function engineeringNumber(value: FormulaValue, emptyText: EmptyTextReading, dateOrder: DateOrder): number | SpreadsheetError {
  if (typeof value === "boolean" || Array.isArray(value)) return VALUE_ERROR;
  if (value === "" && emptyText === "zero") return 0;
  return toScalarNumber(value, dateOrder);
}
