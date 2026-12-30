/**
 * An argument that is one range chain with an IFERROR, IFNA or LET for an end (`A1:IFERROR(1/0,A3)`): where that call
 * passes a reference (passedReference.ts), the chain is a reference, read as its cells, as the chain written with the
 * reference in the call's place is. Only a chain whose every end is a written cell or such a call is one. Pure.
 */

import { referenceEnds } from "./heldReferenceText";
import { isCellReferenceArgument } from "./cellReferenceArgument";
import { passesDirectly } from "./passedReference";
import { isRangeWithNonReferenceText } from "./registry";

/** Whether `arg` is one range chain with an end that is no reference, each end a written cell or an IFERROR, IFNA or LET call. */
export function endsAtPassingCall(arg: string): boolean {
  if (!isRangeWithNonReferenceText(arg)) return false;
  return referenceEnds(arg).every((end) => passesDirectly(end) || isCellReferenceArgument(end));
}
