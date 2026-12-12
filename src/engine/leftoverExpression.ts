/**
 * The evaluator's answer for what is left of a formula once no earlier reading took it.
 *
 * Starting and ending with a quote does not make one literal: `"a"&FOO&"b"` does too, and taken as one
 * it answered its own text (`a"&FOO&"b`) where Excel answers #NAME?.
 */

import { undefinedNameError } from "./formulaError";
import { isLoneLiteral, literalText } from "./stringLiterals";
import { unresolvedName } from "./unresolvedName";

/** One string literal's text; a name still standing throws #NAME?; anything else is `expr` as it is. */
export function leftoverAnswer(expr: string): string {
  const trimmed = expr.trim();
  if (isLoneLiteral(trimmed)) return literalText(trimmed);
  const leftoverName = unresolvedName(expr);
  if (leftoverName !== undefined) throw undefinedNameError(leftoverName);
  return expr;
}
