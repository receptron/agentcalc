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
  return isWrittenPlainly(blanked) && writtenNames(blanked).every((written) => isFunctionWord(written, isBuiltIn));
}

// The characters a permitted text is written in once its literals are blanked: ASCII names, numbers, operators and
// brackets. A sheet, range, `$`, `#`, `@` or non-ASCII letter (`ABſ` folds to ABS in the registry, not the evaluator) is refused.
const PLAIN_TEXT = /^[A-Za-z0-9_.(),{};+\-*/^&<>=%\s]*$/;
// Each run of word characters, a number with a signed exponent taken whole.
const WORD_RUN = /(?:\d+(?:\.\d*)?|\.\d+)E[+-]\d+(?![A-Za-z0-9_.])|[A-Za-z0-9_.]+/gi;
const NUMBER_RUN = /^(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?$/i;
// A name spaced from its bracket is no call the evaluator makes (`REDUCE (…)` is #NAME?).
const SPACED_CALL = /[\w.]\s+\(/;
// A call or a nested brace inside an array constant is refused: `{REDUCE(…)}` is #ERROR!, no call.
const CALL_IN_ARRAY = /\{[^}]*[({]/;

/** Whether `blanked` is written in PLAIN_TEXT only, each word run a number or a name (`1B1` reads B1 after a number
 *  and `1REDUCE(…)` is no call), every call next to its bracket and none inside an array constant. */
export function isWrittenPlainly(blanked: string): boolean {
  const runs = blanked.match(WORD_RUN) ?? [];
  const wordsPlain = runs.every((run) => NUMBER_RUN.test(run) || /^[A-Za-z_]/.test(run));
  return PLAIN_TEXT.test(blanked) && wordsPlain && !SPACED_CALL.test(blanked) && !CALL_IN_ARRAY.test(blanked);
}

/** `text` with its string literals blanked and its error literals as spaces of their length: an error's `!` is no sheet
 *  qualifier, and a name after its `/` (`#N/A/B1`) is read on its own. */
export const blankedWords = (text: string): string =>
  formulaTokens(blankedLiterals(text), SPREADSHEET_ERRORS)
    .map(({ kind, text: piece }) => (kind === "error" ? " ".repeat(piece.length) : piece))
    .join("")
    .replace(BLANKED_STRING, (literal) => " ".repeat(literal.length));

// A string literal as `blankedLiterals` leaves it: quotes around underscores.
const BLANKED_STRING = /"_*"/g;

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
