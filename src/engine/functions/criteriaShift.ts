/**
 * A computed criteria formula, moved to one record of a database: Excel writes it against the first
 * record and calculates it again for each record, its relative row references moved down.
 */

import { followsNameCharacter, NAME_CHARACTERS, WORD_CHARACTERS } from "../nameCharacters";
import { isCellLikeSpanEnd, UNQUOTED_SHEET_NAME } from "../sheetReference";
import { endOfExcelLiteral } from "../stringLiterals";
import { closingBracket } from "../structuredReferenceSyntax";

// A cell reference outside a string: not part of a longer name (`LOG10(`), a number (`1E5`) or a
// `$`-anchored token, and not a function call.
const CELL_REFERENCE = new RegExp(String.raw`(?<![${NAME_CHARACTERS}$])(\$?[A-Za-z]{1,3})(\$?)(\d+)(?![${WORD_CHARACTERS}(])`, "gu");
const BARE_SHEET_NAME = new RegExp(UNQUOTED_SHEET_NAME, "uy");

const QUOTE = '"';
const APOSTROPHE = "'";
const SHEET_END = "!";
const SPAN = ":";

/** Where the formula is being read, where each `'` would close a sheet name it opens, and whether a `[`
 *  can still close: past one that never closes, each later `[` is code, so a long run costs one search. */
interface Scan {
  at: number;
  closingApostrophes: readonly number[];
  bracketsClose: boolean;
}

/** For each offset, the `'` that would close a name being read there: the first `'` at or after it that
 *  is not doubled (`''` stands for one), or -1. One pass from the end, so a run of quotes costs no rescan. */
function closingApostrophes(formula: string): number[] {
  const closing = new Array<number>(formula.length + 2).fill(-1);
  Array.from(formula, (_char, index) => formula.length - 1 - index).forEach((index) => {
    const doubled = formula[index] === APOSTROPHE && formula[index + 1] === APOSTROPHE;
    closing[index] = formula[index] !== APOSTROPHE ? (closing[index + 1] ?? -1) : doubled ? (closing[index + 2] ?? -1) : index;
  });
  return closing;
}

/** A sheet name written at `start`, quoted or bare: where it ends and whether it is bare, or null. */
function sheetNameAt(formula: string, start: number, scan: Scan): { end: number; bare: boolean } | null {
  if (formula[start] === APOSTROPHE) {
    const close = scan.closingApostrophes[start + 1] ?? -1;
    return close === -1 ? null : { end: close + 1, bare: false };
  }
  if (followsNameCharacter(formula, start)) return null;
  BARE_SHEET_NAME.lastIndex = start;
  const name = BARE_SHEET_NAME.exec(formula)?.[0];
  return name === undefined ? null : { end: start + name.length, bare: true };
}

/** Whether the name from `start` may end a 3-D span: quoted, or bare and not spelled as a cell. */
const isSpanEnd = (formula: string, start: number, name: { end: number; bare: boolean }): boolean =>
  !name.bare || !isCellLikeSpanEnd(formula.slice(start, name.end));

/** The end of the sheet qualifier at the scan's place, without its `!`, or -1: a name before `!`
 *  (`Q1!`, `'Data A1'!`), or a 3-D span the engine reads (`Jan:Mar!`, `'Jan':End!`; not `Q1:Q3!`). */
function qualifierEnd(formula: string, scan: Scan): number {
  const first = sheetNameAt(formula, scan.at, scan);
  if (first === null) return -1;
  if (formula[first.end] === SHEET_END) return first.end;
  const last = formula[first.end] === SPAN ? sheetNameAt(formula, first.end + 1, scan) : null;
  if (last === null || formula[last.end] !== SHEET_END) return -1;
  return isSpanEnd(formula, scan.at, first) && isSpanEnd(formula, first.end + 1, last) ? last.end : -1;
}

/** Where the code piece at the scan's place ends: a table's brackets whole, `'` escaping inside them
 *  (`T[Q'#1]`), or one character. */
function codeEnd(formula: string, scan: Scan): number {
  const isBracket = formula[scan.at] === "[";
  const close = isBracket && scan.bracketsClose ? closingBracket(formula, scan.at) : -1;
  if (isBracket && close === -1) scan.bracketsClose = false;
  return close === -1 ? scan.at + 1 : close + 1;
}

/** The piece at the scan's place: quoted text and a sheet qualifier are kept as written, the rest is code. */
function pieceAt(formula: string, scan: Scan): { kept: boolean; end: number } {
  if (formula[scan.at] === QUOTE) return { kept: true, end: endOfExcelLiteral(formula, scan.at) };
  const qualifier = qualifierEnd(formula, scan);
  return qualifier === -1 ? { kept: false, end: codeEnd(formula, scan) } : { kept: true, end: qualifier };
}

/** Whether each offset of `formula` is kept as written. One pass, each piece read once. */
function keptOffsets(formula: string): boolean[] {
  const kept = new Array<boolean>(formula.length).fill(false);
  const scan: Scan = { at: 0, closingApostrophes: closingApostrophes(formula), bracketsClose: true };
  while (scan.at < formula.length) {
    const piece = pieceAt(formula, scan);
    kept.fill(piece.kept, scan.at, piece.end);
    scan.at = piece.end;
  }
  return kept;
}

/** Whether the reference at `offset` already names its sheet, or ends a range (`A1:B2`), whose sheet
 *  is the first end's. */
const isQualified = (formula: string, offset: number): boolean => {
  const before = formula[offset - 1];
  return before === SHEET_END || before === SPAN;
};

/** `formula` with its relative row references moved down `rows` rows. A reference without a sheet
 *  is given `sheetPrefix` (`Data!`), the sheet the formula was written on. String literals, where a
 *  `""` is a quote, and sheet names are left as they are. */
export function shiftRelativeRows(formula: string, rows: number, sheetPrefix: string): string {
  const kept = keptOffsets(formula);
  return formula.replace(CELL_REFERENCE, (match: string, column: string, rowAnchor: string, row: string, offset: number) => {
    if (kept[offset] === true) return match;
    const movedRow = rowAnchor === "$" ? row : String(Number(row) + rows);
    const prefix = isQualified(formula, offset) ? "" : sheetPrefix;
    return `${prefix}${column}${rowAnchor}${movedRow}`;
  });
}
