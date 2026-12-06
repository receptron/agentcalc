// An array constant is known without evaluating anything, so one whose elements hold no error can be
// read ahead of a call even in a place where other arguments may compute a whole array for nothing.

import { parseArrayConstant } from "./arrayExpression";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { CellArray } from "./types";

/** The rows of `text` when it is an array constant (`{-100,110}`) holding no error element;
 *  undefined when it is not an array constant, or holds one (`{1,#N/A}`). */
export const errorFreeArrayConstant = (text: string): CellArray | undefined => {
  const rows = parseArrayConstant(text);
  if (rows === null) return undefined;
  return rows.some((row) => row.some(isSpreadsheetErrorValue)) ? undefined : rows;
};
