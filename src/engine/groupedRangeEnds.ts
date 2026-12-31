/**
 * A bracket that only groups an intersection and stands beside a range's `:` (`(A2:A5 A1:B3):A4`): the load pass
 * writes the intersection as its overlap (`(A2:A3):A4`) only after the passes that unbracket a range end and bound a
 * range chain have run, so the overlap never extends the range. Reading the written form again lets it, as Excel
 * reads the group: a reference the `:` extends (`A2:A4`). Permitted only for a cell formula, as written in the sheet,
 * made of A1-style cells, written numbers, `$`, brackets, commas, `:` and spaces, each other word a function's name
 * touching its bracket, with no whole row or column, holding such a group whose inside is an intersection of
 * references (operands spaced apart, no comma, no call) and no such group inside another (the read does not unbracket
 * a range end standing inside a group beside `:`); and only where no read writes an error and a third read changes
 * nothing, else the first read stands.
 * Pure: whether a name is a function's is injected.
 */

import { isGridCellWord, writesWholeLine } from "./excelGrid";

const PERMITTED_CHARACTERS = /^[A-Za-z0-9$(),: ]*$/;
const FORMULA_MARK = /^=/;
const WORD = /[A-Za-z0-9$]+/g;
const NUMBER = /^\d+$/;
const OPENS_AFTER_RANGE = /:\s*\($/;
const RANGE_AFTER = /^\s*:/;
const NAME_BEFORE = /[\w$]$/;
const OPENS_CALL = /^\(/;
const INTERSECTION_SPACE = " ";
const UNION_OR_CALL = /,|[\w$]\(/;
// Spaces that part no operands: beside a range's `:` (closed by the read) and inside a bracket's padding.
const SPACES_PARTING_NOTHING = /\s*:\s*|(?<=\()\s+|\s+(?=\))/g;
// A read wrote an error (`#NULL!` of a missed overlap, `#REF!`, an off-grid `#NAME?`): the first read stands.
const ERROR_MARK = "#";

type IsFunctionName = (name: string) => boolean;

/** Each pair of brackets in `body` that only groups (no name right before its `(`) and stands beside `:`, by its `(`
 *  and `)`, inner pairs first. */
export function groupsBesideRange(body: string): [number, number][] {
  const opened: number[] = [];
  return [...body].flatMap((char, at): [number, number][] => {
    if (char === "(") opened.push(at);
    if (char !== ")") return [];
    const open = opened.pop() ?? 0;
    const groups = !NAME_BEFORE.test(body.slice(0, open));
    return groups && (OPENS_AFTER_RANGE.test(body.slice(0, open + 1)) || RANGE_AFTER.test(body.slice(at + 1))) ? [[open, at]] : [];
  });
}

/** Whether the word written at `at` of `body` is permitted: a function's name touching its bracket, or else a written
 *  number or an A1-style cell no function is named as. */
function isPermittedWord(body: string, word: string, at: number, isFunctionName: IsFunctionName): boolean {
  const name = word.toUpperCase();
  if (OPENS_CALL.test(body.slice(at + word.length))) return isFunctionName(name);
  return NUMBER.test(word) || (isGridCellWord(word) && !isFunctionName(name));
}

/** Whether the inside of a group is an intersection of references alone: operands spaced apart, no union and no call. */
function isGroupedIntersection(inside: string): boolean {
  const parted = inside.replaceAll(SPACES_PARTING_NOTHING, (spaces) => spaces.trim()).trim();
  return parted.includes(INTERSECTION_SPACE) && !UNION_OR_CALL.test(inside);
}

/** Whether a grouping pair beside `:` stands inside another: a range end inside a group that ends a range. */
const nestsRangeEnds = (pairs: readonly [number, number][]): boolean =>
  pairs.some(([open, close]) => pairs.some(([outerOpen, outerClose]) => outerOpen < open && close < outerClose));

/** Whether the cell formula `written`, as written in the sheet, permits reading its grouped range ends again, as the
 *  header says. */
export function mayReadGroupedRangeEndsAgain(written: string, isFunctionName: IsFunctionName): boolean {
  const body = written.replace(FORMULA_MARK, "");
  if (!PERMITTED_CHARACTERS.test(body) || writesWholeLine(body)) return false;
  const pairs = groupsBesideRange(body);
  if (nestsRangeEnds(pairs) || !pairs.some(([open, close]) => isGroupedIntersection(body.slice(open + 1, close)))) return false;
  return [...body.matchAll(WORD)].every((match) => isPermittedWord(body, match[0], match.index, isFunctionName));
}

/** `firstRead` read again by `readAgain`, so each grouped overlap beside `:` extends its range; the first read where a
 *  read writes an error or a third read would change it again. */
export function withGroupedRangeEndsRead(firstRead: string, readAgain: (body: string) => string): string {
  if (firstRead.includes(ERROR_MARK)) return firstRead;
  const secondRead = readAgain(firstRead);
  return secondRead.includes(ERROR_MARK) || readAgain(secondRead) !== secondRead ? firstRead : secondRead;
}
