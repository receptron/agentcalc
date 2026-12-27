/**
 * The reference texts a FILTER's if_empty may hold back (filterOccurrences.ts), found by their writing alone. Permitted,
 * and nothing else, each written on the grid of the formula's own sheet with no sheet named:
 * - a whole drawing call: `OFFSET(cell or range, rows, cols)` or `INDIRECT("text"&draw)`;
 * - a range `end:end`, each end a cell or a drawing call that names one cell (`OFFSET(cell,rows,cols)`,
 *   `INDIRECT("text"&draw)`, `INDEX(range,draw[,cols])`), one at least a call.
 * An OFFSET's rows and cols, and an INDEX's positions, are each a plain number or a draw of numbers (`drawsOnlyNumbers`,
 * alone or as `IF(TRUE,…)`), one at least a draw. Pure.
 */

import { argumentStarts } from "./argumentStarts";
import { drawsOnlyNumbers } from "./drawnChoiceDecider";
import { isOnExcelGrid } from "./excelGrid";
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";

const CELL = String.raw`\$?[A-Z]{1,3}\$?\d+`;
const WRITTEN_CELL = new RegExp(`^${CELL}$`, "i");
const WRITTEN_RANGE = new RegExp(`^${CELL}:${CELL}$`, "i");
const PLAIN_NUMBER = /^\d+(?:\.\d+)?$/;
const DRAWN_IF = /^IF\(\s*TRUE\s*,(.*)\)$/is;
const CALL_NAME = /^(OFFSET|INDIRECT|INDEX)\(/i;
const INDIRECT_TEXT = /^"[A-Z0-9$:]*"&(.+)$/is;
const RANGE_OPERATOR = ":";
const OFFSET_ARGUMENTS = 3;
const INDIRECT_ARGUMENTS = 1;
const INDEX_ARGUMENTS = { min: 2, max: 3 };

/** Whether `text` is written as a cell, or a range when `range`, on the grid, with no sheet. */
export function isGridReference(text: string, range: boolean): boolean {
  return (range ? WRITTEN_RANGE : WRITTEN_CELL).test(text) && text.split(RANGE_OPERATOR).every((part) => isOnExcelGrid(part.replaceAll("$", "")));
}

/** Whether a position `text` draws numbers only, written alone or as IF(TRUE,…). */
const drawsPosition = (text: string): boolean => drawsOnlyNumbers(DRAWN_IF.exec(text)?.[1] ?? text);

/** Whether `positions` are each a plain number or a draw, one at least a draw. */
const drawPositions = (positions: readonly string[]): boolean =>
  positions.some(drawsPosition) && positions.every((position) => PLAIN_NUMBER.test(position) || drawsPosition(position));

/** The arguments of the call `call`, each without its spaces. */
const argumentsOf = (call: string): string[] => parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1)).map((arg) => arg.trim());

/** The name of the call `text` is whole, upper-cased, with its arguments; null for any other text. */
function wholeCall(text: string): { name: string; args: string[] } | null {
  const name = CALL_NAME.exec(text)?.[1];
  return name === undefined || argumentStarts(text) === null ? null : { name: name.toUpperCase(), args: argumentsOf(text) };
}

/** Whether `call` draws the reference it names: OFFSET of `base` permitted by `isBase`, INDIRECT of text joined with a draw,
 *  or INDEX of a range when `index`. */
function isDrawingCall(text: string, isBase: (base: string) => boolean, index: boolean): boolean {
  const call = wholeCall(text);
  const [first = "", ...rest] = call?.args ?? [];
  if (call?.name === "OFFSET") return call.args.length === OFFSET_ARGUMENTS && isBase(first) && drawPositions(rest);
  if (call?.name === "INDIRECT") return call.args.length === INDIRECT_ARGUMENTS && drawsOnlyNumbers(INDIRECT_TEXT.exec(first)?.[1] ?? "");
  const sized = call !== null && call.args.length >= INDEX_ARGUMENTS.min && call.args.length <= INDEX_ARGUMENTS.max;
  return index && call?.name === "INDEX" && sized && isGridReference(first, true) && drawPositions(rest);
}

/** Whether `end` may end a held range: a written cell, or a drawing call naming one cell. */
const isRangeEnd = (end: string): boolean => isGridReference(end, false) || isDrawingCall(end, (base) => isGridReference(base, false), true);

/** The ends of `text` split at its range operators outside brackets and literals, each without its spaces. */
export function referenceEnds(text: string): string[] {
  const blanked = blankedLiterals(text);
  const cuts = Array.from(blanked).reduce<{ depth: number; at: number[] }>(
    (seen, char, at) => ({
      depth: seen.depth + (char === "(" ? 1 : 0) - (char === ")" ? 1 : 0),
      at: char === RANGE_OPERATOR && seen.depth === 0 ? [...seen.at, at] : seen.at,
    }),
    { depth: 0, at: [] },
  ).at;
  return [-1, ...cuts].map((cut, at) => text.slice(cut + 1, cuts[at] ?? text.length).trim());
}

/** Whether `text` is a reference a FILTER's if_empty may hold back. */
export function isHeldReference(text: string): boolean {
  const ends = referenceEnds(text);
  if (ends.length === 1) return isDrawingCall(text.trim(), (base) => isGridReference(base, false) || isGridReference(base, true), false);
  return ends.length === 2 && ends.every(isRangeEnd) && ends.some((end) => !isGridReference(end, false));
}
