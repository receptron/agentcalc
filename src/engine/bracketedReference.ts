/**
 * An argument that is only a reference in brackets is that reference: `(A3)` and `((A1:A3))` read as
 * `A3` and `A1:A3`. A union in brackets (`(A1,B1)`) and a bracket holding more (`(A1)+1`) are not.
 */

import { stripOuterParens } from "./outerParens";
import { isSoleReference } from "./spillCandidate";

/** The reference `arg` holds inside brackets, or `arg` itself when it is anything else. */
export function withoutReferenceBrackets(arg: string): string {
  const written = arg.trim();
  if (!written.startsWith("(")) return arg;
  const inner = stripOuterParens(written);
  return inner !== written && isSoleReference(inner) ? inner : arg;
}
