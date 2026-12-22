/**
 * Whether a formula is one FORMATNUMBER call and nothing more, so its cell shows the format the call
 * attached: arithmetic on the call (`=FORMATNUMBER(A1,"0.00")+1`) uses the number and drops it. Pure.
 */

import { stripOuterParens } from "./outerParens";
import { closesBeforeEnd } from "./callExtent";

const FORMATNUMBER_CALL = /^FORMATNUMBER\s*\(([\s\S]*)\)$/i;

/** Whether `formula` (with or without its `=`) is one whole FORMATNUMBER call, perhaps in brackets. */
export function isWholeFormatNumberCall(formula: string): boolean {
  const body = stripOuterParens(formula.trim().replace(/^=/, ""));
  const argumentText = FORMATNUMBER_CALL.exec(body)?.[1];
  return argumentText !== undefined && !closesBeforeEnd(argumentText);
}
