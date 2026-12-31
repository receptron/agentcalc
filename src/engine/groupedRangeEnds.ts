/**
 * A bracket that only groups an intersection and stands beside a range's `:` (`(A2:A5 A1:B3):A4`): the load pass
 * writes the intersection as its overlap (`(A2:A3):A4`) only after the passes that unbracket a range end and bound a
 * range chain have run, so the overlap never extends the range. Reading the written form again lets it, as Excel
 * reads the group: a reference the `:` extends (`A2:A4`). Permitted only for a cell formula, as written in the sheet,
 * made of A1-style cells, written numbers, `$`, brackets, commas, `:` and spaces, calling only the plain readers
 * (`SUM`, `ROWS` and the like) each name touching its bracket, with no whole row or column, no call beside `:`, no
 * union (a `,` only between a call's arguments) and no bracket opening right after a `)`; holding such a group whose
 * inside is an intersection of references (operands spaced apart, no call) and no such group inside another (the read
 * unbrackets no range end inside a call or a group beside `:`); and only where no read writes an error and a third
 * read changes nothing, else the first read stands.
 * Pure: whether a name is a function's, and which functions are the plain readers, are injected.
 */

import { isGridCellWord, writesWholeLine } from "./excelGrid";

const PERMITTED_CHARACTERS = /^[A-Za-z0-9$(),: ]*$/;
const FORMULA_MARK = /^=/;
const WORD = /[A-Za-z0-9$]+/g;
const NUMBER = /^\d+$/;
const OPENS_AFTER_RANGE = /:\s*\($/;
const RANGE_AFTER = /^\s*:/;
const NAME_BEFORE = /[\w$]$/;
const NAMED_AFTER_RANGE = /:\s*[\w$]+$/;
// A bracket opening right after a `)`, spaced or not: an invocation (`SUM(A1)(A2)`) or a group beside a call.
const AFTER_CLOSE = /\)\s*$/;
const OPENS_CALL = /^\(/;
const INTERSECTION_SPACE = " ";
const CALL = /[\w$]\(/;
// Spaces that part no operands: beside a range's `:` (closed by the read) and inside a bracket's padding.
const SPACES_PARTING_NOTHING = /\s*:\s*|(?<=\()\s+|\s+(?=\))/g;
// A read wrote an error (`#NULL!` of a missed overlap, `#REF!`, an off-grid `#NAME?`): the first read stands.
const ERROR_MARK = "#";

/** Whether a name is a function's, and the plain readers a permitted formula may call. */
export interface PermittedFunctions {
  isFunctionName: (name: string) => boolean;
  readers: ReadonlySet<string>;
}

/** A pair of brackets standing beside `:`, by its `(` and `)`; `call` where a name stands right before its `(`. */
interface PairBesideRange {
  open: number;
  close: number;
  call: boolean;
}

/** Each pair of brackets in `body` standing beside `:` (a call's name after `:`, or its `)` before one), inner first. */
function pairsBesideRange(body: string): PairBesideRange[] {
  const opened: number[] = [];
  return [...body].flatMap((char, at): PairBesideRange[] => {
    if (char === "(") opened.push(at);
    if (char !== ")") return [];
    const open = opened.pop() ?? 0;
    const before = body.slice(0, open);
    const call = NAME_BEFORE.test(before);
    const afterRange = call ? NAMED_AFTER_RANGE.test(before) : OPENS_AFTER_RANGE.test(body.slice(0, open + 1));
    return afterRange || RANGE_AFTER.test(body.slice(at + 1)) ? [{ open, close: at, call }] : [];
  });
}

/** Each pair of brackets in `body` that only groups (no name right before its `(`) and stands beside `:`, by its `(`
 *  and `)`, inner pairs first. */
export const groupsBesideRange = (body: string): [number, number][] =>
  pairsBesideRange(body).flatMap(({ open, close, call }): [number, number][] => (call ? [] : [[open, close]]));

/** Whether the word written at `at` of `body` is permitted: a plain reader's name touching its bracket, or else a
 *  written number or an A1-style cell no function is named as. */
function isPermittedWord(body: string, word: string, at: number, functions: PermittedFunctions): boolean {
  const name = word.toUpperCase();
  if (OPENS_CALL.test(body.slice(at + word.length))) return functions.readers.has(name);
  return NUMBER.test(word) || (isGridCellWord(word) && !functions.isFunctionName(name));
}

/** Whether every `,` parts a call's arguments (no union anywhere) and no bracket opens right after a `)`. */
function partsOnlyArguments(body: string): boolean {
  const calls: boolean[] = [];
  return [...body].every((char, at) => {
    const before = body.slice(0, at);
    if (char === "(") calls.push(NAME_BEFORE.test(before));
    if (char === ")") calls.pop();
    return (char !== "(" || !AFTER_CLOSE.test(before)) && (char !== "," || calls.at(-1) === true);
  });
}

/** Whether the inside of a group is an intersection of references alone: operands spaced apart, no call. */
function isGroupedIntersection(inside: string): boolean {
  const parted = inside.replaceAll(SPACES_PARTING_NOTHING, (spaces) => spaces.trim()).trim();
  return parted.includes(INTERSECTION_SPACE) && !CALL.test(inside);
}

/** Whether a grouping pair beside `:` stands inside another: a range end inside a group that ends a range. */
const nestsRangeEnds = (pairs: readonly [number, number][]): boolean =>
  pairs.some(([open, close]) => pairs.some(([outerOpen, outerClose]) => outerOpen < open && close < outerClose));

/** Whether the cell formula `written`, as written in the sheet, permits reading its grouped range ends again, as the
 *  header says. */
export function mayReadGroupedRangeEndsAgain(written: string, functions: PermittedFunctions): boolean {
  const body = written.replace(FORMULA_MARK, "");
  if (!PERMITTED_CHARACTERS.test(body) || writesWholeLine(body) || !partsOnlyArguments(body)) return false;
  const besideRange = pairsBesideRange(body);
  const pairs = groupsBesideRange(body);
  if (besideRange.some(({ call }) => call) || nestsRangeEnds(pairs)) return false;
  if (!pairs.some(([open, close]) => isGroupedIntersection(body.slice(open + 1, close)))) return false;
  return [...body.matchAll(WORD)].every((match) => isPermittedWord(body, match[0], match.index, functions));
}

/** `firstRead` read again by `readAgain`, so each grouped overlap beside `:` extends its range; the first read where a
 *  read writes an error or a third read would change it again. */
export function withGroupedRangeEndsRead(firstRead: string, readAgain: (body: string) => string): string {
  if (firstRead.includes(ERROR_MARK)) return firstRead;
  const secondRead = readAgain(firstRead);
  return secondRead.includes(ERROR_MARK) || readAgain(secondRead) !== secondRead ? firstRead : secondRead;
}
