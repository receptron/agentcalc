/**
 * Whether a range argument has an operand that is a call answering a value, never a reference (`A1:RAND()`,
 * `SUM(B2):A1`): the range is an error whatever the call answers, so the argument may be evaluated ahead of the call
 * reading it, even where it draws, as the call is then never run to evaluate it again. Pure.
 */

import { formulaTokens, isWhitespace, type FormulaToken } from "./formulaTokens";
import { rangeChains, type RangeOperand } from "./rangeOperands";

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
]);

/** Whether the whole of `text` is one range chain with an operand that is a call of a built-in (`isBuiltIn`) answering
 *  a value. A workbook's own function may answer a reference, so its call does not count. */
export function endsAtValueCall(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const tokens = formulaTokens(text);
  const solid = tokens.flatMap((token, index) => (isWhitespace(token) ? [] : [index]));
  const whole = rangeChains(tokens).find(({ operands }) => operands[0]?.first === solid[0] && operands.at(-1)?.last === solid.at(-1));
  return whole !== undefined && whole.operands.some((operand) => answersValue(tokens, operand, isBuiltIn));
}

function answersValue(tokens: readonly FormulaToken[], { first, kind }: RangeOperand, isBuiltIn: (name: string) => boolean): boolean {
  const name = tokens[first]?.text.toUpperCase() ?? "";
  return kind === "call" && isBuiltIn(name) && !MAY_ANSWER_REFERENCE.has(name);
}
