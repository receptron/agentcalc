/**
 * A bracket that only groups an intersection and stands beside a range's `:` (`(A2:A5 A1:B3):A4`): the load pass
 * writes the intersection as its overlap (`(A2:A3):A4`) only after the passes that unbracket a range end and bound a
 * range chain have run, so the overlap never extends the range. Reading the written form again lets it, as Excel
 * reads the group: a reference the `:` extends (`A2:A4`). Permitted only for a cell formula, as written in the sheet,
 * that is one reference expression, or one plain reader (`SUM`, `ROWS` and the like) touching its bracket whose every
 * argument is one: A1-style cells joined by `:` and spaces and grouped by brackets, well formed (no number, call,
 * union, whole row or column, empty bracket, dangling `:` or bracket touching a `)` before it); holding a group beside
 * `:` whose inside is an intersection (operands spaced apart) and no such group inside another (the read unbrackets no
 * range end inside a group beside `:`), short and with few `:` so the work added stays small; and only where no read writes an error and a third read changes nothing, else
 * the first read stands.
 * Pure: whether a name is a function's, and which functions are the plain readers, are injected.
 */

import { isGridCellWord } from "./excelGrid";

const FORMULA_MARK = /^=/;
// Past this length the permit refuses unread: its check for groups inside groups compares every pair.
const LONGEST_PERMITTED_BODY = 1024;
// The second read bounds each range chain recursively; this many `:` at most keeps its extra stack a small constant.
const MOST_RANGE_COLONS = 12;
const RANGE_COLONS = /:/g;
const READER_CALL = /^([A-Za-z][A-Za-z0-9]*)\((.*)\)$/;
const REFERENCE_TOKENS = /[A-Za-z0-9$]+| +|[():]|[^A-Za-z0-9$ ():]/g;
const CELL_WORD = /^[A-Za-z0-9$]+$/;
const SPACES = /^ +$/;
const SPACE = /\s/;
const NAME_CHARACTER = /[\w$]/;
const RANGE_COLON = ":";
const BACKWARD = -1;
const FORWARD = 1;
const ARGUMENT_SEPARATOR = ",";
const INTERSECTION_SPACE = " ";
// Spaces that part no operands: beside a range's `:` (closed by the read) and inside a bracket's padding.
const SPACES_PARTING_NOTHING = /\s*:\s*|(?<=\()\s+|\s+(?=\))/g;
// A read wrote an error (`#NULL!` of a missed overlap, `#REF!`, an off-grid `#NAME?`): the first read stands.
const ERROR_MARK = "#";
const WRITTEN_WORD = /[A-Za-z0-9$]+/g;
const ANCHOR = /\$/g;

/** Whether a name is a function's, and the plain readers a permitted formula may call. */
export interface PermittedFunctions {
  isFunctionName: (name: string) => boolean;
  readers: ReadonlySet<string>;
}

/** The first index from `from`, stepping by `step`, that holds no space (\s). */
function pastSpaces(body: string, from: number, step: number): number {
  let at = from;
  while (at >= 0 && at < body.length && SPACE.test(body.charAt(at))) at += step;
  return at;
}

/** Whether the pair of brackets at `open` and `close` stands beside a range's `:`, before or after it. */
const standsBesideRange = (body: string, open: number, close: number): boolean =>
  (body.charAt(open) === "(" && body.charAt(pastSpaces(body, open - 1, BACKWARD)) === RANGE_COLON) ||
  body.charAt(pastSpaces(body, close + 1, FORWARD)) === RANGE_COLON;

/** Each pair of brackets in `body` that only groups (no name right before its `(`) and stands beside `:`, by its `(`
 *  and `)`, inner pairs first. */
export function groupsBesideRange(body: string): [number, number][] {
  const opened: number[] = [];
  return body.split("").flatMap((char, at): [number, number][] => {
    if (char === "(") opened.push(at);
    if (char !== ")") return [];
    const open = opened.pop() ?? 0;
    const groups = !NAME_CHARACTER.test(body.charAt(open - 1));
    return groups && standsBesideRange(body, open, at) ? [[open, at]] : [];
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

/** How far a reference expression has been read: brackets still open, and whether an operand ends the text so far. */
interface ReadState {
  open: number;
  afterOperand: boolean;
}

/** The state after `token`, with `next` the token after it; null where the expression is malformed there. */
function afterToken(state: ReadState, token: string, next: string, isCell: (word: string) => boolean): ReadState | null {
  if (SPACES.test(token)) return !state.afterOperand || (next !== "(" && !CELL_WORD.test(next)) ? state : { ...state, afterOperand: false };
  if (token === "(") return state.afterOperand ? null : { open: state.open + 1, afterOperand: false };
  if (token === ")") return state.afterOperand && state.open > 0 ? { open: state.open - 1, afterOperand: true } : null;
  if (token === RANGE_COLON) return state.afterOperand ? { ...state, afterOperand: false } : null;
  return !state.afterOperand && CELL_WORD.test(token) && isCell(token) ? { ...state, afterOperand: true } : null;
}

/** Whether `text` is one well-formed reference expression: A1-style cells no function is named as, joined by `:` and
 *  spaces, grouped by brackets, padded by spaces; no number, call, union, empty bracket or dangling `:`. Read token by
 *  token, so its stack use does not grow with the text. */
function isReferenceExpression(text: string, isFunctionName: (name: string) => boolean): boolean {
  const isCell = (word: string): boolean => isGridCellWord(word) && !isFunctionName(word.toUpperCase());
  const tokens = text.match(REFERENCE_TOKENS) ?? [];
  const start: ReadState | null = { open: 0, afterOperand: false };
  const end = tokens.reduce<ReadState | null>((state, token, at) => state && afterToken(state, token, tokens[at + 1] ?? "", isCell), start);
  return end !== null && end.open === 0 && end.afterOperand;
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
  if (body.length > LONGEST_PERMITTED_BODY || (body.match(RANGE_COLONS)?.length ?? 0) > MOST_RANGE_COLONS) return false;
  const pairs = groupsBesideRange(body);
  if (nestsRangeEnds(pairs) || !pairs.some(([open, close]) => isGroupedIntersection(body.slice(open + 1, close)))) return false;
  const expressions = referenceExpressions(body, functions.readers);
  return expressions !== null && expressions.every((expression) => isReferenceExpression(expression, functions.isFunctionName));
}

/** Whether `text` writes a cell a function is named as (`LOG10`), not before a bracket: a range the read bounds can
 *  make one from its corners (`LOF10:LOG9` as `LOF9:LOG10`), and a later pass takes it for no cell. */
export function writesFunctionNamedCell(text: string, isFunctionName: (name: string) => boolean): boolean {
  return [...text.matchAll(WRITTEN_WORD)].some(
    ({ 0: word, index }) => text.charAt(index + word.length) !== "(" && isGridCellWord(word) && isFunctionName(word.replaceAll(ANCHOR, "").toUpperCase()),
  );
}

/** `firstRead` read again by `readAgain`, so each grouped overlap beside `:` extends its range; the first read where a
 *  read writes an error or a cell a function is named as, or a third read would change it again. */
export function withGroupedRangeEndsRead(firstRead: string, readAgain: (body: string) => string, isFunctionName: (name: string) => boolean): string {
  if (firstRead.includes(ERROR_MARK)) return firstRead;
  const secondRead = readAgain(firstRead);
  const stands = !secondRead.includes(ERROR_MARK) && !writesFunctionNamedCell(secondRead, isFunctionName);
  return stands && readAgain(secondRead) === secondRead ? secondRead : firstRead;
}
