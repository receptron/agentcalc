/**
 * A bracket that only groups an intersection and stands beside a range's `:` (`(A2:A5 A1:B3):A4`): the load pass
 * writes the intersection as its overlap (`(A2:A3):A4`) only after the passes that unbracket a range end and bound a
 * range chain have run, so the overlap never extends the range. Reading the written form again lets it, as Excel
 * reads the group: a reference the `:` extends (`A2:A4`). Permitted only for a cell formula, as written in the sheet,
 * that is one reference expression, or one plain reader (`SUM`, `ROWS` and the like) touching its bracket whose every
 * argument is one: A1-style cells joined by `:` and spaces and grouped by brackets, well formed (no number, call,
 * union, whole row or column, empty bracket, dangling `:` or bracket touching a `)` before it); holding a group beside
 * `:` whose inside is an intersection (operands spaced apart) and no such group inside another (the read unbrackets no
 * range end inside a group beside `:`), no longer than the grammar's stack allows; and only where no read writes an error and a third read changes nothing, else
 * the first read stands.
 * Pure: whether a name is a function's, and which functions are the plain readers, are injected.
 */

import { isGridCellWord } from "./excelGrid";

const FORMULA_MARK = /^=/;
// The grammar recurses once per operand and bracket; past this length the permit refuses rather than risk the stack.
const LONGEST_PERMITTED_BODY = 1024;
const READER_CALL = /^([A-Za-z][A-Za-z0-9]*)\((.*)\)$/;
const CELL_WORD = /^[A-Za-z0-9$]+/;
const PADDING = /^ */;
const RANGE_COLON = /^ *: */;
// Spaces parting two operands: not before a `:` (a range's) or a `)` (a bracket's padding).
const INTERSECTING_SPACES = /^ +(?=[^ :)])/;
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

type IsCell = (word: string) => boolean;

const afterPadding = (text: string, at: number): number => at + (PADDING.exec(text.slice(at))?.[0].length ?? 0);

/** Where the cell or bracketed reference expression starting at `at` of `text` ends; null where none starts there. */
function operandEnd(text: string, at: number, isCell: IsCell): number | null {
  if (text[at] === "(") {
    const inner = intersectionEnd(text, afterPadding(text, at + 1), isCell);
    const close = inner === null ? null : afterPadding(text, inner);
    return close !== null && text[close] === ")" ? close + 1 : null;
  }
  const word = CELL_WORD.exec(text.slice(at))?.[0];
  return word !== undefined && isCell(word) ? at + word.length : null;
}

/** Where the operands joined by `:` starting at `at` end; null where an operand is missing or malformed. */
function rangeEnd(text: string, at: number, isCell: IsCell): number | null {
  const end = operandEnd(text, at, isCell);
  const colon = end === null ? null : RANGE_COLON.exec(text.slice(end));
  return end === null || colon === null ? end : rangeEnd(text, end + colon[0].length, isCell);
}

/** Where the ranges parted by spaces starting at `at` end; null where a range is missing or malformed. */
function intersectionEnd(text: string, at: number, isCell: IsCell): number | null {
  const end = rangeEnd(text, at, isCell);
  const spaces = end === null ? null : INTERSECTING_SPACES.exec(text.slice(end));
  return end === null || spaces === null ? end : intersectionEnd(text, end + spaces[0].length, isCell);
}

/** Whether `text` is one well-formed reference expression: A1-style cells no function is named as, joined by `:` and
 *  spaces, grouped by brackets, padded by spaces; no number, call, union, empty bracket or dangling `:`. */
function isReferenceExpression(text: string, isFunctionName: (name: string) => boolean): boolean {
  const isCell: IsCell = (word) => isGridCellWord(word) && !isFunctionName(word.toUpperCase());
  const end = intersectionEnd(text, afterPadding(text, 0), isCell);
  return end !== null && afterPadding(text, end) === text.length;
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
  if (body.length > LONGEST_PERMITTED_BODY) return false;
  const pairs = groupsBesideRange(body);
  if (nestsRangeEnds(pairs) || !pairs.some(([open, close]) => isGroupedIntersection(body.slice(open + 1, close)))) return false;
  const expressions = referenceExpressions(body, functions.readers);
  return expressions !== null && expressions.every((expression) => isReferenceExpression(expression, functions.isFunctionName));
}

/** `firstRead` read again by `readAgain`, so each grouped overlap beside `:` extends its range; the first read where a
 *  read writes an error or a third read would change it again. */
export function withGroupedRangeEndsRead(firstRead: string, readAgain: (body: string) => string): string {
  if (firstRead.includes(ERROR_MARK)) return firstRead;
  const secondRead = readAgain(firstRead);
  return secondRead.includes(ERROR_MARK) || readAgain(secondRead) !== secondRead ? firstRead : secondRead;
}
