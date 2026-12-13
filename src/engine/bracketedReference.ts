/**
 * An argument that is only a reference in brackets is that reference: `(A3)` and `((A1:A3))` read as
 * `A3` and `A1:A3`. A union in brackets (`(A1,B1)`) and a bracket holding more (`(A1)+1`) are not.
 * Brackets around a whole call only group too: `(IFERROR(B1:C1,"#"))` hands over what the call does.
 */

import { stripOuterParens } from "./outerParens";
import { isSoleReference } from "./spillCandidate";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";

const CALL_NAME = /^[A-Z_][A-Z0-9_.]*\s*\(/i;

/** The reference `arg` holds inside brackets, or `arg` itself when it is anything else. */
export function withoutReferenceBrackets(arg: string): string {
  const written = arg.trim();
  if (!written.startsWith("(")) return arg;
  const inner = stripOuterParens(written);
  return inner !== written && isSoleReference(inner) ? inner : arg;
}

/** Whether `text` is one call, whole: a name, its bracket, and nothing after the bracket closes. */
export function isWholeCall(text: string): boolean {
  const name = CALL_NAME.exec(text);
  return name !== null && closingBracket(blankedLiterals(text), name[0].length - 1) === text.length - 1;
}

/** The reference or the call `arg` holds inside brackets, or `arg` itself when it is anything else. */
export function withoutGroupingBrackets(arg: string): string {
  const written = arg.trim();
  if (!written.startsWith("(")) return arg;
  const inner = stripOuterParens(written);
  return inner !== written && isWholeCall(inner) ? inner : withoutReferenceBrackets(arg);
}
