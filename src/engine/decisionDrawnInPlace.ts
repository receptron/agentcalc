/**
 * Where a drawn decision may be left unheld and still be drawn once, in its place (heldDecisions.ts): decided by a draw
 * of one value alone, as a whole argument of a reader that reads each argument once, beside arguments each read once. Pure.
 */

import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { argumentStarts } from "./argumentStarts";
import { blankedLiterals } from "./percentOperator";
import { parseFunctionArgs } from "./expressionText";

const SCALAR_DRAWS: ReadonlySet<string> = new Set(["RAND", "RANDBETWEEN"]);
const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;
const SCALAR_SYMBOL = /^[\s+\-*/^<>=(),%]$/;
const TABLE_DRAWS: ReadonlySet<string> = new Set(["RAND", "RANDBETWEEN", "SEQUENCE", "SORT"]);
const CHOICES: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH", "IFERROR", "IFNA"]);
const ONE_CELL_PICKS: ReadonlySet<string> = new Set(["TAKE", "INDEX", "OFFSET"]);
const NO_CALLS: ReadonlySet<string> = new Set();
const LOGICAL = /^(?:TRUE|FALSE)$/i;
const MANY_CELL_SEQUENCE = /SEQUENCE\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?[,)]/gi;

/** Whether `decider` is PERMITTED as one drawing a value alone: only `RAND` and `RANDBETWEEN` calls, cells, numbers,
 *  arithmetic and comparison operators, brackets and commas. A range, an array, a sheet, a name or any other call may
 *  answer a table, which a choice takes element by element and may decide again. */
export function drawsScalarOnly(decider: string): boolean {
  const tokens = formulaTokens(decider, SPREADSHEET_ERRORS);
  return tokens.length > 0 && tokens.every((token, at) => isScalarToken(token, tokens[at + 1]));
}

const isScalarToken = ({ kind, text }: FormulaToken, next: FormulaToken | undefined): boolean => {
  if (kind === "number") return true;
  if (kind === "other") return SCALAR_SYMBOL.test(text);
  if (kind !== "word") return false;
  return next?.text === "(" ? SCALAR_DRAWS.has(text.toUpperCase()) : CELL.test(text);
};

// Readers that calculate each argument once; any other (AGGREGATE, a catcher, LET, a helper) may calculate one again.
const READS_EACH_ONCE: ReadonlySet<string> = new Set(["SUM", "COUNT", "COUNTA", "MAX", "MIN", "AVERAGE", "PRODUCT"]);

/** Whether `formula` is PERMITTED as one call of a reader in `READS_EACH_ONCE` whose argument starting at `start` is
 *  exactly the text written up to `end`. */
export function standsInReaderOnce(formula: string, start: number, end: number): boolean {
  const starts = argumentStarts(formula);
  const name = blankedLiterals(formula).slice(0, formula.indexOf("(")).toUpperCase();
  if (starts === null || !READS_EACH_ONCE.has(name) || !starts.includes(start)) return false;
  const next = starts.find((at) => at > start) ?? formula.length;
  return /^[,)]$/.test(formula.slice(end, next).trim());
}

/** Whether every argument of the one call `formula` not starting at one of `moved` is PERMITTED as read once: written
 *  only with `RAND`, `RANDBETWEEN`, `SEQUENCE` and `SORT` calls, cells, logicals, numbers and operators, or a choice
 *  deciding by such an argument between answers written with cells, logicals, numbers and operators alone. A choice may
 *  also answer by `TAKE`, `INDEX` or `OFFSET` where it decides by a `SEQUENCE` of literal size above one. Anything else
 *  (a one-cell table a choice hands on, a drawing answer, another call) may be read again beside a draw left unheld. */
export function othersReadOnce(formula: string, moved: readonly number[]): boolean {
  const starts = argumentStarts(formula);
  if (starts === null) return false;
  const args = parseFunctionArgs(formula.slice(formula.indexOf("(") + 1, -1));
  return args.every((arg, at) => moved.includes(starts[at] ?? -1) || isReadOnce(arg.trim()));
}

const isReadOnce = (arg: string): boolean => writtenWith(arg, TABLE_DRAWS, false) || isChoiceReadOnce(arg);

function isChoiceReadOnce(arg: string): boolean {
  const open = arg.indexOf("(");
  if (open < 1 || argumentStarts(arg) === null || !CHOICES.has(arg.slice(0, open).toUpperCase())) return false;
  const [decider = "", ...answers] = parseFunctionArgs(arg.slice(open + 1, -1));
  const picks = decidesManyCells(decider) ? ONE_CELL_PICKS : NO_CALLS;
  return writtenWith(decider, TABLE_DRAWS, false) && answers.every((answer) => writtenWith(answer, picks, picks.size > 0));
}

const decidesManyCells = (decider: string): boolean =>
  [...decider.matchAll(MANY_CELL_SEQUENCE)].some(([, rows = "1", columns = "1"]) => Number(rows) * Number(columns) > 1);

function writtenWith(text: string, calls: ReadonlySet<string>, ranges: boolean): boolean {
  const tokens = formulaTokens(text, SPREADSHEET_ERRORS);
  return tokens.length > 0 && !writesUnion(tokens) && tokens.every((token, at) => isPlainToken(token, tokens[at + 1], calls, ranges));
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

function isPlainToken({ kind, text }: FormulaToken, next: FormulaToken | undefined, calls: ReadonlySet<string>, ranges: boolean): boolean {
  if (kind === "number") return true;
  if (kind === "other") return SCALAR_SYMBOL.test(text) || (ranges && text === ":");
  if (kind !== "word") return false;
  return next?.text === "(" ? calls.has(text.toUpperCase()) : CELL.test(text) || LOGICAL.test(text);
}
