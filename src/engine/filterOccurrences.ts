/**
 * The drawing references a FILTER reads only when it keeps nothing, found in a formula's text without evaluating it,
 * so each can be held unread (heldOccurrences.ts) and resolved, once, if FILTER reads it. Permitted, and nothing else:
 * `FILTER(range,range<op>number,OFFSET(cell,rows,cols))`, the range and cell written on the grid of the formula's own
 * sheet, the include the same range compared with an unsigned number, and the OFFSET's rows and cols each a plain
 * number or a draw of numbers (`drawsOnlyNumbers`, alone or as `IF(TRUE,…)`), one at least a draw; and the whole
 * formula one of ENCLOSING_FORMS around such calls, with or without a trailing `&"|"&RAND()`. Pure.
 */

import { argumentStarts } from "./argumentStarts";
import { drawsOnlyNumbers } from "./drawnChoiceDecider";
import { isOnExcelGrid } from "./excelGrid";
import { followsNameCharacter } from "./nameCharacters";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";
import type { Span } from "./heldDecisions";

const FILTER_CALL = /FILTER\(/gi;
const OFFSET_CALL = /^OFFSET\(/i;
const CELL = String.raw`\$?[A-Z]{1,3}\$?\d+`;
const WRITTEN_CELL = new RegExp(`^${CELL}$`, "i");
const WRITTEN_RANGE = new RegExp(`^${CELL}:${CELL}$`, "i");
const PLAIN_NUMBER = /^\d+(?:\.\d+)?$/;
const COMPARISON = /^(?:<=|>=|<>|[<>=])/;
const DRAWN_IF = /^IF\(\s*TRUE\s*,(.*)\)$/is;
const FILTER_ARGUMENTS = 3;
const OFFSET_ARGUMENTS = 3;
// A character no formula holds, so no name written in the formula reads as a held FILTER's place.
const FILTER_PLACE = "\u0000";
// Other readers may read the held error otherwise, and a LET or LAMBDA around it may rebind its names.
const ENCLOSING_FORMS = new Set(["@", "ROWS(@)", "ABS(@+0)", "POWER(@,@)"].map((form) => form.replace(/@/g, FILTER_PLACE)));
const TRAILING_DRAW = /&"\|"&RAND\(\)$/i;
const LOWER_ASCII = /[a-z]/g;
const LEADING_EQUALS = /^=/;

/** `text` with its ASCII letters upper-cased and nothing else changed: Unicode folding turns `ſ` into `S`. */
const asciiUpperCase = (text: string): string => text.replace(LOWER_ASCII, (letter) => letter.toUpperCase());

/** Whether `stored`, a cell's formula as its author wrote it, is `evaluated` but for ASCII letter case. */
export const writtenAs = (stored: string, evaluated: string): boolean =>
  asciiUpperCase(stored.trim().replace(LEADING_EQUALS, "").trim()) === asciiUpperCase(evaluated.trim());

/** Whether `text` is written as a cell, or a range when `range`, on the grid, with no sheet. */
function isGridReference(text: string, range: boolean): boolean {
  return (range ? WRITTEN_RANGE : WRITTEN_CELL).test(text) && text.split(":").every((part) => isOnExcelGrid(part.replaceAll("$", "")));
}

/** Whether `include` is `range` compared with an unsigned number. */
function comparesRange(include: string, range: string): boolean {
  if (!asciiUpperCase(include).startsWith(asciiUpperCase(range))) return false;
  const rest = include.slice(range.length).trim();
  const operator = COMPARISON.exec(rest)?.[0];
  return operator !== undefined && PLAIN_NUMBER.test(rest.slice(operator.length).trim());
}

/** Whether an OFFSET's displacement `text` draws numbers only, written alone or as IF(TRUE,…). */
const drawsDisplacement = (text: string): boolean => drawsOnlyNumbers(DRAWN_IF.exec(text)?.[1] ?? text);

/** Whether `fallback` is OFFSET of a written cell by displacements each a plain number or a draw, one at least a draw. */
function isDrawingOffset(fallback: string): boolean {
  const starts = OFFSET_CALL.test(fallback) ? argumentStarts(fallback) : null;
  if (starts?.length !== OFFSET_ARGUMENTS) return false;
  const [base = "", ...moves] = argumentsOf(fallback);
  const draws = moves.filter(drawsDisplacement);
  return isGridReference(base, false) && draws.length > 0 && moves.every((move) => PLAIN_NUMBER.test(move) || drawsDisplacement(move));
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
  if (!isGridReference(range, true) || !comparesRange(include, range) || !isDrawingOffset(fallback)) return null;
  const from = start + (starts[FILTER_ARGUMENTS - 1] ?? 0);
  return { call: { start, end: close + 1 }, fallback: { start: from, end: from + fallback.length } };
}

/** Whether `formula`, each of `calls` written as one place, is one of ENCLOSING_FORMS. */
function enclosesPermitted(formula: string, calls: readonly Span[]): boolean {
  const shape = withSpansWritten(formula, calls, () => FILTER_PLACE)
    .trim()
    .replace(TRAILING_DRAW, "");
  return !formula.includes(FILTER_PLACE) && ENCLOSING_FORMS.has(asciiUpperCase(shape));
}

/** The if_empty arguments of `formula`'s permitted FILTER calls, in the order written, where the whole formula is a
 *  permitted form around them; none otherwise. */
export function filterOccurrences(formula: string): Span[] {
  const blanked = blankedLiterals(formula);
  const found = Array.from(blanked.matchAll(FILTER_CALL), (match) => match.index)
    .filter((start) => !followsNameCharacter(blanked, start))
    .flatMap((start) => heldFallback(formula, blanked, start) ?? []);
  return found.length > 0 &&
    enclosesPermitted(
      formula,
      found.map(({ call }) => call),
    )
    ? found.map(({ fallback }) => fallback)
    : [];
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
