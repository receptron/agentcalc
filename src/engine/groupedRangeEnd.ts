/**
 * Whether a formula, as written, holds a bracketed operand beside any range operator (`(A1):B2`, `A1:(B2)`,
 * `OFFSET(A1,ROWS((A1):B2),0)`), at any depth. A chain naming a sheet keeps such brackets, and a reference written in
 * for an IFERROR, IFNA or LET there would leave them round one operand, so none is rewritten from such a formula.
 * Brackets right after a name are its arguments (`ATAN2(1,2):A1`). After a space they group behind a name spelled as a
 * cell on the grid (`B1 (A1)`, `$B$5 (A1)`, `LOG10 (A1)`, intersections), and are arguments behind any other name
 * (`OFFSET (A1,0,0):B2`). Pure: reads the formula's tokens, literals blanked.
 */

import { isCellReferenceName } from "./boundNames";
import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { isOther, isWhitespace, type FormulaToken } from "./formulaTokens";

const RANGE_OPERATOR = ":";
const ABSOLUTE_MARK = "$";

/** For each `)` of `tokens`, the index of the `(` it closes; -1 for any other token or an unmatched one. */
function openers(tokens: readonly FormulaToken[]): number[] {
  const open: number[] = [];
  return tokens.map((token, at) => {
    if (isOther(token, "(")) open.push(at);
    return isOther(token, ")") ? (open.pop() ?? -1) : -1;
  });
}

/** Whether the brackets opening at `open` of the spaceless `tokens` group an operand rather than hold a call's
 *  arguments; `spaced` says whether a space stood before them as written. */
function groups(tokens: readonly FormulaToken[], open: number, spaced: boolean): boolean {
  const before = tokens[open - 1];
  if (before?.kind !== "word") return true;
  return spaced && isCellReferenceName(before.text.replaceAll(ABSOLUTE_MARK, ""));
}

/** Whether the range operator at `at` of the spaceless `tokens` has a bracketed operand on either side. */
function besideBrackets(tokens: readonly FormulaToken[], spacedBefore: readonly boolean[], opened: readonly number[], at: number): boolean {
  if (isOther(tokens[at + 1], "(")) return true;
  const open = opened[at - 1] ?? -1;
  return open >= 0 && groups(tokens, open, spacedBefore[open] ?? false);
}

/** Whether `formula` holds a bracketed operand beside a range operator. */
export function holdsBracketedRangeOperand(formula: string): boolean {
  const written = evaluatorFormTokens(formula);
  const kept = written.flatMap((token, at) => (isWhitespace(token) ? [] : [{ token, spaced: at > 0 && isWhitespace(written[at - 1] ?? token) }]));
  const tokens = kept.map(({ token }) => token);
  const spacedBefore = kept.map(({ spaced }) => spaced);
  const opened = openers(tokens);
  return tokens.some((token, at) => isOther(token, RANGE_OPERATOR) && besideBrackets(tokens, spacedBefore, opened, at));
}
