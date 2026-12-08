/**
 * A formula's references moved as Excel moves them when rows or columns of one sheet are inserted or
 * deleted: each reference to that sheet follows its cells (`$` or not), a range grows or shrinks, and
 * one whose cells are all deleted becomes `#REF!`, its sheet prefix kept. Text in quotes is left alone,
 * as is a 3-D reference (`Jan:Mar!A1`), which Excel moves only when every sheet of the span changes. The same reading
 * copies a formula to another cell (`withReferencesOffset`), as a conditional format's formula is read for each cell. Pure.
 */

import { shiftedSpan, type AxisChange, type IndexSpan } from "./axisShift";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "./excelGrid";
import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import {
  closingBracket,
  pastBrackets,
  referenceAt,
  textOf,
  type AxisPart,
  type FormulaReference,
  type ReferenceAtom,
  type ReferenceEnd,
} from "./formulaReferenceSpans";
import { indexToColumn } from "./parser";
import { sheetNameMatching } from "./sheetNames";

/** Rows or columns inserted into, or deleted from, the sheet named `sheet`; `at` is 1-based. */
export interface SheetAxisChange {
  sheet: string;
  axis: "row" | "column";
  kind: "insert" | "delete";
  at: number;
  count: number;
}

/** Where a formula stands: its own sheet, and every sheet of the workbook, to read its sheet prefixes by. */
export interface FormulaHome {
  sheet: string;
  sheetNames: readonly string[];
}

/** The change along its axis, with that axis's grid edge. */
const gridAxisChange = (change: SheetAxisChange): AxisChange => ({
  kind: change.kind,
  at: change.at,
  count: change.count,
  last: change.axis === "row" ? EXCEL_ROWS : EXCEL_COLUMNS,
});

/** Whether a reference reads the changed sheet: by its own prefix, or with none from a formula on that sheet. A 3-D
 *  span never does, whether written as one prefix (`Jan:Mar!A1`) or as two ends on different sheets (`Jan!A1:Mar!A3`). */
function readsChangedSheet(reference: FormulaReference, home: FormulaHome, change: SheetAxisChange): boolean {
  const ends = reference.end === null ? [reference.start] : [reference.start, reference.end];
  const named = ends.flatMap((end) => end.sheets).map((written) => sheetNameMatching(home.sheetNames, written));
  if (named.some((sheet) => sheet !== named[0])) return false;
  return (named.length === 0 ? home.sheet : named[0]) === change.sheet;
}

const axisPart = (atom: ReferenceAtom, axis: SheetAxisChange["axis"]): AxisPart | undefined => (axis === "row" ? atom.row : atom.column);

const withIndex = (atom: ReferenceAtom, axis: SheetAxisChange["axis"], part: AxisPart, index: number): ReferenceAtom =>
  axis === "row" ? { ...atom, row: { ...part, index } } : { ...atom, column: { ...part, index } };

const dollar = (part: AxisPart): string => (part.absolute ? "$" : "");

/** An end written back: its prefix as written, then the column in capitals and the row. */
function endText(end: ReferenceEnd): string {
  const column = end.atom.column === undefined ? "" : `${dollar(end.atom.column)}${indexToColumn(end.atom.column.index - 1)}`;
  const row = end.atom.row === undefined ? "" : `${dollar(end.atom.row)}${end.atom.row.index}`;
  return `${end.prefix}${column}${row}`;
}

/** The reference rewritten to `span`; `#REF!` after its prefix when `span` is null. */
function referenceText(reference: FormulaReference, axis: SheetAxisChange["axis"], span: IndexSpan | null): string {
  if (span === null) return `${reference.start.prefix || (reference.end?.prefix ?? "")}#REF!`;
  const moved = (end: ReferenceEnd, index: number): ReferenceEnd => {
    const part = axisPart(end.atom, axis);
    return part === undefined ? end : { ...end, atom: withIndex(end.atom, axis, part, index) };
  };
  const start = endText(moved(reference.start, span.start));
  return reference.end === null ? start : `${start}${reference.separator}${endText(moved(reference.end, span.end))}`;
}

/** The reference's new text, or null when the change leaves it where it is. */
function shiftedReference(reference: FormulaReference, home: FormulaHome, change: SheetAxisChange): string | null {
  const first = axisPart(reference.start.atom, change.axis);
  const last = reference.end === null ? first : axisPart(reference.end.atom, change.axis);
  if (first === undefined || last === undefined || !readsChangedSheet(reference, home, change)) return null;
  const span = shiftedSpan({ start: first.index, end: last.index }, gridAxisChange(change));
  if (span !== null && span.start === first.index && span.end === last.index) return null;
  return referenceText(reference, change.axis, span);
}

/** Where a bracketed run at `index` ends: past the reference it qualifies, or just past its `]`. */
type BracketEnd = (tokens: readonly FormulaToken[], index: number) => number;

/** `formula` with each reference `rewrite` gives new text for rewritten; the rest kept as written. Text in square
 *  brackets (a table's column, `Table1[A1]`) is left alone, and with it whatever `pastBracket` takes with it. */
function withReferencesRewritten(formula: string, rewrite: (reference: FormulaReference) => string | null, pastBracket: BracketEnd = pastBrackets): string {
  const tokens = formulaTokens(formula);
  const out: string[] = [];
  let index = 0;
  while (index < tokens.length) {
    const reference = referenceAt(tokens, index);
    const next = isOther(tokens[index], "[") ? pastBracket(tokens, index) : index + (reference?.length ?? 1);
    const rewritten = reference === null ? null : rewrite(reference);
    out.push(rewritten ?? textOf(tokens, index, next));
    index = next;
  }
  return out.join("");
}

/** `formula` with every reference to the changed sheet moved; the formula as it was when none moves. What a bracket
 *  qualifies (another workbook's `[1]Data!A1`) is left alone: that workbook's rows do not change. */
export const withReferencesShifted = (formula: string, home: FormulaHome, change: SheetAxisChange): string =>
  withReferencesRewritten(formula, (reference) => shiftedReference(reference, home, change));

/** How far a formula is copied: rows down and columns right (negative for up and left). */
export interface CellOffset {
  rows: number;
  cols: number;
}

/** A relative part moved by `by`; an absolute or missing one as it is; null when it leaves the grid. */
function offsetPart(part: AxisPart | undefined, by: number, last: number): AxisPart | undefined | null {
  if (part === undefined || part.absolute) return part;
  const index = part.index + by;
  return index < 1 || index > last ? null : { ...part, index };
}

/** An end with its relative row and column moved by `offset`; null when either leaves the grid. */
function offsetEnd(end: ReferenceEnd, offset: CellOffset): ReferenceEnd | null {
  const column = offsetPart(end.atom.column, offset.cols, EXCEL_COLUMNS);
  const row = offsetPart(end.atom.row, offset.rows, EXCEL_ROWS);
  if (column === null || row === null) return null;
  return { ...end, atom: { ...(column === undefined ? {} : { column }), ...(row === undefined ? {} : { row }) } };
}

const sameCell = (a: ReferenceEnd, b: ReferenceEnd): boolean => a.atom.column?.index === b.atom.column?.index && a.atom.row?.index === b.atom.row?.index;

/** Whether the end, if any, is where copying by `offset` leaves it. */
function staysPut(end: ReferenceEnd | null, offset: CellOffset): boolean {
  const moved = end === null ? null : offsetEnd(end, offset);
  return end === null || (moved !== null && sameCell(moved, end));
}

/** The reference's text after copying by `offset`, its prefix as written; `#REF!` after it past the grid. */
function copiedReference(reference: FormulaReference, offset: CellOffset): string {
  const start = offsetEnd(reference.start, offset);
  const end = reference.end === null ? null : offsetEnd(reference.end, offset);
  if (start === null || (reference.end !== null && end === null)) return referenceText(reference, "row", null);
  return end === null ? endText(start) : `${endText(start)}${reference.separator}${endText(end)}`;
}

/** The reference's text after copying by `offset`; null when it does not move. */
const offsetReference = (reference: FormulaReference, offset: CellOffset): string | null =>
  staysPut(reference.start, offset) && staysPut(reference.end, offset) ? null : copiedReference(reference, offset);

/** `formula` as Excel copies it `offset` away: relative references move, absolute (`$`) parts stay, every sheet as written.
 *  A reference another workbook qualifies (`[1]Data!A1`) moves too, as Excel copies it. */
export const withReferencesOffset = (formula: string, offset: CellOffset): string =>
  withReferencesRewritten(formula, (reference) => offsetReference(reference, offset), closingBracket);

/** A copied reference put on `sheetPrefix` (`'My Sheet'!`) when it names no sheet of its own; one moved off the grid stays a bare `#REF!`. */
function copiedOnto(reference: FormulaReference, offset: CellOffset, sheetPrefix: string): string {
  const copied = copiedReference(reference, offset);
  return reference.start.prefix !== "" || copied.endsWith("#REF!") ? copied : `${sheetPrefix}${copied}`;
}

/** `formula` copied `offset` away with every reference that names no sheet put on `sheetPrefix`, so it reads the same from any sheet. */
export const withReferencesOffsetOnto = (formula: string, offset: CellOffset, sheetPrefix: string): string =>
  withReferencesRewritten(formula, (reference) => copiedOnto(reference, offset, sheetPrefix), closingBracket);
