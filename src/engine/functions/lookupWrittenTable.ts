/**
 * What VLOOKUP, HLOOKUP and MATCH answer when their table or lookup array is a value written in
 * place rather than a reference, an array or a call answering a table.
 */

import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";

/** Text is #VALUE! (`MATCH("c3","c3",0)`: Excel reads no table in it); an error is itself; a number
 *  or logical value finds nothing, #N/A (`MATCH(1,1,0)`, `VLOOKUP("x",3,1)`). */
export const writtenTableAnswer = (value: CellValue): SpreadsheetError => {
  if (isSpreadsheetErrorValue(value)) return value;
  return typeof value === "string" ? VALUE_ERROR : NA_ERROR;
};
