/**
 * Lookup and Reference Functions
 */

import {
  numberArgument,
  functionRegistry,
  answersTable,
  rawRangeReader,
  requiredArg,
  parseCriteria,
  type PatternReading,
  type FunctionHandler,
  type FunctionContext,
} from "../registry";
import { indexToColumn } from "../parser";
import { parseRangeBounds, positionOutsideError, resolveIndexArea, resolveTableOffset, type RangeBounds } from "../formulaRefs";
import { approximateMatchIndex, isApproximateMatch, isNearerOnSide, isSameLookupValue } from "./lookup-math";
import type { LookupTextRule } from "../lookupTextKey";
import { characterFold } from "../textFold";

import { arrayFormVectors, lookupAnswer, vectorCells } from "./lookup-vector-math";
import type { CellValue, FormulaValue } from "../types";
import { NA_ERROR, REF_ERROR, VALUE_ERROR, isSpreadsheetError, isSpreadsheetErrorValue, spreadsheetError, type SpreadsheetError } from "../spreadsheet-errors";
import { namedReference } from "./reference-calls";
import { positionsOf, referenceBounds, spansSeveral } from "./reference-math";
import { isLeftOut, numberArg } from "./table-args";
import { isUnion, unionPieces } from "../referenceAreas";
import { isSoleReference } from "../spillCandidate";
import { xlookupShapeError, type ArrayShape } from "./xlookupShape";
import { snappedToWhole, snappedWhole } from "../digitCount";

// Excel reads a lookup's wildcard pattern character by character, XLOOKUP's too, even where every wildcard is escaped.
const LOOKUP_PATTERN_READING: PatternReading = { fold: characterFold, foldsEveryPattern: true };

const inclusiveRange = (start: number, end: number): number[] => Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => start + i);

/** The table VLOOKUP, HLOOKUP and INDEX read: a reference's bounds and its cells, or the table a
 *  spilling call answers, laid out as if it started at A1. Rows are numbered from 1, columns from 0. */
interface LookupTable {
  bounds: RangeBounds;
  cellAt: (row: number, col: number) => CellValue;
}

/** A single cell's reference as the range of that one cell (`Sheet2!B1` → `Sheet2!B1:B1`); a range as written. */
function asRange(reference: string): string {
  const trimmed = reference.trim();
  if (trimmed.includes(":") || !isSoleReference(trimmed)) return trimmed;
  return `${trimmed}:${trimmed.slice(trimmed.lastIndexOf("!") + 1)}`;
}

function lookupTable(arg: string, context: FunctionContext): LookupTable | null {
  if (answersTable(arg) && context.getRangeGrid) {
    const grid = context.getRangeGrid(arg);
    const bounds = { sheetPrefix: "", startRow: 1, startCol: 0, endRow: grid.length, endCol: (grid[0]?.length ?? 1) - 1 };
    return { bounds, cellAt: (row, col) => grid[row - 1]?.[col] ?? "" };
  }
  const bounds = parseRangeBounds(asRange(arg));
  return bounds ? { bounds, cellAt: (row, col) => context.getCellValue(`${bounds.sheetPrefix}${indexToColumn(col)}${row}`) } : null;
}

// Read a vertical slice (one column, `startRow`..`endRow`) as VLOOKUP's lookup column.
const columnValues = (table: LookupTable, col: number, startRow: number, endRow: number): CellValue[] =>
  inclusiveRange(startRow, endRow).map((r) => table.cellAt(r, col));

// Read a horizontal slice (one row, `startCol`..`endCol`) as HLOOKUP's lookup row.
const rowValues = (table: LookupTable, row: number, startCol: number, endCol: number): CellValue[] =>
  inclusiveRange(startCol, endCol).map((c) => table.cellAt(row, c));

/** The index of the LAST value that satisfies `matches`, or -1. Array.findIndex
 *  only walks forward, and XLOOKUP's `searchMode: -1` searches from the end. */
const findLastMatchIndex = (values: readonly CellValue[], matches: (value: CellValue) => boolean): number =>
  values.reduce<number>((found, value, index) => (matches(value) ? index : found), -1);

// Helper to find match index
const findMatchIndex = (
  lookupValue: CellValue,
  lookupArray: readonly CellValue[],
  matchType: number, // 1 = less than (sorted asc), 0 = exact, -1 = greater than (sorted desc)
  searchMode: number, // 1 = first to last, -1 = last to first (for XLOOKUP)
  rule: LookupTextRule,
): number => {
  // Exact match
  if (matchType === 0) {
    // Handle wildcards for strings if it's an exact match request.
    // Loose equality otherwise, for "10" == 10.
    const usesWildcards = typeof lookupValue === "string" && (lookupValue.includes("*") || lookupValue.includes("?"));
    const isMatch = usesWildcards ? parseCriteria(lookupValue, false, LOOKUP_PATTERN_READING) : (item: CellValue) => isSameLookupValue(item, lookupValue, rule);
    return searchMode === 1 ? lookupArray.findIndex(isMatch) : findLastMatchIndex(lookupArray, isMatch);
  }

  // Approximate match (requires sorted array)
  // We'll assume the user knows what they are doing regarding sorting, as per Excel behavior

  // Less than or equal to, over an array sorted ascending: once we exceed, stop.
  if (matchType === 1) return approximateMatchIndex(lookupArray, lookupValue, 1);

  // Greater than or equal to, over an array sorted descending.
  if (matchType === -1) return approximateMatchIndex(lookupArray, lookupValue, -1);

  return -1;
};

/** A range's cells as the raw reader gives them, made once when the range holds stored values only. */
const rangeCells = (context: FunctionContext, range: string): readonly CellValue[] => context.valueOnlyRange?.(range)?.values ?? rawRangeReader(context)(range);

/** The position an exact scan of `range` finds, from its index when the range holds stored values
 *  only; undefined to scan (another range, a wildcard text, a logical value, an error). */
const indexedPosition = (context: FunctionContext, range: string, lookupValue: CellValue, direction: 1 | -1, rule: LookupTextRule): number | undefined =>
  context.valueOnlyRange?.(range)?.index().position(lookupValue, direction, rule);

/** One column (`alongRow` false) or one row of a table's reference, as a range text; null for a table a call answers. */
function lineRange(tableArg: string, { sheetPrefix, startRow, endRow, startCol, endCol }: RangeBounds, alongRow: boolean): string | null {
  if (answersTable(tableArg) || startRow > endRow || startCol > endCol) return null;
  const first = `${indexToColumn(startCol)}${startRow}`;
  return `${sheetPrefix}${first}:${alongRow ? indexToColumn(endCol) : indexToColumn(startCol)}${alongRow ? startRow : endRow}`;
}

/** VLOOKUP's and HLOOKUP's position in the table's first column or row: from the index for an exact match where it can answer, else by scanning. */
function tableMatchIndex(context: FunctionContext, tableArg: string, table: LookupTable, lookupValue: CellValue, matchType: number, alongRow: boolean): number {
  const line = matchType === 0 ? lineRange(tableArg, table.bounds, alongRow) : null;
  const indexed = line === null ? undefined : indexedPosition(context, line, lookupValue, 1, "characters");
  if (indexed !== undefined) return indexed;
  const { startRow, endRow, startCol, endCol } = table.bounds;
  const values = alongRow ? rowValues(table, startRow, startCol, endCol) : columnValues(table, startCol, startRow, endRow);
  return findMatchIndex(lookupValue, values, matchType, 1, "characters");
}

const vlookupHandler: FunctionHandler = (args, context) => {
  const lookupValue = context.evaluateFormula(requiredArg(context, args, 0));
  const tableArg = requiredArg(context, args, 1);
  const table = lookupTable(tableArg, context);
  if (!table) throw new Error("Invalid table array range");
  const { bounds } = table;
  const colIndexNum = snappedWhole(numberArgument(requiredArg(context, args, 2), context));
  const rangeLookup = args.length === 4 ? context.evaluateFormula(requiredArg(context, args, 3)) : true;
  const matchType = isApproximateMatch(rangeLookup) ? 1 : 0;

  // Excel rejects a col_index_num past the table's width; reading on regardless
  // addressed a cell outside the range and usually returned a silent 0 (#2360).
  // Checked before the search: an out-of-range index is an argument error, so it
  // wins over the #N/A a missing key would otherwise mask it with (Codex review).
  const colOffset = resolveTableOffset(colIndexNum, bounds.endCol - bounds.startCol + 1);
  if (colOffset === null) return positionOutsideError(colIndexNum, "lookup");

  const matchIdx = tableMatchIndex(context, tableArg, table, lookupValue, matchType, false);
  if (matchIdx === -1) return NA_ERROR;

  return table.cellAt(bounds.startRow + matchIdx, bounds.startCol + colOffset);
};

const hlookupHandler: FunctionHandler = (args, context) => {
  const lookupValue = context.evaluateFormula(requiredArg(context, args, 0));
  const tableArg = requiredArg(context, args, 1);
  const table = lookupTable(tableArg, context);
  if (!table) throw new Error("Invalid range format");
  const { bounds } = table;
  const rowIndexNum = snappedWhole(numberArgument(requiredArg(context, args, 2), context));
  const rangeLookup = args.length === 4 ? context.evaluateFormula(requiredArg(context, args, 3)) : true;
  const matchType = isApproximateMatch(rangeLookup) ? 1 : 0;

  const rowOffset = resolveTableOffset(rowIndexNum, bounds.endRow - bounds.startRow + 1);
  if (rowOffset === null) return positionOutsideError(rowIndexNum, "lookup");

  const matchIdx = tableMatchIndex(context, tableArg, table, lookupValue, matchType, true);
  if (matchIdx === -1) return NA_ERROR;

  return table.cellAt(bounds.startRow + rowOffset, bounds.startCol + matchIdx);
};

const matchHandler: FunctionHandler = (args, context) => {
  const lookupValue = context.evaluateFormula(requiredArg(context, args, 0));
  const lookupArrayRange = requiredArg(context, args, 1);
  const matchType = args.length === 3 ? numberArgument(requiredArg(context, args, 2), context) : 1;

  // Raw, not numeric-only: MATCH answers with a POSITION, so a dropped text
  // cell renumbers everything after it and returns a different row (#2765).
  const indexed = matchType === 0 ? indexedPosition(context, lookupArrayRange, lookupValue, 1, "characters") : undefined;
  const index = indexed ?? findMatchIndex(lookupValue, rangeCells(context, lookupArrayRange), matchType, 1, "characters");

  return index === -1 ? NA_ERROR : index + 1; // 1-based index
};

/** INDEX's row and column positions, each read as a number (text that is not one is #VALUE!, an
 *  error itself). With the column left out, a one-row range reads its one position as the column
 *  (INDEX(A1:C1,2) is B1); any other range as the row, in column 1. */
function indexPositions(args: string[], context: FunctionContext, bounds: RangeBounds): { rowNum: number; colNum: number } | SpreadsheetError {
  const first = numberArg(args, context, 1);
  if (isSpreadsheetErrorValue(first)) return first;
  const row = snappedToWhole(first);
  if (args.length < 3) return bounds.startRow === bounds.endRow && bounds.startCol !== bounds.endCol ? { rowNum: 1, colNum: row } : { rowNum: row, colNum: 1 };
  const second = numberArg(args, context, 2);
  return isSpreadsheetErrorValue(second) ? second : { rowNum: row, colNum: snappedToWhole(second) };
}

/** The area INDEX reads: area_num's area of a union (the first when left out), or #VALUE! below 1 and
 *  #REF! past the last. A reference that is no union is its only area; an array takes no area_num
 *  (Excel's array form has three arguments), so one given there is #VALUE!. */
function indexedArea(args: string[], context: FunctionContext): string | SpreadsheetError {
  const reference = requiredArg(context, args, 0);
  const areas = unionPieces(reference);
  if (isLeftOut(args, 3)) return areas?.[0] ?? reference;
  if (areas === null) return VALUE_ERROR;
  const areaNumber = numberArg(args, context, 3);
  if (isSpreadsheetErrorValue(areaNumber)) return areaNumber;
  const area = Math.trunc(areaNumber);
  if (area < 1) return VALUE_ERROR;
  return areas[area - 1] ?? REF_ERROR;
}

/** One cell, or the table of a whole row or column (a `0` position), which spills. */
const indexHandler: FunctionHandler = (args, context) => {
  const area = indexedArea(args, context);
  if (isSpreadsheetErrorValue(area)) return area;
  const table = lookupTable(area, context);
  if (!table) throw new Error("Invalid range format");
  const positions = indexPositions(args, context, table.bounds);
  if (isSpreadsheetErrorValue(positions)) return positions;
  const picked = resolveIndexArea(table.bounds, positions.rowNum, positions.colNum);
  if (!picked) return positionOutsideError(Math.min(positions.rowNum, positions.colNum), "index");
  const cells = picked.rows.map((row) => picked.colIndexes.map((col) => table.cellAt(row, col)));
  return cells.length === 1 && cells[0]?.length === 1 ? (cells[0][0] ?? "") : cells;
};

/** The match and search modes XLOOKUP and XMATCH have. */
const XMATCH_MODES = new Set([-1, 0, 1, 2]);
const XMATCH_SEARCHES = new Set([-2, -1, 1, 2]);

/** XLOOKUP's and XMATCH's position from the index, for an exact match (mode 0, or 2 with no
 *  wildcard) in either search direction; undefined to scan. */
const indexedXlookup = (context: FunctionContext, range: string, lookupValue: CellValue, matchMode: number, searchMode: number): number | undefined =>
  matchMode === 0 || matchMode === 2 ? indexedPosition(context, range, lookupValue, searchMode === -1 ? -1 : 1, "collation") : undefined;

/** The position XLOOKUP and XMATCH find: match mode 0 exact, 2 with wildcards, -1 exact or the
 *  next smaller, 1 exact or the next larger, the last two over an unsorted list; search mode -1 from
 *  the last, any other from the first. Search modes 2 and -2 (a binary search over a list sorted
 *  ascending or descending) search from the first, which finds what a binary search finds on a
 *  sorted list. -1 when nothing matches. */
function xlookupMatchIndex(lookupValue: CellValue, lookupArray: readonly CellValue[], matchMode: number, searchMode: number): number {
  const direction = searchMode === -1 ? -1 : 1;
  let matchIdx = -1;

  if (matchMode === 0 || matchMode === 2) {
    matchIdx = findMatchIndex(lookupValue, lookupArray, 0, direction, "collation");
  } else {
    // Implement exact or next smaller/larger for unsorted arrays
    // This is O(N)
    for (let i = 0; i < lookupArray.length; i++) {
      const idx = direction === 1 ? i : lookupArray.length - 1 - i;
      const item = lookupArray[idx];

      if (isSameLookupValue(item, lookupValue, "collation")) {
        matchIdx = idx;
        break;
      }

      if (isNearerOnSide(item, lookupValue, matchIdx === -1 ? undefined : lookupArray[matchIdx], matchMode === -1 ? -1 : 1)) matchIdx = idx;
    }
  }

  return matchIdx;
}

/** An array argument's rows and columns: a range's, or the table a formula answers; one value is 1 by 1.
 *  A union of references has no one shape (null). */
function arrayShape(arg: string, context: FunctionContext): ArrayShape | null {
  if (isUnion(arg)) return null;
  const table = lookupTable(arg, context);
  if (!table) return { rows: 1, cols: 1 };
  const { startRow, endRow, startCol, endCol } = table.bounds;
  return { rows: endRow - startRow + 1, cols: endCol - startCol + 1 };
}

const xlookupHandler: FunctionHandler = (args, context) => {
  const lookupValue = context.evaluateFormula(requiredArg(context, args, 0));
  const lookupArrayRange = requiredArg(context, args, 1);
  const returnArrayRange = requiredArg(context, args, 2);
  const shapeError = xlookupShapeError(arrayShape(lookupArrayRange, context), arrayShape(returnArrayRange, context));
  if (shapeError) return shapeError;
  const ifNotFound = args.length >= 4 ? context.evaluateFormula(requiredArg(context, args, 3)) : NA_ERROR;
  const matchMode = args.length >= 5 ? numberArgument(requiredArg(context, args, 4), context) : 0;
  const searchMode = args.length >= 6 ? numberArgument(requiredArg(context, args, 5), context) : 1;

  // Both raw, and for a second reason beyond MATCH's: the numeric-only reader
  // filters these two INDEPENDENTLY, so a text cell in one range shifts it
  // against the other and the match index reads a different row's value — a
  // wrong number with no error, which is the worst outcome a formula can have.
  const lookupArray = rangeCells(context, lookupArrayRange);
  const returnArray = rangeCells(context, returnArrayRange);

  // XLOOKUP match modes:
  // 0 = Exact match (default)
  // -1 = Exact match or next smaller
  // 1 = Exact match or next larger
  // 2 = Wildcard match

  // Map XLOOKUP modes to our internal findMatchIndex modes
  // Our internal: 0=exact, 1=less than (sorted), -1=greater than (sorted)
  // XLOOKUP is more complex because it doesn't require sorted arrays for next smaller/larger
  // For now, we'll implement exact (0) and wildcard (2 -> handled by exact with wildcard logic in findMatchIndex)
  // For -1 and 1, we'll do a linear search for best match if not sorted

  // A mode Excel does not have is #VALUE!, as for XMATCH.
  if (!XMATCH_MODES.has(Math.trunc(matchMode)) || !XMATCH_SEARCHES.has(Math.trunc(searchMode))) return VALUE_ERROR;
  const [mode, search] = [Math.trunc(matchMode), Math.trunc(searchMode)];
  const matchIdx = indexedXlookup(context, lookupArrayRange, lookupValue, mode, search) ?? xlookupMatchIndex(lookupValue, lookupArray, mode, search);

  if (matchIdx === -1) return ifNotFound;

  const returnTable = lookupTable(returnArrayRange, context);
  const lookupTableShape = lookupTable(lookupArrayRange, context);
  if (returnTable && lookupTableShape && isTwoDimensional(returnTable.bounds)) {
    return matchedLine(returnTable, isRowRange(lookupTableShape.bounds), matchIdx);
  }

  return returnArray[matchIdx] ?? NA_ERROR;
};

const isTwoDimensional = (bounds: RangeBounds): boolean => bounds.endRow !== bounds.startRow && bounds.endCol !== bounds.startCol;
const isRowRange = (bounds: RangeBounds): boolean => bounds.startRow === bounds.endRow && bounds.startCol !== bounds.endCol;

/** XLOOKUP's answer from a return range of several rows and columns: the matching row when the lookup
 *  ran down a column, the matching column when it ran along a row; #N/A past the range's end. */
function matchedLine(table: LookupTable, alongRow: boolean, matchIdx: number): FormulaValue {
  const { startRow, endRow, startCol, endCol } = table.bounds;
  if (alongRow) {
    const col = startCol + matchIdx;
    return col > endCol ? NA_ERROR : inclusiveRange(startRow, endRow).map((row) => [table.cellAt(row, col)]);
  }
  const row = startRow + matchIdx;
  return row > endRow ? NA_ERROR : [inclusiveRange(startCol, endCol).map((col) => table.cellAt(row, col))];
}

/** XMATCH(lookup, lookup_array, [match_mode], [search_mode]): the 1-based position XLOOKUP would
 *  take its answer from; a mode it does not have is #VALUE!. */
const xmatchHandler: FunctionHandler = (args, context) => {
  const lookupValue = context.evaluateFormula(requiredArg(context, args, 0));
  const lookupArrayRange = requiredArg(context, args, 1);
  const lookupArray = rangeCells(context, lookupArrayRange);
  const matchMode = args.length >= 3 ? Math.trunc(numberArgument(requiredArg(context, args, 2), context)) : 0;
  const searchMode = args.length >= 4 ? Math.trunc(numberArgument(requiredArg(context, args, 3), context)) : 1;
  if (!XMATCH_MODES.has(matchMode) || !XMATCH_SEARCHES.has(searchMode)) return VALUE_ERROR;
  const index =
    indexedXlookup(context, lookupArrayRange, lookupValue, matchMode, searchMode) ?? xlookupMatchIndex(lookupValue, lookupArray, matchMode, searchMode);
  return index === -1 ? NA_ERROR : index + 1;
};

// ROW / COLUMN: of a reference, every row or column it spans, or of the cell calculating the formula
// when there is none.
const positionHandler =
  (axis: "row" | "column"): FunctionHandler =>
  (args, context) => {
    if (args.length === 0) {
      const cell = context.currentCell;
      if (!cell) return VALUE_ERROR;
      return axis === "row" ? cell.row + 1 : cell.col + 1;
    }
    const reference = namedReference(requiredArg(context, args, 0), context);
    if (isSpreadsheetError(reference)) return spreadsheetError(reference);
    const bounds = referenceBounds(reference);
    return bounds ? positionsOf(bounds, axis) : VALUE_ERROR;
  };

// ROWS / COLUMNS: of a reference, or of the table a spilling call answers.
/** The error a table is, when it is one cell holding one: a call answering an error (an XLOOKUP
 *  that found nothing) has no size, and the error is the answer. */
function soleError({ bounds, cellAt }: LookupTable): SpreadsheetError | undefined {
  if (bounds.startRow !== bounds.endRow || bounds.startCol !== bounds.endCol) return undefined;
  const only = cellAt(bounds.startRow, bounds.startCol);
  return isSpreadsheetErrorValue(only) ? only : undefined;
}

const sizeOrValueError = (bounds: RangeBounds | null, of: (bounds: RangeBounds) => number): number | SpreadsheetError => (bounds ? of(bounds) : VALUE_ERROR);

const sizeHandler =
  (of: (bounds: RangeBounds) => number): FunctionHandler =>
  (args, context) => {
    const arg = namedReference(requiredArg(context, args, 0), context);
    if (isSpreadsheetError(arg)) return spreadsheetError(arg);
    // A union has no one size: Excel answers #REF!.
    if (isUnion(arg)) return REF_ERROR;
    if (!answersTable(arg)) return sizeOrValueError(referenceBounds(arg), of);
    const table = lookupTable(arg, context);
    return (table && soleError(table)) ?? sizeOrValueError(table?.bounds ?? null, of);
  };

// Register functions
functionRegistry.register({
  name: "VLOOKUP",
  readsTrailingEmpty: true,
  handler: vlookupHandler,
  minArgs: 3,
  maxArgs: 4,
  description: "Looks for a value in the leftmost column of a table, and then returns a value in the same row from a column you specify",
  examples: ["VLOOKUP(105, A2:C10, 2)", 'VLOOKUP("Smith", A2:E10, 5, FALSE)'],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "HLOOKUP",
  readsTrailingEmpty: true,
  handler: hlookupHandler,
  minArgs: 3,
  maxArgs: 4,
  description: "Looks for a value in the top row of a table, and then returns a value in the same column from a row you specify",
  examples: ['HLOOKUP("Axles", A1:C10, 2, TRUE)'],
  category: "Lookup & Reference",
});

/** A LOOKUP vector or array as rows: a range read as the other lookups read it (a blank cell is 0),
 *  a table answer as its cells, anything else as its one value. */
function lookupGrid(arg: string, context: FunctionContext): CellValue[][] {
  const bounds = parseRangeBounds(arg);
  if (bounds && !answersTable(arg)) {
    const width = Math.abs(bounds.endCol - bounds.startCol) + 1;
    const cells = rawRangeReader(context)(arg);
    return Array.from({ length: Math.ceil(cells.length / width) }, (_, row) => cells.slice(row * width, (row + 1) * width));
  }
  return context.getRangeGrid?.(arg) ?? [[context.evaluateFormula(arg)]];
}

/** LOOKUP(lookup_value, lookup_vector, [result_vector]) or LOOKUP(lookup_value, array). */
const lookupHandler: FunctionHandler = (args, context) => {
  const target = context.evaluateFormula(requiredArg(context, args, 0));
  if (isSpreadsheetErrorValue(target)) return target;
  const gridOf = (index: number): CellValue[][] => lookupGrid(requiredArg(context, args, index), context);
  const searchedGrid = gridOf(1);
  const vectors = args.length === 3 ? { searched: vectorCells(searchedGrid), answers: vectorCells(gridOf(2)) } : arrayFormVectors(searchedGrid);
  return lookupAnswer(target, vectors);
};

functionRegistry.register({
  name: "LOOKUP",
  handler: lookupHandler,
  minArgs: 2,
  maxArgs: 3,
  description: "Finds the largest value not past a value in a sorted row or column, and answers from another at the same position",
  examples: ["LOOKUP(2.5, A1:A10, C1:C10)", 'LOOKUP(2, 1/(B1:B10="x"), C1:C10)'],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "MATCH",
  readsTrailingEmpty: true,
  handler: matchHandler,
  minArgs: 2,
  maxArgs: 3,
  description: "Returns the relative position of an item in an array that matches a specified value",
  examples: ["MATCH(25, A1:A10, 0)", 'MATCH("b", A1:A5, 0)'],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "INDEX",
  handler: indexHandler,
  minArgs: 2,
  maxArgs: 4,
  spills: true,
  description:
    "Returns the value of an element in a table or an array, selected by the row and column number indexes; 0 picks the whole row or column, which spills. Given a union such as (A1:B3,D1:E3), area_num picks the area",
  examples: ["INDEX(A1:B5, 2, 2)", "INDEX(A1:A10, 5)", "INDEX((A1:B3, D1:E3), 1, 2, 2)"],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "XLOOKUP",
  handler: xlookupHandler,
  minArgs: 3,
  maxArgs: 6,
  spills: true,
  description:
    "Searches a range or an array, and returns the item corresponding to the first match it finds; a return range of several columns (or rows) gives the whole matching row (or column), which spills",
  examples: ["XLOOKUP(A1, B1:B10, C1:C10)", 'XLOOKUP("USA", Countries, Populations)'],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "ROW",
  handler: positionHandler("row"),
  minArgs: 0,
  maxArgs: 1,
  spills: true,
  answersTableFor: (call) => spansSeveral(call, "row"),
  description: "Returns the row number of a reference, or of the cell the formula is in; a range of several rows gives each, which spills",
  examples: ["ROW()", "ROW(C10)", "ROW()-1"],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "COLUMN",
  handler: positionHandler("column"),
  minArgs: 0,
  maxArgs: 1,
  spills: true,
  answersTableFor: (call) => spansSeveral(call, "column"),
  description: "Returns the column number of a reference, or of the cell the formula is in; a range of several columns gives each, which spills",
  examples: ["COLUMN()", "COLUMN(D3)"],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "XMATCH",
  handler: xmatchHandler,
  minArgs: 2,
  maxArgs: 4,
  description:
    "Returns the position of a value in a range: match 0 exact, -1 or 1 the next smaller or larger, 2 wildcards; search 1 from the first, -1 from the last",
  examples: ["XMATCH(42, A2:A100)", 'XMATCH("b*", A2:A100, 2)'],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "ROWS",
  handler: sizeHandler((bounds) => bounds.endRow - bounds.startRow + 1),
  minArgs: 1,
  maxArgs: 1,
  description: "Returns the number of rows in a reference",
  examples: ["ROWS(A2:C10)"],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "COLUMNS",
  handler: sizeHandler((bounds) => bounds.endCol - bounds.startCol + 1),
  minArgs: 1,
  maxArgs: 1,
  description: "Returns the number of columns in a reference",
  examples: ["COLUMNS(A2:C10)"],
  category: "Lookup & Reference",
});
