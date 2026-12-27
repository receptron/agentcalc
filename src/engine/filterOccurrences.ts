/**
 * The drawing references a FILTER reads only when it keeps nothing, found in a formula's text without evaluating it,
 * so each can be held unread (heldOccurrences.ts) and resolved, once, if FILTER reads it. Permitted, and nothing else:
 * `FILTER(range,range<op>number,fallback)`, the range written on the grid of the formula's own sheet, the include the
 * same range compared with an unsigned number, the fallback a reference `isHeldReference` (heldReferenceText.ts)
 * permits; and the whole formula one of ENCLOSING_FORMS around such calls, with or without a trailing `&"|"&RAND()`.
 * Pure.
 */

import { argumentStarts } from "./argumentStarts";
import { isGridReference, isHeldReference, referenceEnds } from "./heldReferenceText";
import { followsNameCharacter } from "./nameCharacters";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";
import type { Span } from "./heldDecisions";

const FILTER_CALL = /FILTER\(/gi;
const PLAIN_NUMBER = /^\d+(?:\.\d+)?$/;
const COMPARISON = /^(?:<=|>=|<>|[<>=])/;
const FILTER_ARGUMENTS = 3;
// A character no formula holds, so no name written in the formula reads as a held FILTER's place.
const FILTER_PLACE = "\u0000";
// Other readers may read the held error otherwise, and a LET or LAMBDA around it may rebind its names.
const ENCLOSING_FORMS = new Set(["@", "ROWS(@)", "ABS(@+0)", "POWER(@,@)"].map((form) => form.replace(/@/g, FILTER_PLACE)));
const RANGE_FORMS = new Set(["@", "ROWS(@)", "ABS(@+0)"].map((form) => form.replace(/@/g, FILTER_PLACE)));
const TRAILING_DRAW = /&"\|"&RAND\(\)$/i;
const LOWER_ASCII = /[a-z]/g;
const LEADING_EQUALS = /^=/;

/** `text` with its ASCII letters upper-cased and nothing else changed: Unicode folding turns `ſ` into `S`. */
const asciiUpperCase = (text: string): string => text.replace(LOWER_ASCII, (letter) => letter.toUpperCase());

/** Whether `stored`, a cell's formula as its author wrote it, is `evaluated` but for ASCII letter case. */
export const writtenAs = (stored: string, evaluated: string): boolean =>
  asciiUpperCase(stored.trim().replace(LEADING_EQUALS, "").trim()) === asciiUpperCase(evaluated.trim());

/** Whether `include` is `range` compared with an unsigned number. */
function comparesRange(include: string, range: string): boolean {
  if (!asciiUpperCase(include).startsWith(asciiUpperCase(range))) return false;
  const rest = include.slice(range.length).trim();
  const operator = COMPARISON.exec(rest)?.[0];
  return operator !== undefined && PLAIN_NUMBER.test(rest.slice(operator.length).trim());
}

/** The arguments of the call `call`, each without its spaces. */
const argumentsOf = (call: string): string[] => parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1)).map((arg) => arg.trim());

/** The FILTER call starting at `start` of `formula` and the span of its if_empty, when it is a permitted one; or null. */
function heldFallback(formula: string, blanked: string, start: number): { call: Span; fallback: Span } | null {
  const close = closingBracket(blanked, start + "FILTER".length);
  const call = close < 0 ? "" : formula.slice(start, close + 1);
  const starts = argumentStarts(call);
  if (starts?.length !== FILTER_ARGUMENTS) return null;
  const [range = "", include = "", fallback = ""] = argumentsOf(call);
  if (!isGridReference(range, true) || !comparesRange(include, range) || !isHeldReference(fallback)) return null;
  const from = start + (starts[FILTER_ARGUMENTS - 1] ?? 0);
  return { call: { start, end: close + 1 }, fallback: { start: from, end: from + fallback.length } };
}

/** Whether `formula`, each of `calls` written as one place, is one of ENCLOSING_FORMS, or of RANGE_FORMS where a
 *  fallback is a range: a range's error, read ahead where the range is written, stops a later draw or operand. */
function enclosesPermitted(formula: string, calls: readonly Span[], wholeCalls: boolean): boolean {
  const shape = withSpansWritten(formula, calls, () => FILTER_PLACE).trim();
  const forms = wholeCalls ? ENCLOSING_FORMS : RANGE_FORMS;
  const enclosing = asciiUpperCase(wholeCalls ? shape.replace(TRAILING_DRAW, "") : shape);
  return !formula.includes(FILTER_PLACE) && forms.has(enclosing);
}

/** The if_empty arguments of `formula`'s permitted FILTER calls, in the order written, where the whole formula is a
 *  permitted form around them; none otherwise. */
export function filterOccurrences(formula: string): Span[] {
  const blanked = blankedLiterals(formula);
  const found = Array.from(blanked.matchAll(FILTER_CALL), (match) => match.index)
    .filter((start) => !followsNameCharacter(blanked, start))
    .flatMap((start) => heldFallback(formula, blanked, start) ?? []);
  const fallbacks = found.map(({ fallback }) => fallback);
  const wholeCalls = fallbacks.every(({ start, end }) => referenceEnds(formula.slice(start, end)).length === 1);
  const permitted =
    found.length > 0 &&
    enclosesPermitted(
      formula,
      found.map(({ call }) => call),
      wholeCalls,
    );
  return permitted ? fallbacks : [];
}

/** `formula` with each of `spans` (in order, apart) written as what `write` answers for its text. */
export function withSpansWritten(formula: string, spans: readonly Span[], write: (text: string) => string): string {
  const pieces: string[] = [];
  const from = spans.reduce((at, { start, end }) => {
    pieces.push(formula.slice(at, start), write(formula.slice(start, end)));
    return end;
  }, 0);
  pieces.push(formula.slice(from));
  return pieces.join("");
}
