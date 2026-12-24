/**
 * Whether a text hands a draw to a helper by name and can answer no reference, the texts whose choice is decided once
 * where it is read: writing what such a text chose loses no reference, and no probe ahead of that reading can find
 * one, so none need draw it. Pure.
 */

import { handsDrawByName } from "./answersAlike";
import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { isLogicalName } from "./boundNames";
import { blankedLiterals } from "./percentOperator";
import { bindingScopes, isBoundAt, type BindingScope } from "./bindingScopes";

const MAKES_REFERENCE_FROM_TEXT = "INDIRECT";

/** Whether `text` hands a draw to a helper by name and can answer no reference (`answersNoReference`). */
export const handsDrawWithoutReference = (text: string, isBuiltIn: (name: string) => boolean): boolean =>
  handsDrawByName(text) && answersNoReference(text, isBuiltIn);

/** Whether `text` names no cell, range, sheet or defined name, every word in it being a logical, a name a LET or
 *  LAMBDA in it binds (which holds only what the text gives it) or a built-in function it calls or hands over, and
 *  calls no INDIRECT, which makes a reference from text. */
export function answersNoReference(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const scopes = bindingScopes(text);
  return !/[!']/.test(blankedLiterals(text)) && writtenNames(text).every((written) => isFunctionWord(written, scopes, isBuiltIn));
}

function isFunctionWord(written: WrittenName, scopes: readonly BindingScope[], isBuiltIn: (name: string) => boolean): boolean {
  if (written.isReference) return false;
  if (isBoundAt(scopes, written.name.toUpperCase(), written.start)) return true;
  if (written.callOpen !== -1) return isBuiltIn(written.name) && written.name.toUpperCase() !== MAKES_REFERENCE_FROM_TEXT;
  return isLogicalName(written.name) || (isBareName(written) && isBuiltIn(written.name));
}
