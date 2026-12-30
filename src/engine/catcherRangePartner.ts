/**
 * A chain of ranges whose ends are catchers and plain cells, one catcher drawing. Each end alone is read ahead only
 * where nothing else in the formula answers anew, so where one end draws, each kept the others from being read ahead.
 * Permitted here, and nothing else (`isCatcherChainFormula`): the cell's whole formula is one plain reader of one
 * argument, that argument the chain, and the box of the cells it writes is one the caller admits (resolveChoiceRanges:
 * small, away from the formula's own cell, written only as values or blanks that no table could spill into). Every end is a plain cell of this sheet or an IFERROR or IFNA call (bracket touching the name), at least two
 * of them, of two arguments: the second a plain cell, the first answering a value by its grammar, written only of
 * cells, numbers, operators and calls to RAND, RANDBETWEEN (of two numbers), NOW, TODAY and NA, and with nothing that
 * may fail before its last draw, so no draw is skipped. There a catcher is checked with the catchers after it held as
 * well, and once it is replaced by its cell the next one is read ahead on that text, so each draws in its written
 * order. Iterative, so a long chain cannot overflow the stack. Pure: whether a text answers a value is injected.
 */

import { closingBracket } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";
import { rangeOrCellArea } from "./formulaRefs";
import { type FormulaToken, formulaTokens, isOther } from "./formulaTokens";
import type { CellCoordinates } from "./cellCoordinates";
import type { CellArea } from "./cellArea";
import { indexToColumn } from "./parser";

/** A call by position: where its name starts and where its bracket closes. */
export interface CallSpan {
  readonly start: number;
  readonly close: number;
}

// The bracket touches the name: `IFERROR (` is no call, as resolveChoiceRanges reads it.
const CATCHER = /(?:IFERROR|IFNA)\(/iy;
const RANGE_STEP = /\s*:\s*/y;
// A cell written on this sheet and nothing glued to it: no call, sheet, name or spill.
const PLAIN_CELL = /\$?[A-Z]{1,3}\$?\d+(?![\w.(!#])/iy;
const WHOLE_CELL = /^\s*\$?[A-Z]{1,3}\$?\d+\s*$/i;
const READER = /^\s*=?\s*(?:SUM|COUNT|COUNTA|ROWS|COLUMNS|AVERAGE|MIN|MAX)\(/i;
const CELL_WORD = /^\$?[A-Z]{1,3}\$?\d+$/i;
const PERMITTED_CALL = /^(?:RAND|RANDBETWEEN|NOW|TODAY|NA)$/i;
const OPERATORS = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">", "%", "(", ")", ","]);
// A clock read answers anew as a draw does, so it is placed and counted with the draws.
const DRAW_CALL = /RAND\(\)|RANDBETWEEN\(\d+,\d+\)|NOW\(\)|TODAY\(\)/gi;
const DRAW_NAME = /^(?:RAND(?:BETWEEN)?|NOW|TODAY)$/i;
// RANDBETWEEN's two numbers are checked with the draws; every other permitted call takes no argument.
const BETWEEN_NAME = /^RANDBETWEEN$/i;
// Before the last draw or clock read only what cannot fail may stand: a failing operand ends the sum before it is taken.
const UNFAILING_LEAD = /^(?:[\s(+-]|RAND\(\))*(?:NUMBER\s*[-+*/^](?:[\s(+-]|RAND\(\))*)?$/i;

/** What sticky `pattern` matches at `at` of `text`, or null. */
function stickyAt(pattern: RegExp, text: string, at: number): string | null {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0] ?? null;
}

/** The name and bracket `text` starts with where it is an IFERROR or IFNA call, its bracket touching its name; else null. */
export const catcherOpening = (text: string): string | null => stickyAt(CATCHER, text, 0);

/** The catcher call starting at `at` of `blanked`, or null. */
function catcherAt(blanked: string, at: number): CallSpan | null {
  const opening = stickyAt(CATCHER, blanked, at);
  const close = opening === null ? -1 : closingBracket(blanked, at + opening.length - 1);
  return close < 0 ? null : { start: at, close };
}

/** Where the next end of a chain starts after the end closing at `close` of `blanked`, or -1 past anything but `:`. */
function nextEndStart(blanked: string, close: number): number {
  const step = stickyAt(RANGE_STEP, blanked, close + 1);
  return step === null ? -1 : close + 1 + step.length;
}

/** The next catcher whose call ends the chain of ranges the call closing at `close` of `blanked` (literals blanked)
 *  is in, only plain cells between; null for none. */
export function rightCatcher(blanked: string, close: number): CallSpan | null {
  let at = nextEndStart(blanked, close);
  while (at >= 0) {
    const cell = stickyAt(PLAIN_CELL, blanked, at);
    if (cell === null) return catcherAt(blanked, at);
    at = nextEndStart(blanked, at + cell.length - 1);
  }
  return null;
}

/** The catchers ending the chain of ranges after the call closing at `close` of `blanked`, only plain cells between. */
export function laterCatchers(blanked: string, close: number): CallSpan[] {
  const found: CallSpan[] = [];
  let next = rightCatcher(blanked, close);
  while (next !== null) {
    found.push(next);
    next = rightCatcher(blanked, next.close);
  }
  return found;
}

/** `text` with the call `call` and each of the later calls `later` (in order, apart) written as `held`. */
export function heldAround(text: string, call: CallSpan, later: readonly CallSpan[], held: string): string {
  const pieces = [text.slice(0, call.start), held];
  const from = later.reduce((at, span) => {
    pieces.push(text.slice(at, span.start), held);
    return span.close + 1;
  }, call.close + 1);
  pieces.push(text.slice(from));
  return pieces.join("");
}

/** Where the call that started at `start` of `before` starts in `after`, a rewrite that kept all of `before` from
 *  `start` on as its end; null where it did not. */
export function keptStart(before: string, after: string, start: number): number | null {
  const kept = before.slice(start);
  return after.endsWith(kept) ? after.length - kept.length : null;
}

/** Whether the token at `index` of `tokens` is a cell, a number, an operator, space or a permitted call's name. */
function isPermittedToken(tokens: readonly FormulaToken[], index: number): boolean {
  const token = tokens[index];
  if (token === undefined || token.kind === "number" || token.text.trim() === "") return true;
  if (token.kind === "other") return OPERATORS.has(token.text);
  if (token.kind !== "word") return false;
  const isCall = isOther(tokens[index + 1], "(");
  if (!isCall) return CELL_WORD.test(token.text);
  return PERMITTED_CALL.test(token.text) && (BETWEEN_NAME.test(token.text) || isOther(tokens[index + 2], ")"));
}

/** Whether every draw of `first` is RAND() or RANDBETWEEN of two numbers, before the last only earlier RAND() calls,
 *  signs, brackets and one finite number with its operator, none of which can fail. */
function drawsUnskipped(first: string, tokens: readonly FormulaToken[]): boolean {
  const names = tokens.filter((token) => token.kind === "word" && DRAW_NAME.test(token.text)).length;
  const draws = [...first.matchAll(DRAW_CALL)];
  const lastStart = draws.at(-1)?.index ?? 0;
  const lead = formulaTokens(first.slice(0, lastStart));
  const numbers = lead.filter((token) => token.kind === "number");
  const finite = numbers.every((token) => Number.isFinite(Number(token.text)));
  const shape = lead.map((token) => (token.kind === "number" ? "NUMBER" : token.text)).join("");
  return draws.length === names && numbers.length <= 1 && finite && UNFAILING_LEAD.test(shape);
}

/** Whether `written` is written only of permitted tokens, with no space inside (two operands side by side are no
 *  value), takes each draw, and answers a value. */
function isPermittedFirst(written: string, answersValue: (text: string) => boolean): boolean {
  const first = written.trim();
  if (/\s/.test(first)) return false;
  const tokens = formulaTokens(first);
  return tokens.every((_, index) => isPermittedToken(tokens, index)) && drawsUnskipped(first, tokens) && answersValue(first);
}

/** Whether `text` (one catcher call) has two arguments, a permitted first and a plain cell second. */
function isPermittedCatcher(text: string, answersValue: (text: string) => boolean): boolean {
  const args = parseFunctionArgs(text.slice(text.indexOf("(") + 1, -1));
  const [first = "", second = ""] = args;
  return args.length === 2 && WHOLE_CELL.test(second) && isPermittedFirst(first, answersValue);
}

/** The ends of the chain `chain`, as texts; null where anything but a plain cell, a catcher or `:` is written. */
function chainEnds(chain: string): string[] | null {
  const ends: string[] = [];
  let at = 0;
  while (at >= 0) {
    const cell = stickyAt(PLAIN_CELL, chain, at);
    const end = cell === null ? (catcherAt(chain, at)?.close ?? -1) + 1 : at + cell.length;
    if (end <= at) return null;
    ends.push(chain.slice(at, end));
    if (end === chain.length) return ends;
    at = nextEndStart(chain, end - 1);
  }
  return null;
}

/** The cells written in `chain`, read as tokens so a number such as `1E5` is no cell. */
function writtenCells(chain: string): string[] {
  const tokens = formulaTokens(chain);
  return tokens.filter((token, index) => token.kind === "word" && CELL_WORD.test(token.text) && !isOther(tokens[index + 1], "(")).map((token) => token.text);
}

/** The box spanning every cell written in `chain`; null where it writes none or one past the grid. */
export function chainBox(chain: string): CellArea | null {
  const read = writtenCells(chain).map((cell) => rangeOrCellArea(cell.replaceAll("$", "")));
  return read.reduce<CellArea | null>((box, area, index) => {
    if (area === null || (box === null && index > 0)) return null;
    if (box === null) return area;
    return {
      firstRow: Math.min(box.firstRow, area.firstRow),
      lastRow: Math.max(box.lastRow, area.lastRow),
      firstCol: Math.min(box.firstCol, area.firstCol),
      lastCol: Math.max(box.lastCol, area.lastCol),
    };
  }, null);
}

/** Whether `box` holds `cell`. */
export const boxHolds = (box: CellArea, cell: CellCoordinates): boolean =>
  cell.row >= box.firstRow && cell.row <= box.lastRow && cell.col >= box.firstCol && cell.col <= box.lastCol;

/** How many cells `box` holds. */
export const boxSize = (box: CellArea): number => (box.lastRow - box.firstRow + 1) * (box.lastCol - box.firstCol + 1);

/** `box` written as a range reference. */
export const boxReference = (box: CellArea): string => `${indexToColumn(box.firstCol)}${box.firstRow + 1}:${indexToColumn(box.lastCol)}${box.lastRow + 1}`;

/** Whether `formula`, a cell's whole formula, is a plain reader of one chain of ranges whose ends are plain cells and
 *  permitted catchers, at least two of them, the box of the cells it writes one `safeBox` admits. */
export function isCatcherChainFormula(formula: string, answersValue: (text: string) => boolean, safeBox: (box: CellArea) => boolean): boolean {
  const reader = formula.includes('"') ? null : READER.exec(formula);
  const open = reader === null ? -1 : reader[0].length - 1;
  if (reader === null || closingBracket(formula, open) !== formula.trimEnd().length - 1) return false;
  const chain = formula.slice(open + 1, formula.trimEnd().length - 1).trim();
  const catchers = chainEnds(chain)?.filter((end) => catcherOpening(end) !== null) ?? [];
  const box = catchers.length > 1 && catchers.every((end) => isPermittedCatcher(end, answersValue)) ? chainBox(chain) : null;
  return box !== null && safeBox(box);
}
