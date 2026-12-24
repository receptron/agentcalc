/**
 * Whether XLOOKUP's lookup array, one value that is an error, is a calculation the whole call answers that error for.
 */
import { loneWrittenError } from "../errorLiterals";
import type { SpreadsheetError } from "../spreadsheet-errors";

/** Whether a lookup array answering the error `lone` and naming `named` (null for no reference) fails as a calculation:
 *  it names no reference, or names that very error (`IF(TRUE,#N/A)`); a reference to an error cell is a cell. */
export const failsAsLookupArray = (lone: SpreadsheetError, named: string | null): boolean => named === null || loneWrittenError(named) === lone.code;
