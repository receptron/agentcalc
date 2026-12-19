/**
 * Whether a formula, as written, holds a bracketed operand beside any range operator (`(A1):B2`, `A1:(B2)`,
 * `OFFSET(A1,ROWS((A1):B2),0)`), at any depth. A chain naming a sheet keeps such brackets, and a reference written in
 * for an IFERROR, IFNA or LET there would leave them round one operand, so none is rewritten in such a formula.
 * Brackets after a name, spaces between or not, are that call's arguments (`OFFSET (A1,0,0):B2`), not a grouping.
 * Pure: reads the formula's tokens, its literals blanked.
 */

import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { isSoleReference } from "./spillCandidate";

const RANGE_OPERATOR = ":";

/** For each `)` of `tokens`, the index of the `(` it closes; -1 for any other token or an unmatched one. */
function openers(tokens: readonly FormulaToken[]): number[] {
  const open: number[] = [];
  return tokens.map((token, at) => {
    if (isOther(token, "(")) open.push(at);
    return isOther(token, ")") ? (open.pop() ?? -1) : -1;
  });
}

/** Whether the brackets opening at `open` group an operand rather than hold a call's arguments. */
function groups(tokens: readonly FormulaToken[], open: number): boolean {
  const before = tokens[open - 1];
  return before?.kind !== "word" || isSoleReference(before.text);
}

/** Whether the range operator at `at` of `tokens` has a bracketed operand on either side. */
function besideBrackets(tokens: readonly FormulaToken[], opened: readonly number[], at: number): boolean {
  if (isOther(tokens[at + 1], "(")) return true;
  const open = opened[at - 1] ?? -1;
  return open >= 0 && groups(tokens, open);
}

/** Whether `formula` holds a bracketed operand beside a range operator. */
export function holdsBracketedRangeOperand(formula: string): boolean {
  const tokens = evaluatorFormTokens(formula).filter((token) => !isWhitespace(token));
  const opened = openers(tokens);
  return tokens.some((token, at) => isOther(token, RANGE_OPERATOR) && besideBrackets(tokens, opened, at));
}
