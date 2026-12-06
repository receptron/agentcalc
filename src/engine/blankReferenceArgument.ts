// A reference to one blank cell given as a whole argument, where the function reads it as #VALUE!.
// Excel's recorded answers show MODE and the covariances doing so (`MODE(B2,2,3)` with B2 empty is
// #VALUE!), though MEDIAN, STDEV and the other list functions skip the same blank.

import { VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

/** The first error among some arguments, read as the function reads them, or undefined. */
export type ErrorAmong = (args: string[]) => SpreadsheetError | undefined;

/** Whether an argument names one blank cell; a host that cannot tell has none. */
export type BlankTest = ((arg: string) => boolean) | undefined;

/** Whether an argument is a reference to one cell, and that cell blank. A range is not one cell,
 *  though the host's test reads it by its first cell. */
export const namesOneBlankCell = (arg: string, isBlankReference: BlankTest): boolean => {
  const trimmed = arg.trim();
  return trimmed !== "" && !trimmed.includes(":") && isBlankReference?.(trimmed) === true;
};

/** Where the first argument naming one blank cell stands, or -1. */
export const firstBlankReference = (args: readonly string[], isBlankReference: BlankTest): number =>
  args.findIndex((arg) => namesOneBlankCell(arg, isBlankReference));

/** The call's answer when an argument names a blank cell: an error among the arguments before it,
 *  in argument order, or else #VALUE!. Undefined when no argument names a blank cell. */
export function blankReferenceAnswer(args: string[], isBlankReference: BlankTest, errorAmong: ErrorAmong): SpreadsheetError | undefined {
  const at = firstBlankReference(args, isBlankReference);
  if (at < 0) return undefined;
  return errorAmong(args.slice(0, at)) ?? VALUE_ERROR;
}
