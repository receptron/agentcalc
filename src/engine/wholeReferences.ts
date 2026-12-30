/**
 * Whole-column (`A:A`, `B:D`) and whole-row (`1:1`, `2:5`) references, rewritten as a bounded
 * range: `A:A` becomes `A1:A<last row>`, `1:1` becomes `A1:<last column>1`, where the last row is
 * the tallest data among the sheets the formula's whole columns name (the last column likewise).
 * Everything past a sheet's data is blank, so the cells read are Excel's, two whole references
 * still pair cell for cell, and every reader downstream sees an ordinary `A1:B2` range. A reference
 * answered from the grid's size alone (gridSizedReading.ts: `ROWS(A:A)`, `INDEX(A:A,10)`) is written
 * out to the whole grid instead, as Excel's is: nothing past the data is built from it.
 */

import { columnToIndex, indexToColumn } from "./parser";
import { UNQUOTED_SHEET_NAME } from "./sheetReference";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "./excelGrid";
import { readsGridSize } from "./gridSizedReading";

/** How far a sheet's data reaches: the number of rows, and the longest row's length. */
export interface SheetExtent {
  rows: number;
  columns: number;
}

/** The last column (0-based) a whole-column reference covers, or the last row (0-based) a
 *  whole-row one does: as far as a table spilled from another cell would have to reach to matter. */
export interface ExtentReach {
  lastColumn?: number;
  lastRow?: number;
}

/** The extent of the sheet a reference names (`null` for the formula's own sheet), or null when there is no such sheet. */
export type ExtentOf = (sheetName: string | null, reach?: ExtentReach) => SheetExtent | null;

// An optional sheet prefix (`Data!`, `'My Sheet'!`), then two column letters or two row numbers
// joined by a colon, standing alone as an operand: only what may sit beside an operand can touch
// it, so a reference glued to another token (`A:B1`, `A:A:A`, `x.1:1`, `A:B(`) is left as written.
const SHEET_PREFIX = String.raw`(?:'((?:[^']|'')+)'|(${UNQUOTED_SHEET_NAME}))!`;
const BEFORE_OPERAND = String.raw`[(,+\-*/^&=<>\s]`;
const AFTER_OPERAND = String.raw`[),+\-*/^&=<>\s]`;
const WHOLE_REFERENCE = new RegExp(
  String.raw`(?<=^|${BEFORE_OPERAND})(?:${SHEET_PREFIX})?(?:(\$?[A-Za-z]{1,3}):(\$?[A-Za-z]{1,3})|(\$?\d+):(\$?\d+))(?=$|${AFTER_OPERAND})`,
  "gu",
);

const withoutAnchor = (part: string): string => part.replace("$", "").toUpperCase();

/** The two ends in order, as Excel reads `B:A` as `A:B` and `5:2` as `2:5`. */
const inOrder = ([first, last]: [string, string], place: (end: string) => number): [string, string] => {
  const ends: [string, string] = [withoutAnchor(first), withoutAnchor(last)];
  return place(ends[0]) <= place(ends[1]) ? ends : [ends[1], ends[0]];
};

interface WholeReference {
  whole: string;
  sheetName: string | null;
  columns?: [string, string];
  rows?: [string, string];
  /** Answered from the grid's size alone, so written out to the whole grid; it pairs with nothing. */
  readsGrid: boolean;
}

/** The size every whole reference of one formula is bounded to: its tallest sheet's rows for a
 *  whole column, its widest sheet's columns for a whole row. Excel's whole references all span the
 *  full axis, so two of them pair cell for cell whatever their sheets hold. */
interface CommonSize {
  rows: number;
  columns: number;
}

const referenceOf = (match: RegExpMatchArray, text: string): WholeReference => {
  const [whole, quotedSheet, plainSheet, firstColumn, lastColumn, firstRow, lastRow] = match;
  const start = match.index ?? 0;
  const columns = firstColumn && lastColumn ? inOrder([firstColumn, lastColumn], columnToIndex) : undefined;
  const rows = firstRow && lastRow ? inOrder([firstRow, lastRow], Number) : undefined;
  const axis = { byRows: rows !== undefined, oneLine: (columns ?? rows)?.[0] === (columns ?? rows)?.[1] };
  return {
    whole,
    sheetName: quotedSheet?.replace(/''/g, "'") ?? plainSheet ?? null,
    columns,
    rows,
    readsGrid: readsGridSize(text.slice(0, start), text.slice(start + whole.length), axis),
  };
};

/** The extent of the sheet one whole reference names, read as far as the reference reaches. */
const extentFor = ({ sheetName, columns, rows }: WholeReference, extentOf: ExtentOf): SheetExtent | null =>
  columns ? extentOf(sheetName, { lastColumn: columnToIndex(columns[1]) }) : extentOf(sheetName, { lastRow: Number(rows?.[1] ?? 1) - 1 });

// An empty sheet still has its first row and column, so a bounded range is never inverted.
const SMALLEST_SIZE: CommonSize = { rows: 1, columns: 1 };

/** The common size of the whole references whose sheets exist and whose cells are read. */
function commonSizeOf(references: WholeReference[], extents: (SheetExtent | null)[]): CommonSize {
  const read = references.flatMap(({ columns, readsGrid }, index) => {
    const extent = extents[index];
    return extent && !readsGrid ? [{ isColumn: Boolean(columns), extent }] : [];
  });
  return {
    rows: Math.max(SMALLEST_SIZE.rows, ...read.filter(({ isColumn }) => isColumn).map(({ extent }) => extent.rows)),
    columns: Math.max(SMALLEST_SIZE.columns, ...read.filter(({ isColumn }) => !isColumn).map(({ extent }) => extent.columns)),
  };
}

/** The bounded form of one whole reference. */
function boundedReference({ whole, columns, rows }: WholeReference, size: CommonSize): string {
  const prefix = whole.slice(0, whole.lastIndexOf("!") + 1);
  if (columns) return `${prefix}${columns[0]}1:${columns[1]}${size.rows}`;
  const [firstRow, lastRow] = rows ?? ["1", "1"];
  return `${prefix}A${firstRow}:${indexToColumn(size.columns - 1)}${lastRow}`;
}

const GRID_SIZE: CommonSize = { rows: EXCEL_ROWS, columns: EXCEL_COLUMNS };

/** The bounded form of one whole reference, or the reference as written when its sheet is missing. */
function boundedOrWritten(reference: WholeReference, extent: SheetExtent | null, size: CommonSize): string {
  if (!extent) return reference.whole;
  return boundedReference(reference, reference.readsGrid ? GRID_SIZE : size);
}

const outsideLiterals = (index: number): boolean => index % 2 === 0;
const LITERAL_PARTS = /("(?:[^"]|"")*(?:"|$))/;

const wholeReferencesIn = (code: string): WholeReference[] => [...code.matchAll(WHOLE_REFERENCE)].map((match) => referenceOf(match, code));

/** Whether `formula` writes a whole-column or whole-row reference outside its string literals. */
export const writesWholeReference = (formula: string): boolean =>
  formula.split(LITERAL_PARTS).some((part, index) => outsideLiterals(index) && wholeReferencesIn(part).length > 0);

/**
 * The formula with every whole-column and whole-row reference bounded to the data of the sheets
 * they name, all whole columns to one height and all whole rows to one width. Text inside a string
 * literal (`"A:A"`) is left as written. A reference to a sheet that does not exist is left as
 * written too, so it fails as any reference to that sheet does.
 */
export function boundWholeReferences(formula: string, extentOf: ExtentOf): string {
  // Splitting on the literal pattern keeps each literal at an odd index, with "" inside one. A
  // quote that never closes runs to the end, so text after it is never read as a reference.
  const parts = formula.split(LITERAL_PARTS);
  const references = parts.flatMap((part, index) => (outsideLiterals(index) ? wholeReferencesIn(part) : []));
  // Read in the order written, as reading an extent may settle a table spilled into the reference.
  const extents = references.map((reference) => extentFor(reference, extentOf));
  const size = commonSizeOf(references, extents);
  const bounded = references.map((reference, index) => boundedOrWritten(reference, extents[index] ?? null, size)).values();
  return parts.map((part, index) => (outsideLiterals(index) ? part.replace(WHOLE_REFERENCE, (whole) => bounded.next().value ?? whole) : part)).join("");
}
