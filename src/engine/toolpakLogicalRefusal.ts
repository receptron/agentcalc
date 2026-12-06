// Excel's Analysis ToolPak functions read each argument as a number, and a logical is not one:
// `=EDATE(45000,TRUE)` and `=CUMIPMT(TRUE,10,1000,1,1,0)` answer #VALUE!, written or from a cell,
// where a built-in function reads TRUE as 1. An error in an earlier place is answered first.
// Only the places that take a logical accept one (formulon's recorded Mac Excel 365 answers).

import { isToolPakFunction } from "./emptyArgumentRefusal";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";

/** The places that take a logical: ACCRINT's calc_method; the .INTL weekend, where TRUE reads as 1. */
const LOGICAL_PLACES: Readonly<Record<string, readonly number[]>> = {
  ACCRINT: [7],
  "WORKDAY.INTL": [2],
  "NETWORKDAYS.INTL": [2],
};

/** One argument's value, or undefined when it is not read ahead (a range of cells, an array). */
export type ArgumentReading = FormulaValue | undefined;

const refuses = (name: string, value: ArgumentReading, place: number): boolean => typeof value === "boolean" && !(LOGICAL_PLACES[name] ?? []).includes(place);

const refusedFrom = (name: string, count: number, readAt: (place: number) => ArgumentReading, place: number): boolean => {
  if (place >= count) return false;
  const value = readAt(place);
  if (isSpreadsheetErrorValue(value)) return false;
  return refuses(name, value, place) || refusedFrom(name, count, readAt, place + 1);
};

/** Whether the function named `name` answers #VALUE! for a logical in a place that takes a number.
 *  Its `count` arguments are read in order by `readAt`, up to the first error or refused logical,
 *  which decides: a later argument is not read. */
export const refusesLogicalArgument = (name: string, count: number, readAt: (place: number) => ArgumentReading): boolean =>
  isToolPakFunction(name) && refusedFrom(name, count, readAt, 0);
