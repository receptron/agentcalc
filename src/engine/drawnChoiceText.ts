/**
 * Whether a text holds a choice handing a draw to a helper by name and can answer no reference: no probe ahead of its
 * reading could find a reference in it. Pure.
 */

import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { isLogicalName } from "./boundNames";
import { blankedLiterals } from "./percentOperator";
import { closingBrackets } from "./referenceCalls";
import { handedDrawStarts } from "./drawnOperands";
import { formulaTokens } from "./formulaTokens";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

// INDIRECT makes a reference from text; a LET or LAMBDA binds names that may be spelled as functions.
const REFUSED_CALLS = /^(?:INDIRECT|LET|LAMBDA)$/i;

/** Whether `text` is written only in PERMITTED words, so it can answer no reference and draws only what its words say:
 *  a logical, or a built-in function it calls or hands over other than INDIRECT, LET and LAMBDA. A cell, a range (`1:1`),
 *  a sheet and a defined name are refused too; this rejects some texts that answer no reference, on purpose. */
export function answersNoReference(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const blanked = blankedWords(text);
  return !/[!'[\]:]/.test(blanked) && !SPACED_CALL.test(blanked) && writtenNames(blanked).every((written) => isFunctionWord(written, isBuiltIn));
}

// A name spaced from its bracket is no call the evaluator makes (`REDUCE (…)` is #NAME?), so it is refused.
const SPACED_CALL = /[\w.]\s+\(/;

/** `text` with its string literals blanked and its error literals as spaces of their length: an error's `!` is no sheet
 *  qualifier, and a name after its `/` (`#N/A/B1`) is read on its own. */
const blankedWords = (text: string): string =>
  formulaTokens(blankedLiterals(text), SPREADSHEET_ERRORS)
    .map(({ kind, text: piece }) => (kind === "error" ? " ".repeat(piece.length) : piece))
    .join("");

function isFunctionWord(written: WrittenName, isBuiltIn: (name: string) => boolean): boolean {
  // A call spelled like a cell (`LOG10(1)`) is a call: no cell is followed by a bracket.
  if (written.callOpen !== -1) return isBuiltIn(written.name) && !REFUSED_CALLS.test(written.name);
  if (written.isReference) return false;
  return isLogicalName(written.name) || (isBareName(written) && isBuiltIn(written.name));
}

// A choosing call reads only the argument it chooses; a LET among them is refused by `answersNoReference`.
const CHOOSING_CALL = /^(?:IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA)$/i;

/** Whether `text` can answer no reference (`answersNoReference`) and holds a choosing call with a draw handed to a
 *  helper inside it (`handedDrawStarts`), in one pass over its names. */
export function holdsChoiceHandingDraw(text: string, isBuiltIn: (name: string) => boolean): boolean {
  if (!answersNoReference(text, isBuiltIn)) return false;
  const blanked = blankedWords(text);
  const names = writtenNames(blanked);
  const drawStarts = handedDrawStarts(text);
  if (drawStarts.size === 0) return false;
  const drawsBefore = [...blanked].reduce<number[]>((counts, _, at) => (counts.push((counts[at] ?? 0) + (drawStarts.has(at) ? 1 : 0)), counts), [0]);
  const closes = closingBrackets(blanked);
  return names.some(
    ({ name, callOpen }) => callOpen !== -1 && CHOOSING_CALL.test(name) && (drawsBefore[closes[callOpen] ?? 0] ?? 0) > (drawsBefore[callOpen] ?? 0),
  );
}
