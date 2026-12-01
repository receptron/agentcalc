/**
 * How many areas a reference written in a formula has: one for a cell or a range, and for a union
 * (`(A1:B2,C3)`, ranges joined by commas inside brackets) the areas of its pieces. Read from the
 * text alone, as AREAS needs only the reference's shape. Pure.
 */

import { stripOuterParens } from "./condition";
import { parseFunctionArgs } from "./expressionText";
import { isSoleReference } from "./spillCandidate";

/** The number of areas `text` names, or null when it is no reference or union of references. */
export function areaCount(text: string): number | null {
  const inner = stripOuterParens(text);
  if (isSoleReference(inner)) return 1;
  if (inner === text.trim()) return null;
  const pieces = parseFunctionArgs(inner);
  if (pieces.length < 2) return null;
  const counts = pieces.map(areaCount);
  return counts.every((count): count is number => count !== null) ? counts.reduce((total, count) => total + count, 0) : null;
}
