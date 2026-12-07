/**
 * How many areas a reference written in a formula has: one for a cell or a range, and for a union
 * (`(A1:B2,C3)`, ranges joined by commas inside brackets) the areas of its pieces. Read from the
 * text alone, as AREAS and INDEX's area number need only the reference's shape. Pure.
 */

import { stripOuterParens } from "./outerParens";
import { parseFunctionArgs } from "./expressionText";
import { isSoleReference } from "./spillCandidate";

/** The areas `text` names, each a reference, in order (a union's pieces flattened), or null when it is
 *  no reference or union of references. */
export function unionPieces(text: string): string[] | null {
  const inner = stripOuterParens(text);
  if (isSoleReference(inner)) return [inner];
  if (inner === text.trim()) return null;
  const pieces = parseFunctionArgs(inner);
  if (pieces.length < 2) return null;
  const nested = pieces.map(unionPieces);
  return nested.every((areas): areas is string[] => areas !== null) ? nested.flat() : null;
}

/** The number of areas `text` names, or null when it is no reference or union of references. */
export const areaCount = (text: string): number | null => unionPieces(text)?.length ?? null;

/** Whether `text` is a union of two or more areas, not a single reference. */
export const isUnion = (text: string): boolean => (unionPieces(text)?.length ?? 0) > 1;
