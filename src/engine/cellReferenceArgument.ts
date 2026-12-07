/**
 * Whether an aggregate's argument is written as a cell or a range of cells, perhaps on a named sheet (`A1`, `$A$1:B3`,
 * `Data!A1:B3`, `'My Sheet'!B2`, `A1:Data!B3`): such an argument is read through the range path, so a blank cell
 * gives nothing rather than the 0 a scalar read coerces it to. Every end must be a cell and the whole argument a
 * reference as rangeOperands.ts reads one, so a range with an end that is no reference (`IF(TRUE,5):Sheet2!B2`,
 * `"a":Sheet2!B2`) is no reference argument and is evaluated. Pure.
 */

import { formulaTokens } from "./formulaTokens";
import { wholeReference } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

/** Whether `arg` is written as one cell or a range of cells, perhaps on a named sheet, without brackets. */
export function isCellReferenceArgument(arg: string): boolean {
  const operands = wholeReference(formulaTokens(arg, SPREADSHEET_ERRORS));
  return operands !== null && operands.every((operand) => operand.end === "cell" && !operand.bracketed);
}
