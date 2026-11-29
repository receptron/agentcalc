/**
 * The logical functions over values already read. An error among them is the answer, as in
 * Excel: `coerceToBoolean` alone reads an error as true, so `IF(1/0,…)` took the true branch.
 */

import { coerceToBoolean } from "./coerce-boolean";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** The first error among `values`, if any. */
export const firstError = (values: CellValue[]): SpreadsheetError | undefined => values.find(isSpreadsheetErrorValue);

/** AND: the first error, else whether every value reads true. */
export const allTrue = (values: CellValue[]): boolean | SpreadsheetError => firstError(values) ?? values.every(coerceToBoolean);

/** OR: the first error, else whether any value reads true. */
export const anyTrue = (values: CellValue[]): boolean | SpreadsheetError => firstError(values) ?? values.some(coerceToBoolean);

/** XOR: the first error, else whether an odd number of the values read true. */
export const oddlyTrue = (values: CellValue[]): boolean | SpreadsheetError => firstError(values) ?? values.filter(coerceToBoolean).length % 2 === 1;

/** NOT: the error, else the opposite of what the value reads as. */
export const negated = (value: CellValue): boolean | SpreadsheetError => firstError([value]) ?? !coerceToBoolean(value);
