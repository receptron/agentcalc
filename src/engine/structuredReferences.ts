/**
 * A formula's text with its structured references written as the A1 references they stand for, as Excel resolves them:
 * `Sales[Amount]` is the Amount column's data rows, `Sales[@Amount]` its cell on the formula's row, `Sales[#Totals]` the
 * totals row, `Sales` alone the data rows. `[@Amount]` with no table name is in the table holding the formula's cell.
 * A column or row the table does not have is #REF!; `@` off the table's data rows is #VALUE!. Pure.
 */

import { readSpecifierAt, closingBracket, type ColumnSpan, type StructuredSpecifier } from "./structuredReferenceSyntax";
import { lastColOf, lastRowOf, type Table } from "./tables";
import { followsNameCharacter, NAME_CHARACTERS } from "./nameCharacters";
import { indexToColumn } from "./parser";
import { quotedSheetName } from "./sheetNameQuoting";
import { bindingScopes, isBoundAt, type BindingScope } from "./bindingScopes";
import { bareCellAsObject } from "./bareCells";
import { isOnExcelGrid } from "./excelGrid";
import type { SpreadsheetCell } from "./types";

/** The cell a formula is written in; rows and columns 0-based. */
export interface FormulaCell {
  sheet: string;
  row: number;
  col: number;
}

/** A run of rows or columns, first to last. */
interface Span {
  first: number;
  last: number;
}

const MISSING_PART = "#REF!";
const OFF_THE_ROW = "#VALUE!";

const WORD = new RegExp(`[\\p{L}_][${NAME_CHARACTERS}]*`, "uy");
const QUOTED = /"(?:[^"]|"")*"?|'(?:[^']|'')*'?/y;
// After a table's name, what makes the name a call, a sheet or a part of a longer reference rather than the table.
const NOT_BARE_AFTER = new Set(["(", "!", "["]);
// A bracket group a sheet name follows is a workbook (`[Book.xlsx]Sheet1!A1`), not a structured reference.
const BOOK_PREFIX_END = new RegExp(`[${NAME_CHARACTERS}']`, "u");

/** The rows each item combination names, or null when the table has no such row. */
const ITEM_ROWS: Readonly<Record<string, (table: Table) => Span | null>> = {
  "": (table) => ({ first: table.firstDataRow, last: table.lastDataRow }),
  "#Data": (table) => ({ first: table.firstDataRow, last: table.lastDataRow }),
  "#All": (table) => ({ first: table.headerRow, last: lastRowOf(table) }),
  "#Headers": (table) => ({ first: table.headerRow, last: table.headerRow }),
  "#Totals": (table) => (table.totalsRow === null ? null : { first: table.totalsRow, last: table.totalsRow }),
  "#Headers|#Data": (table) => ({ first: table.headerRow, last: table.lastDataRow }),
  "#Data|#Totals": (table) => ({ first: table.firstDataRow, last: lastRowOf(table) }),
};

const sameSheet = (one: string, other: string): boolean => one.toUpperCase() === other.toUpperCase();

/** The rows `items` names in `table` for a formula in `cell`, or the error it answers. */
function rowsOf(table: Table, items: StructuredSpecifier["items"], cell: FormulaCell): Span | string {
  if (items.includes("#This Row")) {
    const onDataRow = sameSheet(table.sheet, cell.sheet) && cell.row >= table.firstDataRow && cell.row <= table.lastDataRow;
    return onDataRow ? { first: cell.row, last: cell.row } : OFF_THE_ROW;
  }
  return ITEM_ROWS[items.join("|")]?.(table) ?? MISSING_PART;
}

/** The columns `span` names in `table` (every column for none), or #REF! for a name it does not have. */
function colsOf(table: Table, span: ColumnSpan | null): Span | string {
  if (span === null) return { first: table.firstCol, last: lastColOf(table) };
  const indexOf = (name: string): number => table.columns.findIndex((column) => column.toUpperCase() === name.toUpperCase());
  const [first, last] = [indexOf(span.first), indexOf(span.last)];
  if (first < 0 || last < 0) return MISSING_PART;
  return { first: table.firstCol + Math.min(first, last), last: table.firstCol + Math.max(first, last) };
}

/** The A1 reference to `rows` by `cols` of `table`, its sheet written when it is not the formula's. */
function a1Text(table: Table, rows: Span, cols: Span, cell: FormulaCell): string {
  const prefix = sameSheet(table.sheet, cell.sheet) ? "" : `${quotedSheetName(table.sheet)}!`;
  const start = `${indexToColumn(cols.first)}${rows.first + 1}`;
  const end = `${indexToColumn(cols.last)}${rows.last + 1}`;
  return prefix + (start === end ? start : `${start}:${end}`);
}

/** What `specifier` of `table` refers to from `cell`: an A1 reference, or the error it answers. */
function resolvedReference(table: Table, specifier: StructuredSpecifier, cell: FormulaCell): string {
  const rows = rowsOf(table, specifier.items, cell);
  const cols = colsOf(table, specifier.columns);
  if (typeof rows === "string") return rows;
  return typeof cols === "string" ? cols : a1Text(table, rows, cols, cell);
}

/** The table holding `cell`, or undefined. */
function tableHolding(tables: ReadonlyMap<string, Table>, cell: FormulaCell): Table | undefined {
  return Array.from(tables.values()).find(
    (table) =>
      sameSheet(table.sheet, cell.sheet) &&
      cell.row >= table.headerRow &&
      cell.row <= lastRowOf(table) &&
      cell.col >= table.firstCol &&
      cell.col <= lastColOf(table),
  );
}

/** What `pattern` (sticky) matches at `start`, or undefined. */
function matchAt(pattern: RegExp, text: string, start: number): string | undefined {
  pattern.lastIndex = start;
  return pattern.exec(text)?.[0];
}

/** One piece of the rewritten text and where reading goes on. */
interface Piece {
  text: string;
  end: number;
}

/** The bracketed specifier at `open` written for `table`, or null when the brackets do not read as one. */
function specifierPiece(text: string, open: number, table: Table | undefined, context: Rewrite): Piece | null {
  const read = table === undefined ? null : readSpecifierAt(text, open);
  return read === null || table === undefined ? null : { text: context.write(table, read.specifier), end: read.end };
}

/** A bracket group that is not a structured reference, copied whole so its inside is not read again. */
function groupPiece(text: string, open: number): Piece {
  const close = closingBracket(text, open);
  const end = close < 0 ? text.length : close + 1;
  return { text: text.slice(open, end), end };
}

const COLUMN_LETTERS = /^[A-Za-z]+$/u;
const REFERENCE_JOINS = new Set(["$", ":"]);

/** Whether `word` at `start` spells a column joined to a reference by `$` or `:` (`AB$1`, `$AB$1`, `A:AB`), which Excel
 *  reads as the column even where a table has that name. Spaces around `:` are read past, as the engine reads ranges. */
function isColumnInReference(text: string, start: number, word: string): boolean {
  if (!COLUMN_LETTERS.test(word) || !isOnExcelGrid(word)) return false;
  const before = text.slice(0, start).trimEnd().slice(-1);
  const after = text.slice(start + word.length).trimStart()[0] ?? "";
  return REFERENCE_JOINS.has(before) || REFERENCE_JOINS.has(after);
}

/** The word at `start` (a table's name, a function, a reference) with what it writes. A table's brackets that do not read
 *  as a structured reference are #REF!, as a part the table does not have is; another word's brackets are kept. */
function wordPiece(text: string, start: number, word: string, context: Rewrite): Piece {
  const name = word.toUpperCase();
  const table = followsNameCharacter(text, start) || isBoundAt(context.scopes, name, start) ? undefined : context.tables.get(name);
  const after = start + word.length;
  const next = text[after] ?? "";
  if (table !== undefined && next === "[") return specifierPiece(text, after, table, context) ?? { text: MISSING_PART, end: groupPiece(text, after).end };
  if (table !== undefined && !NOT_BARE_AFTER.has(next) && text[start - 1] !== "!" && !isColumnInReference(text, start, word)) {
    return { text: context.write(table, { items: [], columns: null }), end: after };
  }
  if (next !== "[") return { text: word, end: after };
  const group = groupPiece(text, after);
  return { text: `${word}${group.text}`, end: group.end };
}

/** What a structured-reference rewrite of one formula reads. */
interface Rewrite {
  tables: ReadonlyMap<string, Table>;
  /** What a reference to `table` reading `specifier` is written as. */
  write: (table: Table, specifier: StructuredSpecifier) => string;
  /** The table a reference without a table name (`[@Amount]`) reads, or undefined. */
  holding: () => Table | undefined;
  /** Where a LET or LAMBDA binds a name, which there is that name and not a table's. */
  scopes: readonly BindingScope[];
}

/** The piece starting at `start`: quoted text or a sheet name kept, a word or bracket group read, any other character kept. */
function pieceAt(text: string, start: number, context: Rewrite): Piece {
  const quoted = matchAt(QUOTED, text, start);
  if (quoted !== undefined && quoted !== "") return { text: quoted, end: start + quoted.length };
  const word = matchAt(WORD, text, start);
  if (word !== undefined) return wordPiece(text, start, word, context);
  if (text[start] !== "[") return { text: text[start] ?? "", end: start + 1 };
  const group = groupPiece(text, start);
  if (BOOK_PREFIX_END.test(text[group.end] ?? "")) return group;
  return specifierPiece(text, start, context.holding(), context) ?? group;
}

// A formula without a LET or LAMBDA call binds no name, so its scopes are not looked for.
const BINDING_CALL = /\b(?:LET|LAMBDA)\s*\(/iu;

/** `text` with each structured reference to one of `context.tables` written by `context.write`. */
function withReferencesWritten(text: string, context: Omit<Rewrite, "scopes">): string {
  const { tables } = context;
  if (tables.size === 0 || !(text.includes("[") || Array.from(tables.keys()).some((name) => text.toUpperCase().includes(name)))) return text;
  const scopes = BINDING_CALL.test(text) ? bindingScopes(text) : [];
  const pieces: string[] = [];
  const at = { index: 0 };
  while (at.index < text.length) {
    const piece = pieceAt(text, at.index, { ...context, scopes });
    pieces.push(piece.text);
    at.index = piece.end;
  }
  return pieces.join("");
}

/** What a reference is written as, given the A1 reference it resolves to or the error it answers. */
export type ReferenceWriter = (table: Table, specifier: StructuredSpecifier, resolved: string) => string;

const writeResolved: ReferenceWriter = (_table, _specifier, resolved) => resolved;

/** `text`, a formula's body written in `cell`, with each structured reference to one of `tables` written as its A1 reference
 *  (or the error it answers), or as `write` writes it. */
export const withStructuredReferences = (text: string, tables: ReadonlyMap<string, Table>, cell: FormulaCell, write = writeResolved): string =>
  withReferencesWritten(text, {
    tables,
    write: (table, specifier) => write(table, specifier, resolvedReference(table, specifier, cell)),
    holding: () => tableHolding(tables, cell),
  });

/** `text` with each reference naming one of `tables` (by any specifier, or the name alone) written as #REF!, as once those
 *  tables are gone; a reference without a table name is kept, since it reads the table holding its own cell. */
export const withTableReferencesGone = (text: string, tables: ReadonlyMap<string, Table>): string =>
  withReferencesWritten(text, { tables, write: () => MISSING_PART, holding: () => undefined });

/** `cells`, a sheet's cells on `sheet`, with each formula's structured references written as A1 references: what a file
 *  that does not carry the tables needs to answer what the workbook answers. */
export function cellsWithTablesWritten(cells: SpreadsheetCell[][], sheet: string, tables: ReadonlyMap<string, Table>): SpreadsheetCell[][] {
  if (tables.size === 0) return cells;
  return cells.map((row, rowIndex) =>
    row.map((cell, col) => {
      const stored = bareCellAsObject(cell);
      const v = stored?.v;
      if (typeof v !== "string" || !v.startsWith("=")) return cell;
      return { ...stored, v: `=${withStructuredReferences(v.slice(1), tables, { sheet, row: rowIndex, col })}` };
    }),
  );
}
