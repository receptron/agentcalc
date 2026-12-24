/**
 * Whether a text hands a draw to a helper by name and can answer no reference: such a choice is read once where it is
 * read, as no probe ahead of that reading could find a reference in it. Pure.
 */

import { handsDrawByName } from "./answersAlike";
import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { isLogicalName } from "./boundNames";
import { blankedLiterals } from "./percentOperator";

// INDIRECT makes a reference from text; a LET or LAMBDA binds names that may be spelled as functions.
const REFUSED_CALLS = /^(?:INDIRECT|LET|LAMBDA)$/i;

/** Whether `text` hands a draw to a helper by name and can answer no reference (`answersNoReference`). */
export const handsDrawWithoutReference = (text: string, isBuiltIn: (name: string) => boolean): boolean =>
  handsDrawByName(text) && answersNoReference(text, isBuiltIn);

/** Whether `text` is written only in PERMITTED words, so it can answer no reference and draws only what its words say:
 *  a logical, or a built-in function it calls or hands over other than INDIRECT, LET and LAMBDA. A cell, a sheet and a
 *  defined name are refused too; this rejects some texts that answer no reference, on purpose. */
export function answersNoReference(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  return !/[!'[\]]/.test(blanked) && writtenNames(blanked).every((written) => isFunctionWord(written, isBuiltIn));
}

function isFunctionWord(written: WrittenName, isBuiltIn: (name: string) => boolean): boolean {
  if (written.isReference) return false;
  if (written.callOpen !== -1) return isBuiltIn(written.name) && !REFUSED_CALLS.test(written.name);
  return isLogicalName(written.name) || (isBareName(written) && isBuiltIn(written.name));
}
