/**
 * An argument that is one range chain with an IFERROR, IFNA or LET for an end (`A1:IFERROR(1/0,A3)`): where that call
 * passes a reference (passedReference.ts), the chain is a reference, read as its cells, as the chain written with the
 * reference in the call's place is. Only a chain whose every end is a written cell or such a call is one. Pure.
 */

import { referenceEnds } from "./heldReferenceText";
import { isCellReferenceArgument } from "./cellReferenceArgument";
import { passesDirectly } from "./passedReference";
import { isRangeWithNonReferenceText } from "./registry";

/** Whether `arg` is one range chain whose ends are written cells or IFERROR, IFNA or LET calls, at least one a call. */
export function endsAtPassingCall(arg: string): boolean {
  if (!isRangeWithNonReferenceText(arg)) return false;
  const ends = referenceEnds(arg);
  return ends.some(passesDirectly) && ends.every((end) => passesDirectly(end) || isCellReferenceArgument(end));
}
