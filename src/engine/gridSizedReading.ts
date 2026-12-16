/**
 * Whether a whole-column or whole-row reference is answered from the grid's size alone, told from
 * the text around it: its size (the sole argument of ROWS or COLUMNS), its blanks counted without
 * being listed (COUNTBLANK), or one place in it (INDEX at a written position, OFFSET moved by a
 * written step and given no new size). None of these builds the cells past the sheet's data, so the
 * reference can span the whole grid there, as Excel's does. A call whose position or step is
 * calculated could pick a whole line, which would be built cell by cell: it reads the sheet's data. TRIMRANGE's
 * range is read as the call is, so an edge the call keeps stays at the grid's end (`ROWS(TRIMRANGE(A:A,1))`). Pure.
 */

import { matchStartingName } from "./nameCharacters";
import { codeUnits } from "./codeUnits";

/** Which way the reference spans the grid, and whether it is one column or row. */
export interface WholeAxis {
  byRows: boolean;
  oneLine: boolean;
}

const SIZE_CALL_BEFORE = /(?<![\w.$])(?:ROWS|COLUMNS|COUNTBLANK)\s*\(\s*$/i;
const INDEX_CALL_BEFORE = /(?<![\w.$])INDEX\s*\(\s*$/i;
const OFFSET_CALL_BEFORE = /(?<![\w.$])OFFSET\s*\(\s*$/i;
const TRIMRANGE_CALL_BEFORE = /(?<![\w.$])TRIMRANGE\s*\(\s*$/i;
const CLOSES_CALL = /^\s*\)/;
const WRITTEN_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?$/i;
const OPENING_RUN = /(?:\(\s*)+$/;
// The call's own opening bracket, the first of a run of them before the reference.
const CALL_BRACKETS = 1;

/** A position or step written as a number that is not 0 once truncated, as INDEX and OFFSET read it. */
const isWrittenStep = (arg: string | undefined): boolean => arg !== undefined && WRITTEN_NUMBER.test(arg) && Math.trunc(Number(arg)) !== 0;

/** Where the bracket depth of `text` first drops below 0, and where a comma stands at depth 0 before. */
function argumentCuts(text: string): { commas: number[]; close: number } {
  const state = { depth: 0, quoted: false, close: -1 };
  const commas: number[] = [];
  codeUnits(text).some((char, index) => {
    if (char === "'") state.quoted = !state.quoted;
    if (state.quoted) return false;
    if (char === "(" || char === "{") state.depth += 1;
    if (char === ")" || char === "}") state.depth -= 1;
    if (state.depth < 0) state.close = index;
    if (char === "," && state.depth === 0) commas.push(index);
    return state.close >= 0;
  });
  return { commas, close: state.close };
}

/** The arguments after the reference, `after` being the call's text past it; null when they do not
 *  start with a comma or the call does not close in `after`. */
export function laterArguments(after: string): string[] | null {
  const { commas, close } = argumentCuts(after);
  if (close < 0 || commas[0] === undefined || after.slice(0, commas[0]).trim() !== "") return null;
  const ends = [...commas, close];
  return commas.map((comma, index) => after.slice(comma + 1, ends[index + 1]).trim());
}

/** INDEX picks one place: the position along the reference's span is written, or picks one cell anyway. */
function indexPicksOnePlace([rowNum, colNum]: string[], { byRows, oneLine }: WholeAxis): boolean {
  if (!byRows) return isWrittenStep(rowNum);
  if (colNum !== undefined) return isWrittenStep(colNum);
  return oneLine ? isWrittenStep(rowNum) : true;
}

/** OFFSET moves the reference off its span by a written step, keeping its size along it: past the grid. */
function offsetMovesOff([rows, cols, height, width]: string[], { byRows }: WholeAxis): boolean {
  return byRows ? isWrittenStep(cols) && (width ?? "") === "" : isWrittenStep(rows) && (height ?? "") === "";
}

/** `before` and `after` without the brackets that only group the reference (`ROWS((A:A))`), or null
 *  when the brackets opened before it do not all close right after it. */
export function withoutGrouping(before: string, after: string): [string, string] | null {
  const run = OPENING_RUN.exec(before);
  const grouping = run ? [...run[0]].filter((char) => char === "(").length - CALL_BRACKETS : 0;
  if (!run || grouping <= 0) return [before, after];
  const closing = new RegExp(String.raw`^(?:\s*\)){${grouping}}`);
  if (!closing.test(after)) return null;
  return [before.slice(0, run.index + CALL_BRACKETS), after.replace(closing, "")];
}

/** The text on either side of the TRIMRANGE call whose range the reference is, or null when it is no
 *  TRIMRANGE's range. The call answers a reference along the same lines, keeping the edges it does not trim. */
function aroundTrimRange(before: string, after: string): [string, string] | null {
  const call = matchStartingName(before, TRIMRANGE_CALL_BEFORE);
  if (call === null) return null;
  const { close } = argumentCuts(after);
  return close < 0 ? null : [before.slice(0, call.index), after.slice(close + 1)];
}

/** Whether the reference between `before` and `after`, the formula's text on either side of it, is
 *  answered from the grid's size alone; as TRIMRANGE's range, when the call is. */
export function readsGridSize(writtenBefore: string, writtenAfter: string, axis: WholeAxis): boolean {
  const ungrouped = withoutGrouping(writtenBefore, writtenAfter);
  if (ungrouped === null) return false;
  const [before, after] = ungrouped;
  const aroundCall = aroundTrimRange(before, after);
  if (aroundCall !== null) return readsGridSize(...aroundCall, axis);
  if (matchStartingName(before, SIZE_CALL_BEFORE)) return CLOSES_CALL.test(after);
  const isIndex = matchStartingName(before, INDEX_CALL_BEFORE) !== null;
  if (!isIndex && !matchStartingName(before, OFFSET_CALL_BEFORE)) return false;
  const later = laterArguments(after);
  if (later === null) return false;
  return isIndex ? indexPicksOnePlace(later, axis) : offsetMovesOff(later, axis);
}
