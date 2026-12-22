/**
 * Whether a formula is one FORMATNUMBER call and nothing more, so its cell shows the format the call
 * attached: arithmetic on the call uses the number and drops the format. Pure.
 */

import { stripOuterParens } from "./outerParens";
import { closesBeforeEnd } from "./callExtent";
import { internalLiterals } from "./stringLiterals";
import { withBracketContentsEmptied } from "./bracketContents";

const FORMATNUMBER_CALL = /^FORMATNUMBER\s*\(([\s\S]*)\)$/i;

/** Whether `formula` (with or without its `=`) is one whole FORMATNUMBER call, perhaps in brackets. A table
 *  column's name may hold `(` or `)`, so `[…]` is emptied first; literals are read as the evaluator reads them,
 *  so a `\` ending one (`"\"`) hides no closing quote. */
export function isWholeFormatNumberCall(formula: string): boolean {
  const body = stripOuterParens(internalLiterals(withBracketContentsEmptied(formula.trim().replace(/^=/, ""))));
  const argumentText = FORMATNUMBER_CALL.exec(body)?.[1];
  return argumentText !== undefined && !closesBeforeEnd(argumentText);
}
