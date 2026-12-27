/**
 * The operand a whole IF with a written TRUE or FALSE decider selects, when that operand is written only in numbers,
 * written errors, `NA()`, arithmetic and brackets: so it answers one value, drawing and reading nothing, whatever the
 * other operand is (#644). Null for any other text. Pure.
 */
import { wholeCall } from "./heldDecisions";
import { loneBoolean } from "./logicalLiterals";
import { stripOuterParens } from "./outerParens";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

// The arguments of an IF whose decider picks one of two written operands.
const DECIDED_IF_ARGUMENTS = 3;
const WRITTEN_ERROR = new RegExp(SPREADSHEET_ERRORS.map((code) => code.replace(/[/?!]/g, String.raw`\$&`)).join("|"), "gi");
// A space between NA and its bracket makes it a name, not a call (heldDecisions.ts).
const NA_CALL = /(?<![\w.])NA\(\s*\)/gi;
const NUMBER = /(?<![\w.])(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?(?![\w.])/gi;
// What is left of a scalar calculation once its numbers, errors and NA() calls are taken out.
const ARITHMETIC = /^[\s+\-*/^%()]*$/;

/** Whether `operand` is written only in numbers, written errors, `NA()`, arithmetic and brackets, at least one of the
 *  first three among them. */
export function isScalarCalculation(operand: string): boolean {
  const left = operand.replace(WRITTEN_ERROR, " ").replace(NA_CALL, " ").replace(NUMBER, " ");
  return left !== operand && ARITHMETIC.test(left);
}

/** The operand `text`, a whole IF deciding on a written TRUE or FALSE, selects, when it is a scalar calculation. */
export function selectedScalarOperand(text: string): string | null {
  const call = wholeCall(text);
  if (call?.name !== "IF" || call.args.length !== DECIDED_IF_ARGUMENTS) return null;
  const decider = loneBoolean(stripOuterParens(call.args[0] ?? "").toLowerCase());
  const operand = decider === null ? null : (call.args[decider ? 1 : 2] ?? "");
  return operand !== null && isScalarCalculation(operand) ? operand : null;
}
