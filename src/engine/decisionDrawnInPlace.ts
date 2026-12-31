/**
 * Where the drawn decision of a whole cell formula, written after a draw it does not hold, may be left unheld and still be
 * drawn once in its place, as LET binding every draw in the order written (heldDecisions.ts `spansInWrittenOrder`).
 * Only the shapes written here are PERMITTED (the forms of #1045); any other formula keeps its holds. Pure.
 */

import { argumentStarts } from "./argumentStarts";
import { parseFunctionArgs } from "./expressionText";
import { isGridCellWord } from "./excelGrid";
import { closingBracket } from "./referenceCalls";
import { blankedLiterals } from "./percentOperator";

/** A place in a formula: from `start` up to `end`. */
export interface TextSpan {
  readonly start: number;
  readonly end: number;
}

const ASCII_NAME = /^[A-Za-z]+$/;
const NUMBER = /^\d+(?:\.\d+)?$/;
const COUNT = /^\d+$/;
const DRAW = /^RAND\(\)$/i;
const DRAW_COMPARED = /^RAND\(\)(?:\s*(?:<=|>=|<|>)\s*\d+(?:\.\d+)?)?$/i;
const DRAWN_SIBLING = /^-?RAND\(\)$/i;
const COMPARED_TAIL = /^\s*(?:<=|>=|<|>)\s*\d+(?:\.\d+)?$/;

/** Whether `formula` is one `SUM` call whose last argument is exactly the one span of `moved`, written as a plain
 *  decision (`isPlainDecision`), and whose every other argument is read once (`isReadOnce`). */
export function drawnInPlace(formula: string, moved: readonly TextSpan[]): boolean {
  const args = sumArguments(formula);
  const last = args?.at(-1);
  const [decision] = moved;
  if (!args || last === undefined || decision === undefined || moved.length !== 1) return false;
  const isLast = last.start === decision.start && last.end === decision.end;
  return isLast && isPlainDecision(last.text) && args.slice(0, -1).every((arg) => isReadOnce(arg.text));
}

function sumArguments(formula: string): (TextSpan & { text: string })[] | null {
  const starts = argumentStarts(formula);
  if (starts === null || calledWith(formula, "SUM") === null) return null;
  return parseFunctionArgs(formula.slice(formula.indexOf("(") + 1, -1)).map((text, at) => {
    const start = starts[at] ?? -1;
    return { start, end: start + text.length, text };
  });
}

/** Whether `text` is `IF(RAND(), a, b)`, the draw perhaps compared with a number, each answer a grid cell or a number. */
export function isPlainDecision(text: string): boolean {
  const args = calledWith(text, "IF");
  if (args?.length !== 3) return false;
  const [decider = "", ...answers] = args;
  return DRAW_COMPARED.test(decider) && answers.every(isValue);
}

/** Whether an argument beside the decision is read once: a grid cell, a number, `RAND()` or `-RAND()`, a table drawn
 *  by `SEQUENCE` (`isTableDraw`), or `IF` deciding by such a table compared with a number (`isTableChoice`). */
export const isReadOnce = (text: string): boolean => isValue(text) || DRAWN_SIBLING.test(text) || isTableDraw(text) || isTableChoice(text);

/** Whether `text` is `SEQUENCE(rows, columns, RAND())` with literal counts making more than one cell. */
export function isTableDraw(text: string): boolean {
  const args = calledWith(text, "SEQUENCE");
  if (args?.length !== 3) return false;
  const [rows = "", columns = "", start = ""] = args;
  return COUNT.test(rows) && COUNT.test(columns) && Number(rows) * Number(columns) > 1 && DRAW.test(start);
}

/** Whether `text` is `IF` deciding by a `SEQUENCE` table compared with a number, perhaps inside `SORT` or sorted before
 *  the comparison, between grid cells, numbers or `TAKE` of a grid range by a count, with two or three arguments. */
export function isTableChoice(text: string): boolean {
  const args = calledWith(text, "IF");
  if (args === null || args.length < 2 || args.length > 3) return false;
  const [decider = "", ...answers] = args;
  return decidesByTable(decider) && answers.every((answer) => isValue(answer) || isTake(answer));
}

function decidesByTable(decider: string): boolean {
  const sorted = calledWith(decider, "SORT");
  if (sorted?.length === 1 && isComparedTable(sorted[0] ?? "")) return true;
  return isComparedTable(decider);
}

function isComparedTable(text: string): boolean {
  const end = callEnd(text);
  if (end < 0 || !COMPARED_TAIL.test(text.slice(end))) return false;
  const table = text.slice(0, end);
  const sorted = calledWith(table, "SORT");
  return isTableDraw(sorted?.length === 1 ? (sorted[0] ?? "") : table);
}

function isTake(text: string): boolean {
  const args = calledWith(text, "TAKE");
  const ends = (args?.[0] ?? "").split(":");
  return args?.length === 2 && ends.length === 2 && ends.every(isGridCellWord) && COUNT.test(args[1] ?? "");
}

const isValue = (text: string): boolean => isGridCellWord(text) || NUMBER.test(text);

/** The arguments of `text` written as exactly one call of `name` (ASCII, any case), or null. */
function calledWith(text: string, name: string): string[] | null {
  const open = text.indexOf("(");
  const written = text.slice(0, open);
  if (open < 1 || !ASCII_NAME.test(written) || written.toUpperCase() !== name || callEnd(text) !== text.length) return null;
  return parseFunctionArgs(text.slice(open + 1, -1));
}

/** Where the call `text` starts with ends, past its closing bracket; -1 when it does not start with a call. */
function callEnd(text: string): number {
  const open = text.indexOf("(");
  if (open < 1 || !ASCII_NAME.test(text.slice(0, open))) return -1;
  const close = closingBracket(blankedLiterals(text), open);
  return close < 0 ? -1 : close + 1;
}
