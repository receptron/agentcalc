/**
 * Whether a range argument has an operand that is a call answering a value, never a reference (`A1:RAND()`,
 * `SUM(B2):A1`), and no operand a call that may answer one: the range is an error whatever the call answers, so the
 * argument may be evaluated ahead of the call reading it, even where it draws. Pure.
 */

import { formulaTokens, isWhitespace, type FormulaToken } from "./formulaTokens";
import { blankedLiterals } from "./percentOperator";
import { rangeChains, type RangeOperand } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

// Built-in calls that may answer a reference beside `:`; every other built-in answers a value there.
const MAY_ANSWER_REFERENCE: ReadonlySet<string> = new Set([
  "IF",
  "IFS",
  "IFERROR",
  "IFNA",
  "CHOOSE",
  "SWITCH",
  "LET",
  "LAMBDA",
  "INDEX",
  "OFFSET",
  "INDIRECT",
  "TRIMRANGE",
  "ANCHORARRAY",
  "XLOOKUP",
  "TAKE",
  "DROP",
]);

/** Whether the whole of `text` is one range chain with an operand that is a call of a built-in (`isBuiltIn`) answering
 *  a value, and none a call that may answer a reference: a workbook's own function may answer one. */
export function endsAtValueCall(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const tokens = formulaTokens(blankedLiterals(text), SPREADSHEET_ERRORS);
  const solid = tokens.flatMap((token, index) => (isWhitespace(token) ? [] : [index]));
  const whole = rangeChains(tokens).find(({ operands }) => operands[0]?.first === solid[0] && operands.at(-1)?.last === solid.at(-1));
  const calls = whole?.operands.filter(({ kind }) => kind === "call") ?? [];
  return calls.length > 0 && calls.every((operand) => answersValue(tokens, operand, isBuiltIn));
}

function answersValue(tokens: readonly FormulaToken[], { first }: RangeOperand, isBuiltIn: (name: string) => boolean): boolean {
  const name = tokens[first]?.text.toUpperCase() ?? "";
  return isBuiltIn(name) && !MAY_ANSWER_REFERENCE.has(name);
}
