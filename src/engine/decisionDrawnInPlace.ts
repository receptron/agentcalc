/**
 * Where drawn decisions written after an unheld draw may be left unheld and still be drawn once, in their place, as LET
 * binding every draw in the order written (heldDecisions.ts). Only the forms written here are PERMITTED; any other
 * formula keeps its holds. Pure.
 */

import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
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

const READS_EACH_ONCE: ReadonlySet<string> = new Set(["SUM", "COUNT", "COUNTA", "MAX", "MIN", "AVERAGE", "PRODUCT"]);
const DECISIONS: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH"]);
const SCALAR_DRAWS: ReadonlySet<string> = new Set(["RAND", "RANDBETWEEN"]);
const NO_CALLS: ReadonlySet<string> = new Set();
const SYMBOL = /^[\s+\-*/^<>=(),%]$/;
const ASCII_NAME = /^[A-Za-z]+$/;
const LOGICAL = /^(?:TRUE|FALSE)$/i;
const COMPARISON = /^\s*(?:<=|>=|<>|<|>|=)\s*\d+(?:\.\d+)?\s*$/;
const COUNT = /^\d+$/;

/** Whether `formula` is one call of `SUM`, `COUNT`, `COUNTA`, `MAX`, `MIN`, `AVERAGE` or `PRODUCT` in which each of
 *  `moved` is exactly one whole argument written as a plain decision (`isPlainDecision`), and every other argument is
 *  read once (`isReadOnce`). Another reader, or an operator around the decision, may calculate it again. */
export function drawnInPlace(formula: string, moved: readonly TextSpan[]): boolean {
  const args = readerArguments(formula);
  if (args === null || moved.length === 0) return false;
  const movedEnds = new Map(moved.map(({ start, end }) => [start, end]));
  const wholeArguments = args.filter((arg) => movedEnds.get(arg.start) === arg.end).length === moved.length;
  return wholeArguments && args.every((arg) => (movedEnds.has(arg.start) ? isPlainDecision(arg.text) : isReadOnce(arg.text)));
}

function readerArguments(formula: string): (TextSpan & { text: string })[] | null {
  const starts = argumentStarts(formula);
  const name = formula.slice(0, formula.indexOf("("));
  if (starts === null || !ASCII_NAME.test(name) || !READS_EACH_ONCE.has(name.toUpperCase())) return null;
  return parseFunctionArgs(formula.slice(name.length + 1, -1)).map((text, at) => {
    const start = starts[at] ?? -1;
    return { start, end: start + text.length, text };
  });
}

/** Whether `text` is `IF`, `IFS`, `CHOOSE` or `SWITCH` deciding by a draw of one value (`drawsScalarOnly`) as its
 *  first argument, every other argument a plain value (`isPlain`). A reference a call answers may read otherwise. */
export function isPlainDecision(text: string): boolean {
  const call = calledWith(text, DECISIONS);
  if (call === null) return false;
  const [decider = "", ...answers] = call;
  return drawsScalarOnly(decider) && answers.length > 0 && answers.every(isPlain);
}

/** Whether `decider` is only `RAND` and `RANDBETWEEN` calls, cells on the grid, numbers, logicals, arithmetic and
 *  comparison operators and brackets. A range, an array, a union, a sheet, a name or any other call may answer a table. */
export const drawsScalarOnly = (decider: string): boolean => writtenWith(decider, SCALAR_DRAWS);

/** Whether `text` is cells on the grid, numbers, logicals, arithmetic and comparison operators and brackets alone. */
export const isPlain = (text: string): boolean => writtenWith(text, NO_CALLS);

/** Whether an argument beside the decisions is read once: a plain value, a draw of one value, a table drawn by
 *  `SEQUENCE` (`isTableDraw`), or `IF` deciding by such a table compared with a number between plain values or
 *  `TAKE` of a range by a count. A one-cell table, a drawing answer or any other call may be read again. */
export const isReadOnce = (text: string): boolean => isPlain(text) || drawsScalarOnly(text) || isTableDraw(text) || isTableChoice(text);

/** Whether `text` is `SEQUENCE(rows, columns, start)` with literal counts making more than one cell and a start that
 *  draws one value at most, or `SORT` of such a table. */
export function isTableDraw(text: string): boolean {
  const sorted = calledWith(text, new Set(["SORT"]));
  if (sorted !== null) return sorted.length === 1 && isTableDraw(sorted[0] ?? "");
  const sequence = calledWith(text, new Set(["SEQUENCE"]));
  if (sequence === null || sequence.length !== 3) return false;
  const [rows = "", columns = "", start = ""] = sequence;
  return COUNT.test(rows) && COUNT.test(columns) && Number(rows) * Number(columns) > 1 && drawsScalarOnly(start);
}

function isTableChoice(text: string): boolean {
  const call = calledWith(text, new Set(["IF"]));
  if (call === null || call.length < 2) return false;
  const [decider = "", ...answers] = call;
  return decidesByTable(decider) && answers.every((answer) => isPlain(answer) || isTake(answer));
}

function decidesByTable(decider: string): boolean {
  const sorted = calledWith(decider, new Set(["SORT"]));
  if (sorted !== null && sorted.length === 1 && decidesByTable(sorted[0] ?? "")) return true;
  const end = callEnd(decider);
  return end > 0 && isTableDraw(decider.slice(0, end)) && COMPARISON.test(decider.slice(end));
}

function isTake(text: string): boolean {
  const call = calledWith(text, new Set(["TAKE"]));
  const ends = (call?.[0] ?? "").split(":");
  return call !== null && call.length === 2 && ends.length === 2 && ends.every(isGridCellWord) && COUNT.test(call[1] ?? "");
}

/** The arguments of `text` written as exactly one call of a function in `names`, or null. */
function calledWith(text: string, names: ReadonlySet<string>): string[] | null {
  const open = text.indexOf("(");
  const name = text.slice(0, open);
  if (open < 1 || !ASCII_NAME.test(name) || !names.has(name.toUpperCase()) || callEnd(text) !== text.length) return null;
  return parseFunctionArgs(text.slice(open + 1, -1));
}

/** Where the call `text` starts with ends, past its closing bracket; -1 when it does not start with a call. */
function callEnd(text: string): number {
  const open = text.indexOf("(");
  if (open < 1 || !ASCII_NAME.test(text.slice(0, open))) return -1;
  const close = closingBracket(blankedLiterals(text), open);
  return close < 0 ? -1 : close + 1;
}

function writtenWith(text: string, calls: ReadonlySet<string>): boolean {
  const tokens = formulaTokens(text, SPREADSHEET_ERRORS);
  return tokens.length > 0 && !writesUnion(tokens) && tokens.every((token, at) => isPermittedToken(token, tokens[at + 1], calls));
}

function isPermittedToken({ kind, text }: FormulaToken, next: FormulaToken | undefined, calls: ReadonlySet<string>): boolean {
  if (kind === "number") return true;
  if (kind === "other") return SYMBOL.test(text);
  if (kind !== "word") return false;
  if (next?.text === "(") return ASCII_NAME.test(text) && calls.has(text.toUpperCase());
  return isGridCellWord(text) || LOGICAL.test(text);
}

/** Whether a comma in `tokens` stands inside brackets no call opened, writing a union (`(A1,A2)`). */
function writesUnion(tokens: readonly FormulaToken[]): boolean {
  const opened: boolean[] = [];
  return tokens.some(({ text }, at) => {
    if (text === "(") opened.push(tokens[at - 1]?.kind === "word");
    if (text === ")") opened.pop();
    return text === "," && opened.at(-1) !== true;
  });
}
