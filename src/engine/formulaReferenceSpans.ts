/**
 * The cell, column and row references a formula's tokens write, with the sheet prefix each names and
 * the tokens it takes: `B2`, `$A$1:C3`, `Data!A:A`, `'My data'!1:3`, `Jan:Mar!B2`. Text in quotes is
 * never read as a reference. Pure.
 */

import { isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { isOnExcelGrid } from "./excelGrid";
import { columnToIndex } from "./parser";
import { unquotedSheetName } from "./sheetNames";

/** One axis of a reference: its 1-based row or column, and whether it is written with `$`. */
export interface AxisPart {
  index: number;
  absolute: boolean;
}

/** A cell has both parts; a whole column or a whole row, read only as an end of a range, has one. */
export interface ReferenceAtom {
  column?: AxisPart;
  row?: AxisPart;
}

/** One end of a reference: the sheet prefix as written (with its `!`, or ""), the sheets it names, and the cell, column or row. */
export interface ReferenceEnd {
  prefix: string;
  sheets: string[];
  atom: ReferenceAtom;
}

/** A reference and the tokens it spans: `end` is null for a single cell; `separator` is the `:` as written, spaces kept. */
export interface FormulaReference {
  start: ReferenceEnd;
  end: ReferenceEnd | null;
  separator: string;
  length: number;
}

const CELL = /^(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d*)$/;
const COLUMN = /^(\$?)([A-Za-z]{1,3})$/;
const ROW = /^(\$?)([1-9]\d*)$/;

const columnPart = (dollar: string, letters: string): AxisPart => ({ index: columnToIndex(letters.toUpperCase()) + 1, absolute: dollar === "$" });
const rowPart = (dollar: string, digits: string): AxisPart => ({ index: Number(digits), absolute: dollar === "$" });

/** The cell, column or row a word or number writes, or null. */
function atomOf(token: FormulaToken | undefined): ReferenceAtom | null {
  if ((token?.kind !== "word" && token?.kind !== "number") || !isOnExcelGrid(token.text)) return null;
  const [, rowDollar = "", digits] = ROW.exec(token.text) ?? [];
  if (digits !== undefined) return { row: rowPart(rowDollar, digits) };
  const [, columnDollar = "", letters, cellRowDollar = "", cellDigits] = CELL.exec(token.text) ?? [];
  if (letters !== undefined && cellDigits !== undefined) return { column: columnPart(columnDollar, letters), row: rowPart(cellRowDollar, cellDigits) };
  const [, onlyDollar = "", onlyLetters] = COLUMN.exec(token.text) ?? [];
  return onlyLetters === undefined ? null : { column: columnPart(onlyDollar, onlyLetters) };
}

export const isCellLike = (token: FormulaToken): boolean => token.kind === "word" && CELL.test(token.text);

/** Sheet names a prefix token writes: a quoted span (`'Jan:Mar'`) writes two; a cell-like word writes none (Excel quotes such a sheet). */
function namesIn(token: FormulaToken | undefined): string[] {
  if (token?.kind === "sheet") return unquotedSheetName(token.text).split(":");
  return token?.kind === "word" && !isCellLike(token) ? [token.text] : [];
}

/** The index of the first token from `index` on that is not whitespace. */
function skipSpaces(tokens: readonly FormulaToken[], index: number): number {
  let at = index;
  for (let token = tokens[at]; token !== undefined && isWhitespace(token); token = tokens[at]) at += 1;
  return at;
}

/** The text of tokens `from` up to `to`, as written. */
export const textOf = (tokens: readonly FormulaToken[], from: number, to: number): string =>
  tokens
    .slice(from, to)
    .map((token) => token.text)
    .join("");

/** The sheet prefix at `index` (`Data!`, `'Q1 Data'!`, `Jan:Mar!`, `Jan : Mar!`): the sheets it names and the index past its `!`. */
export function prefixAt(tokens: readonly FormulaToken[], index: number): { sheets: string[]; next: number } | null {
  const first = namesIn(tokens[index]);
  if (first.length === 0) return null;
  if (isOther(tokens[index + 1], "!")) return { sheets: first, next: index + 2 };
  const colon = skipSpaces(tokens, index + 1);
  const lastIndex = skipSpaces(tokens, colon + 1);
  const last = namesIn(tokens[lastIndex]);
  if (!isOther(tokens[colon], ":") || last.length === 0 || !isOther(tokens[lastIndex + 1], "!")) return null;
  return { sheets: [...first, ...last], next: lastIndex + 2 };
}

/** One end of a reference at `index` and the index past it; a word followed by `(` is a call, not a cell. */
function endAt(tokens: readonly FormulaToken[], index: number): { end: ReferenceEnd; next: number } | null {
  const prefix = prefixAt(tokens, index);
  const atIndex = prefix?.next ?? index;
  const atom = atomOf(tokens[atIndex]);
  if (atom === null || isOther(tokens[atIndex + 1], "(")) return null;
  return { end: { prefix: textOf(tokens, index, atIndex), sheets: prefix?.sheets ?? [], atom }, next: atIndex + 1 };
}

const isCell = (atom: ReferenceAtom): boolean => atom.column !== undefined && atom.row !== undefined;
const sameShape = (left: ReferenceAtom, right: ReferenceAtom): boolean =>
  (left.column === undefined) === (right.column === undefined) && (left.row === undefined) === (right.row === undefined);

/** The reference starting at token `index`: a range when `:` (spaces allowed) joins two ends of one shape, else a single cell; null for none. */
export function referenceAt(tokens: readonly FormulaToken[], index: number): FormulaReference | null {
  const first = endAt(tokens, index);
  if (first === null) return null;
  const colon = skipSpaces(tokens, first.next);
  const second = isOther(tokens[colon], ":") ? endAt(tokens, skipSpaces(tokens, colon + 1)) : null;
  if (second !== null && sameShape(first.end.atom, second.end.atom)) {
    const separator = textOf(tokens, first.next, skipSpaces(tokens, colon + 1));
    return { start: first.end, end: second.end, separator, length: second.next - index };
  }
  return isCell(first.end.atom) ? { start: first.end, end: null, separator: "", length: first.next - index } : null;
}

const BRACKET_DEPTH: Readonly<Record<string, number>> = { "[": 1, "]": -1 };

/** The index just past the `]` closing the `[` at `index`, nested brackets counted; the end when none closes. */
export function closingBracket(tokens: readonly FormulaToken[], index: number): number {
  let depth = 0;
  for (let at = index; at < tokens.length; at += 1) {
    const token = tokens[at];
    depth += token?.kind === "other" ? (BRACKET_DEPTH[token.text] ?? 0) : 0;
    if (depth === 0) return at + 1;
  }
  return tokens.length;
}

/** The index past a bracketed run and the reference it qualifies (`[1]Data!A1` is a cell of another workbook). */
export function pastBrackets(tokens: readonly FormulaToken[], index: number): number {
  const close = closingBracket(tokens, index);
  return close + (referenceAt(tokens, close)?.length ?? 0);
}
