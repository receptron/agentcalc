/**
 * A chain of ranges whose ends are catchers and plain cells, one catcher drawing. Each end alone is read ahead only
 * where nothing else in the formula answers anew, so where one end draws, each kept the others from being read ahead.
 * Permitted here, and nothing else (`isCatcherChainFormula`): the cell's whole formula is one plain reader of one
 * argument, that argument the chain, no cell it writes boxed with the formula's own cell (which would read itself); every end a plain cell of this sheet or an IFERROR or IFNA call (bracket touching
 * the name), at least two of them, of two arguments, its second a plain cell and its first answering a value by its grammar, written only of
 * cells, numbers, operators and calls to RAND, RANDBETWEEN, NOW, TODAY and NA. There a catcher is checked with the
 * catchers after it held as well, and once it is replaced by its cell the next one is read ahead on that text, so each
 * draws in its written order. Pure: whether a text answers a value by its grammar is injected.
 */

import { closingBracket } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";
import { rangeOrCellArea } from "./formulaRefs";
import type { CellCoordinates } from "./cellCoordinates";

/** A call by position: where its name starts and where its bracket closes. */
export interface CallSpan {
  readonly start: number;
  readonly close: number;
}

// The bracket touches the name: `IFERROR (` is no call, as resolveChoiceRanges reads it.
const CATCHER = /^(?:IFERROR|IFNA)\(/i;
const RANGE_STEP = /^\s*:\s*/;
// A cell written on this sheet and nothing glued to it: no call, sheet, name or spill.
const PLAIN_CELL = /^\$?[A-Z]{1,3}\$?\d+(?![\w.(!#])/i;
const WHOLE_CELL = /^\s*\$?[A-Z]{1,3}\$?\d+\s*$/i;
const READER = /^\s*=?\s*(?:SUM|COUNT|COUNTA|ROWS|COLUMNS|AVERAGE|MIN|MAX)\(/i;
const CELL_RUN = /\$?[A-Z]{1,3}\$?\d+/gi;
const FIRST_ARGUMENT_CHARACTERS = /^[\w$.+\-*/^&=<>%(),\s]*$/;
const WORD = /[A-Z_][\w.]*\$?\d*(?:\()?/gi;
const PERMITTED_CALL = /^(?:RAND|RANDBETWEEN|NOW|TODAY|NA)\($/i;
const CELL_WORD = /^\$?[A-Z]{1,3}\$?\d+$/i;
const EXPONENT_WORD = /^E\d*$/i;

/** The name and bracket `text` starts with where it is an IFERROR or IFNA call, its bracket touching its name; else null. */
export const catcherOpening = (text: string): string | null => CATCHER.exec(text)?.[0] ?? null;

/** The catcher call starting at `at` of `blanked`, or null. */
function catcherAt(blanked: string, at: number): CallSpan | null {
  const opening = catcherOpening(blanked.slice(at));
  const close = opening === null ? -1 : closingBracket(blanked, at + opening.length - 1);
  return close < 0 ? null : { start: at, close };
}

/** The next catcher whose call ends the chain of ranges the call closing at `close` of `blanked` (literals blanked)
 *  is in, only plain cells between; null for none. */
export function rightCatcher(blanked: string, close: number): CallSpan | null {
  const step = RANGE_STEP.exec(blanked.slice(close + 1));
  if (step === null) return null;
  const at = close + 1 + step[0].length;
  const cell = PLAIN_CELL.exec(blanked.slice(at));
  return cell === null ? catcherAt(blanked, at) : rightCatcher(blanked, at + cell[0].length - 1);
}

/** The catchers ending the chain of ranges after the call closing at `close` of `blanked`, only plain cells between. */
export function laterCatchers(blanked: string, close: number): CallSpan[] {
  const next = rightCatcher(blanked, close);
  return next === null ? [] : [next, ...laterCatchers(blanked, next.close)];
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

/** Whether `first` is written only of cells, numbers, operators and the permitted calls, and answers a value. */
function isPermittedFirst(first: string, answersValue: (text: string) => boolean): boolean {
  if (!FIRST_ARGUMENT_CHARACTERS.test(first) || !answersValue(first)) return false;
  return (first.match(WORD) ?? []).every((word) => PERMITTED_CALL.test(word) || CELL_WORD.test(word) || EXPONENT_WORD.test(word));
}

/** Whether `text` (one catcher call) has two arguments, a permitted first and a plain cell second. */
function isPermittedCatcher(text: string, answersValue: (text: string) => boolean): boolean {
  const args = parseFunctionArgs(text.slice(text.indexOf("(") + 1, -1));
  const [first = "", second = ""] = args;
  return args.length === 2 && WHOLE_CELL.test(second) && isPermittedFirst(first, answersValue);
}

/** The ends of the chain `chain`, as texts, from `at` on; null where anything but a permitted end or `:` is written. */
function chainEnds(chain: string, at: number): string[] | null {
  const cell = PLAIN_CELL.exec(chain.slice(at));
  const call = cell === null ? catcherAt(chain, at) : null;
  const end = cell === null ? (call?.close ?? -1) + 1 : at + cell[0].length;
  if (end <= at) return null;
  const rest = chain.slice(end);
  if (rest.trim() === "") return [chain.slice(at, end)];
  const step = RANGE_STEP.exec(rest);
  const later = step === null ? null : chainEnds(chain, end + step[0].length);
  return later === null ? null : [chain.slice(at, end), ...later];
}

/** Whether the box spanning every cell written in `chain` holds `own`; an unknown own cell counts as held. */
export function spansCell(chain: string, own: CellCoordinates | undefined): boolean {
  const areas = (chain.match(CELL_RUN) ?? []).map((cell) => rangeOrCellArea(cell.replaceAll("$", "")));
  if (own === undefined || areas.some((area) => area === null)) return true;
  const inRows = areas.some((area) => (area?.firstRow ?? 0) <= own.row) && areas.some((area) => (area?.lastRow ?? 0) >= own.row);
  const inCols = areas.some((area) => (area?.firstCol ?? 0) <= own.col) && areas.some((area) => (area?.lastCol ?? 0) >= own.col);
  return inRows && inCols;
}

/** Whether `formula`, the whole formula of the cell `own`, is a plain reader of one chain of ranges whose ends are
 *  plain cells and permitted catchers, at least two of them, every cell it writes boxed away from `own`. */
export function isCatcherChainFormula(formula: string, answersValue: (text: string) => boolean, own: CellCoordinates | undefined): boolean {
  const reader = formula.includes('"') ? null : READER.exec(formula);
  const open = reader === null ? -1 : reader[0].length - 1;
  if (reader === null || closingBracket(formula, open) !== formula.trimEnd().length - 1) return false;
  const chain = formula.slice(open + 1, formula.trimEnd().length - 1).trim();
  const catchers = chainEnds(chain, 0)?.filter((end) => catcherOpening(end) !== null) ?? [];
  return catchers.length > 1 && catchers.every((end) => isPermittedCatcher(end, answersValue)) && !spansCell(chain, own);
}
