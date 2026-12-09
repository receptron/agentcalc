/**
 * The answers of Excel's information functions (ISNUMBER, TYPE, ERROR.TYPE, …) for a value
 * already read. A blank cell is its own kind here: read as a value it is 0, but ISNUMBER and
 * ISTEXT say FALSE for it and ISBLANK TRUE.
 */

import type { DateOrder } from "../timeText";

import { numberFromText } from "../numericCoercion";
import { NA_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError, type SpreadsheetErrorCode } from "../spreadsheet-errors";
import type { CellValue } from "../types";

/** An argument as the information functions see it: a value, a blank cell, a table, or a function (a LAMBDA, or
 *  a function's name, written without a call). */
export type InspectedValue = { kind: "value"; value: CellValue } | { kind: "blank" } | { kind: "table" } | { kind: "function" };

const valueOf = (inspected: InspectedValue): CellValue | undefined => (inspected.kind === "value" ? inspected.value : undefined);

const isText = (value: CellValue | undefined): boolean => typeof value === "string";

export const isNumberValue = (inspected: InspectedValue): boolean => typeof valueOf(inspected) === "number";
export const isTextValue = (inspected: InspectedValue): boolean => isText(valueOf(inspected));
export const isLogicalValue = (inspected: InspectedValue): boolean => typeof valueOf(inspected) === "boolean";
export const isBlankValue = (inspected: InspectedValue): boolean => inspected.kind === "blank";

const errorOf = (inspected: InspectedValue): SpreadsheetError | undefined => {
  const value = valueOf(inspected);
  return isSpreadsheetErrorValue(value) ? value : undefined;
};

export const isAnyError = (inspected: InspectedValue): boolean => errorOf(inspected) !== undefined;
export const isNotAvailable = (inspected: InspectedValue): boolean => errorOf(inspected)?.code === NA_ERROR.code;
export const isErrorOtherThanNotAvailable = (inspected: InspectedValue): boolean => isAnyError(inspected) && !isNotAvailable(inspected);

/** ISEVEN / ISODD: whether the number, truncated, has `remainder` mod 2. Text that is not a
 *  number and a logical value are #VALUE!; a blank cell is 0; an error is itself. */
export function hasParity(inspected: InspectedValue, remainder: 0 | 1, dateOrder: DateOrder): boolean | SpreadsheetError {
  if (inspected.kind === "blank") return remainder === 0;
  if (inspected.kind === "table" || inspected.kind === "function") return VALUE_ERROR;
  const { value } = inspected;
  if (isSpreadsheetErrorValue(value)) return value;
  const number = typeof value === "number" ? value : typeof value === "string" ? numberFromText(value, dateOrder) : null;
  if (number === null) return VALUE_ERROR;
  return Math.abs(Math.trunc(number)) % 2 === remainder;
}

/** N: a number as itself, a logical value as 1 or 0, an error as itself, anything else 0. */
export function asNumberOrZero(inspected: InspectedValue): number | SpreadsheetError {
  const value = valueOf(inspected);
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  return isSpreadsheetErrorValue(value) ? value : 0;
}

/** T: text as itself, an error as itself, anything else "". */
export function asTextOrEmpty(inspected: InspectedValue): string | SpreadsheetError {
  const value = valueOf(inspected);
  return typeof value === "string" || isSpreadsheetErrorValue(value) ? value : "";
}

const TYPE_NUMBER = 1;
const TYPE_TEXT = 2;
const TYPE_LOGICAL = 4;
const TYPE_ERROR = 16;
export const TYPE_OF_ARRAY = 64;
const TYPE_FUNCTION = 128;

/** TYPE: 1 a number (a blank cell too), 2 text, 4 a logical value, 16 an error, 64 a table, 128 a function. */
export function typeNumber(inspected: InspectedValue): number {
  if (inspected.kind === "table") return TYPE_OF_ARRAY;
  if (inspected.kind === "function") return TYPE_FUNCTION;
  if (inspected.kind === "blank") return TYPE_NUMBER;
  const { value } = inspected;
  if (isSpreadsheetErrorValue(value)) return TYPE_ERROR;
  if (typeof value === "string") return TYPE_TEXT;
  return typeof value === "boolean" ? TYPE_LOGICAL : TYPE_NUMBER;
}

// Excel's numbering; #ERROR! is this engine's own and has none.
const ERROR_TYPE_NUMBERS: Partial<Record<SpreadsheetErrorCode, number>> = {
  "#NULL!": 1,
  "#DIV/0!": 2,
  "#VALUE!": 3,
  "#REF!": 4,
  "#NAME?": 5,
  "#NUM!": 6,
  "#N/A": 7,
  "#SPILL!": 9,
  "#CALC!": 14,
};

/** ERROR.TYPE: the error's number, or #N/A for a value that is not an error. */
export function errorTypeNumber(inspected: InspectedValue): number | SpreadsheetError {
  const error = errorOf(inspected);
  return (error && ERROR_TYPE_NUMBERS[error.code]) ?? NA_ERROR;
}
