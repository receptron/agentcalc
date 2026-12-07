/**
 * Whether an aggregate's argument is written as a cell or a cell range, perhaps on a named sheet (`A1`, `$A$1:B3`,
 * `Data!A1:B3`, `'My Sheet'!B2`, `A1:Data!B3`): such an argument is read through the range path, so a blank cell
 * gives nothing rather than the 0 a scalar read coerces it to. What stands before the last `!` must be a sheet name
 * as a reference writes it, perhaps after the range's earlier ends, so a range with an end that is no reference
 * (`IF(TRUE,5):Sheet2!B2`, `"a":Sheet2!B2`) is no reference argument and is evaluated. Pure.
 */

import { UNQUOTED_SHEET_NAME } from "./sheetReference";

const CELL = String.raw`\$?[A-Z]+\$?\d+`;
// `A1`, `$A$1`, `AA100`: column letters then row digits, each half optionally prefixed by `$`.
const CELL_REFERENCE_PATTERN = new RegExp(`^${CELL}$`, "i");
// A cell, a column or a row: what each end of a range is written as.
const RANGE_END = String.raw`(?:${CELL}|\$?[A-Z]{1,3}|\$?\d+)`;
const SHEET_PREFIX = String.raw`(?:'(?:[^']|'')+'|${UNQUOTED_SHEET_NAME})!`;
// What may stand before the last `!`: a sheet, perhaps after the range's earlier ends (each perhaps on a sheet).
const WRITTEN_PREFIX = new RegExp(`^(?:(?:${SHEET_PREFIX})?${RANGE_END}:)*${SHEET_PREFIX}$`, "iu");

const isCellReference = (segment: string): boolean => CELL_REFERENCE_PATTERN.test(segment);

/** The reference after the last `!`, the whole text when it has none, or "" when what stands before that `!` is
 *  not written as references write it. */
function withoutSheetPrefix(value: string): string {
  const reference = value.lastIndexOf("!") + 1;
  return reference === 0 || WRITTEN_PREFIX.test(value.slice(0, reference).trimStart()) ? value.slice(reference) : "";
}

const isRangeReference = (value: string): boolean => {
  const [start, end] = withoutSheetPrefix(value).split(":");
  if (!start || !end) return false;
  return isCellReference(start) && isCellReference(end);
};

/** Whether `arg` is written as one cell or a range of two cells, perhaps on a named sheet. */
export const isCellReferenceArgument = (arg: string): boolean => isRangeReference(arg) || isCellReference(withoutSheetPrefix(arg));
