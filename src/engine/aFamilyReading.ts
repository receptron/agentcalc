/**
 * How AVERAGEA, MAXA, MINA, STDEVA, STDEVPA, VARA and VARPA read one value, by where it came from,
 * as Excel's recorded answers show. A reference's logical value is 1 or 0, its text 0 and its blank
 * skipped. A value written as an argument is read as SUM reads one: number text its number, any other
 * text, empty text included, #VALUE! (`MAXA(IF(TRUE,"",1))`). Inside an array constant only numbers
 * count: logical values are skipped, and text is skipped too except by AVERAGEA, which counts it as 0
 * (`AVERAGEA({"x";1;2})` is 1, `MINA({"a";1;2})` 1).
 */

import type { DateOrder } from "./timeText";

import { toScalarNumber } from "./numericCoercion";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";

export type ValueSource = "written" | "reference" | "arrayConstant";

/** What text inside an array constant reads as: AVERAGEA counts it as 0, the other A functions skip it. */
export type ArrayTextReading = "zero" | "skipped";

export interface SourcedValue {
  value: CellValue;
  source: ValueSource;
}

const fromReference = (value: CellValue): number[] => {
  if (value === "") return [];
  if (typeof value === "boolean") return [value ? 1 : 0];
  return [typeof value === "number" ? value : 0];
};

const fromArrayConstant = (value: CellValue, arrayText: ArrayTextReading): number[] => {
  if (typeof value === "number") return [value];
  return typeof value === "string" && arrayText === "zero" ? [0] : [];
};

/** The numbers one value counts as for an A function, or the error it is. */
export const aFamilyNumbers =
  (arrayText: ArrayTextReading, dateOrder: DateOrder) =>
  ({ value, source }: SourcedValue): (number | SpreadsheetError)[] => {
    if (isSpreadsheetErrorValue(value)) return [value];
    if (source === "written") return [toScalarNumber(value, dateOrder)];
    return source === "reference" ? fromReference(value) : fromArrayConstant(value, arrayText);
  };
