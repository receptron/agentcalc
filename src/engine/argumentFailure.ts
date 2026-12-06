/**
 * An argument whose calculation fails is an error value the function meets in its turn, as an error
 * from a cell or `NA()` is: Excel reads arguments left to right, so `=SUM("abc",1/0)` is the text's
 * #VALUE!, not the later #DIV/0!. A thrown failure would end the function before the earlier argument.
 */

import { isFormulaError } from "./formulaError";
import { spreadsheetError, type SpreadsheetError } from "./spreadsheet-errors";

/** `read`, a formula failure it throws answered as that failure's error value; anything else is rethrown,
 *  and so is the failure of a text `failsWhole` names (a reference to a sheet the workbook lacks is the formula's #REF!). */
export const failureAsValue =
  <T>(read: (text: string) => T, failsWhole: (text: string) => boolean = () => false) =>
  (text: string): T | SpreadsheetError => {
    try {
      return read(text);
    } catch (failure) {
      if (isFormulaError(failure) && !failsWhole(text)) return spreadsheetError(failure.display);
      throw failure;
    }
  };
