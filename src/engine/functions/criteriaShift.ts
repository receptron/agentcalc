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
const SPACES = /\s*/y;
const HIGH_SURROGATE = /[\uD800-\uDBFF]/;

const QUOTE = '"';
const APOSTROPHE = "'";
const SHEET_END = "!";
const SPAN = ":";
// `!=` is the engine's not-equal, so a name before it is a value, not a sheet.
const NOT_EQUAL_TAIL = "=";

/** A sheet name as written: where it starts and ends, and whether it is bare. */
interface WrittenName {
  start: number;
  end: number;
  bare: boolean;
}

/** Where the formula is being read, with what is read once and looked up after: where each `'` would
 *  close a name, each bare name by its start, each span's second end by where its first ends, and the
 *  table brackets being read (`'` an escape there) or whether a `[` can still close. */
interface Scan {
  at: number;
  closingApostrophes: readonly number[];
  bareNames: Map<number, WrittenName | null>;
  spanEnds: Map<number, WrittenName | null>;
  bracketEnd: number;
  bracketsClose: boolean;
}

/** For each UTF-16 offset, the `'` that would close a name being read there: the first `'` at or after
 *  it that is not doubled (`''` stands for one), or -1. One pass from the end. */
function closingApostrophes(formula: string): number[] {
  const closing = new Array<number>(formula.length + 2).fill(-1);
  Array.from({ length: formula.length }, (_unused, index) => formula.length - 1 - index).forEach((index) => {
    const doubled = formula[index] === APOSTROPHE && formula[index + 1] === APOSTROPHE;
    closing[index] = formula[index] !== APOSTROPHE ? (closing[index + 1] ?? -1) : doubled ? (closing[index + 2] ?? -1) : index;
  });
  return closing;
}

/** The bare name starting at `start`, read once per start, or null inside a longer name. */
function bareNameAt(formula: string, start: number, scan: Scan): WrittenName | null {
  const known = scan.bareNames.get(start);
  if (known !== undefined) return known;
  BARE_SHEET_NAME.lastIndex = start;
  const name = followsNameCharacter(formula, start) ? undefined : BARE_SHEET_NAME.exec(formula)?.[0];
  const read = name === undefined ? null : { start, end: start + name.length, bare: true };
  scan.bareNames.set(start, read);
  return read;
}

/** A sheet name written at `start`, quoted or bare, or null. */
function sheetNameAt(formula: string, start: number, scan: Scan): WrittenName | null {
  if (formula[start] !== APOSTROPHE) return bareNameAt(formula, start, scan);
  const close = scan.closingApostrophes[start + 1] ?? -1;
  return close === -1 ? null : { start, end: close + 1, bare: false };
}

/** Whether a sheet's `!` is at `at`: a `!` that does not start `!=`. */
const isSheetEnd = (formula: string, at: number): boolean => formula[at] === SHEET_END && formula[at + 1] !== NOT_EQUAL_TAIL;

/** Whether `name` may end a 3-D span: quoted, or bare and not spelled as a cell. */
const isSpanEnd = (formula: string, name: WrittenName): boolean => !name.bare || !isCellLikeSpanEnd(formula.slice(name.start, name.end));

/** The index past the spaces from `at`. */
function pastSpaces(formula: string, at: number): number {
  SPACES.lastIndex = at;
  return at + (SPACES.exec(formula)?.[0].length ?? 0);
}

/** The second end of a 3-D span whose first ends at `at` (` : End` before `!`), read once per place, or null. */
function spanEndAfter(formula: string, at: number, scan: Scan): WrittenName | null {
  const known = scan.spanEnds.get(at);
  if (known !== undefined) return known;
  const colon = pastSpaces(formula, at);
  const last = formula[colon] === SPAN ? sheetNameAt(formula, pastSpaces(formula, colon + 1), scan) : null;
  const read = last !== null && isSheetEnd(formula, last.end) && isSpanEnd(formula, last) ? last : null;
  scan.spanEnds.set(at, read);
  return read;
}

/** The end of the sheet qualifier at the scan's place, without its `!`, or -1: a name before `!`
 *  (`Q1!`, `'Data A1'!`), or a 3-D span the engine reads (`Jan:Mar!`, `'Data A1' : End!`; not `Q1:Q3!`). */
function qualifierEnd(formula: string, scan: Scan): number {
  const first = sheetNameAt(formula, scan.at, scan);
  if (first === null) return -1;
  if (isSheetEnd(formula, first.end)) return first.end;
  const last = isSpanEnd(formula, first) ? spanEndAfter(formula, first.end, scan) : null;
  return last === null ? -1 : last.end;
}

/** The index past the character at `at`, a surrogate pair kept together. */
const pastCharacter = (formula: string, at: number): number => (HIGH_SURROGATE.test(formula[at] ?? "") && formula.length > at + 1 ? at + 2 : at + 1);

/** Notes the table brackets opening at the scan's place, read as code with `'` an escape (`T[Q'#1]`);
 *  past a `[` that never closes, later ones are not searched again. */
function enterBrackets(formula: string, scan: Scan): void {
  if (formula[scan.at] !== "[" || scan.at < scan.bracketEnd || !scan.bracketsClose) return;
  const close = closingBracket(formula, scan.at);
  if (close === -1) scan.bracketsClose = false;
  else scan.bracketEnd = close + 1;
}

/** The piece at the scan's place: quoted text and, outside table brackets, a sheet qualifier are kept as
 *  written; anything else is one character of code. */
function pieceAt(formula: string, scan: Scan): { kept: boolean; end: number } {
  if (formula[scan.at] === QUOTE) return { kept: true, end: endOfExcelLiteral(formula, scan.at) };
  enterBrackets(formula, scan);
  const qualifier = scan.at < scan.bracketEnd ? -1 : qualifierEnd(formula, scan);
  return qualifier === -1 ? { kept: false, end: pastCharacter(formula, scan.at) } : { kept: true, end: qualifier };
}

/** Whether each offset of `formula` is kept as written. One pass, each piece read once. */
function keptOffsets(formula: string): boolean[] {
  const kept = new Array<boolean>(formula.length).fill(false);
  const scan: Scan = { at: 0, closingApostrophes: closingApostrophes(formula), bareNames: new Map(), spanEnds: new Map(), bracketEnd: 0, bracketsClose: true };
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
