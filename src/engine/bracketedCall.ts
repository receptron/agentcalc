/**
 * A formula that is one call in brackets is that call: `(INDEX(A1:A3,{2}))` and `((SORT(A1:A3)))` are
 * read as the call written inside, as a bracketed reference is read as the reference. A LAMBDA call
 * writes each argument in brackets, so this is what lets one pass a blank element on. Pure.
 */

import { FUNCTION_NAME_SOURCE } from "./functionName";
import { stripOuterParens } from "./outerParens";
import { closesBeforeEnd } from "./callExtent";

const LONE_CALL = new RegExp(`^${FUNCTION_NAME_SOURCE}\\((.*)\\)$`, "is");

/** Whether `text` is one call and nothing more (`SUM(A1)`, not `SUM(A1)+SUM(B1)`). */
const isLoneCall = (text: string): boolean => {
  const argumentText = LONE_CALL.exec(text)?.[1];
  return argumentText !== undefined && !closesBeforeEnd(argumentText);
};

/** The call `formula` holds inside brackets that wrap all of it, or null when it is anything else. */
export function callInBrackets(formula: string): string | null {
  const written = formula.trim();
  if (!written.startsWith("(")) return null;
  const inner = stripOuterParens(written);
  return inner !== written && isLoneCall(inner) ? inner : null;
}
