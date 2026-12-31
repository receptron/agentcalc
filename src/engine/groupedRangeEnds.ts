/**
 * A bracket that only groups an intersection and stands beside a range's `:` (`(A2:A5 A1:B3):A4`): the load pass
 * writes the intersection as its overlap (`(A2:A3):A4`) only after the passes that unbracket a range end and bound a
 * range chain have run, so the overlap never extends the range. Reading the written form again lets it, as Excel
 * reads the group: a reference the `:` extends (`A2:A4`). Permitted only for a cell formula, as written in the sheet,
 * that is one reference expression, or one plain reader (`SUM`, `ROWS` and the like) touching its bracket whose every
 * argument is one: A1-style cells, `$`, `:`, spaces and grouping brackets alone (no number, call, union or bracket
 * touching a `)` before it, and so no whole row or column); holding a group beside `:` whose inside is an intersection
 * (operands spaced apart) and no such group inside another (the read unbrackets no range end inside a group beside
 * `:`); and only where no read writes an error and a third read changes nothing, else the first read stands.
 * Pure: whether a name is a function's, and which functions are the plain readers, are injected.
 */

import { isGridCellWord } from "./excelGrid";

const FORMULA_MARK = /^=/;
const READER_CALL = /^([A-Za-z][A-Za-z0-9]*)\((.*)\)$/;
const REFERENCE_CHARACTERS = /^[A-Za-z0-9$:() ]*$/;
const WORD = /[A-Za-z0-9$]+/g;
// A word or a `)` touching a `(`: a call, or an invocation (`(A1)(A2)`); spaced apart they intersect a group.
const CALLED = /[\w$)]\(/;
const OPENS_AFTER_RANGE = /:\s*\($/;
const RANGE_AFTER = /^\s*:/;
const NAME_BEFORE = /[\w$]$/;
const ARGUMENT_SEPARATOR = ",";
const INTERSECTION_SPACE = " ";
// Spaces that part no operands: beside a range's `:` (closed by the read) and inside a bracket's padding.
const SPACES_PARTING_NOTHING = /\s*:\s*|(?<=\()\s+|\s+(?=\))/g;
// A read wrote an error (`#NULL!` of a missed overlap, `#REF!`, an off-grid `#NAME?`): the first read stands.
const ERROR_MARK = "#";

/** Whether a name is a function's, and the plain readers a permitted formula may call. */
export interface PermittedFunctions {
  isFunctionName: (name: string) => boolean;
  readers: ReadonlySet<string>;
}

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

/** The arguments `inside` a call's brackets, split at commas outside brackets; null where its brackets do not balance. */
function topLevelArguments(inside: string): string[] | null {
  const parts: string[][] = [[]];
  const depth = { now: 0, lowest: 0 };
  [...inside].forEach((char) => {
    depth.now += char === "(" ? 1 : char === ")" ? -1 : 0;
    depth.lowest = Math.min(depth.lowest, depth.now);
    if (char === ARGUMENT_SEPARATOR && depth.now === 0) parts.push([]);
    else parts.at(-1)?.push(char);
  });
  return depth.now === 0 && depth.lowest === 0 ? parts.map((part) => part.join("")) : null;
}

/** The reference expressions a permitted formula is made of: the whole body, or each argument of one plain reader
 *  around it; null for any other shape. */
function referenceExpressions(body: string, readers: ReadonlySet<string>): string[] | null {
  const call = READER_CALL.exec(body);
  if (call === null) return [body];
  const [, name = "", inside = ""] = call;
  return readers.has(name.toUpperCase()) ? topLevelArguments(inside) : null;
}

/** Whether `text` is a reference expression alone: A1-style cells no function is named as, `$`, `:`, spaces and
 *  grouping brackets, with no call or invocation. */
function isReferenceExpression(text: string, isFunctionName: (name: string) => boolean): boolean {
  if (text.trim() === "" || !REFERENCE_CHARACTERS.test(text) || CALLED.test(text)) return false;
  return [...text.matchAll(WORD)].every(([word]) => isGridCellWord(word) && !isFunctionName(word.toUpperCase()));
}

/** Whether the inside of a group is an intersection: operands parted by a space. */
function isGroupedIntersection(inside: string): boolean {
  return inside
    .replaceAll(SPACES_PARTING_NOTHING, (spaces) => spaces.trim())
    .trim()
    .includes(INTERSECTION_SPACE);
}

/** Whether a grouping pair beside `:` stands inside another: a range end inside a group that ends a range. */
const nestsRangeEnds = (pairs: readonly [number, number][]): boolean =>
  pairs.some(([open, close]) => pairs.some(([outerOpen, outerClose]) => outerOpen < open && close < outerClose));

/** Whether the cell formula `written`, as written in the sheet, permits reading its grouped range ends again, as the
 *  header says. */
export function mayReadGroupedRangeEndsAgain(written: string, functions: PermittedFunctions): boolean {
  const body = written.replace(FORMULA_MARK, "");
  const expressions = referenceExpressions(body, functions.readers);
  if (expressions === null || !expressions.every((expression) => isReferenceExpression(expression, functions.isFunctionName))) return false;
  const pairs = groupsBesideRange(body);
  return !nestsRangeEnds(pairs) && pairs.some(([open, close]) => isGroupedIntersection(body.slice(open + 1, close)));
}

/** `firstRead` read again by `readAgain`, so each grouped overlap beside `:` extends its range; the first read where a
 *  read writes an error or a third read would change it again. */
export function withGroupedRangeEndsRead(firstRead: string, readAgain: (body: string) => string): string {
  if (firstRead.includes(ERROR_MARK)) return firstRead;
  const secondRead = readAgain(firstRead);
  return secondRead.includes(ERROR_MARK) || readAgain(secondRead) !== secondRead ? firstRead : secondRead;
}
