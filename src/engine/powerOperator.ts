/**
 * Excel's `^` operator with POWER's rules.
 *
 * `caretToPow` writes each `^` as a call `POWER_CALL(base)(exponent)` rather than JS `**`: the
 * finished result alone cannot tell `(-2)^0.5` (NaN) or `10^400` (Infinity), which Excel answers
 * #NUM!, from `1/0`, its #DIV/0!. The call throws the error where the power is taken, so it also
 * holds inside a comparison or a larger sum. Curried, so the expression needs no comma.
 */

import { power } from "./math-ops";
import { propagatedError } from "./formulaError";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";

export const POWER_CALL = "__pow";

const POWER_CALL_NAME = new RegExp(`\\b${POWER_CALL}(?=\\()`, "g");

/** `expr` with the name of each power call taken out, for the character allowlists. */
export const withoutPowerCalls = (expr: string): string => expr.replace(POWER_CALL_NAME, "");

/** The function bound to `POWER_CALL` when an expression runs. */
export const powerOperator =
  (base: unknown) =>
  (exponent: unknown): number => {
    const result = power(Number(base), Number(exponent));
    if (isSpreadsheetErrorValue(result)) throw propagatedError(result.code);
    return result;
  };
