/**
 * Lookup and Reference Functions
 */

import {
  numberArgument,
  numberOrError,
  functionRegistry,
  answersTable,
  isPublicBuiltIn,
  requiredArg,
  type FunctionHandler,
  type FunctionContext,
} from "../registry";
import { indexToColumn } from "../parser";
import { parseRangeBounds, positionOutsideError, resolveIndexArea, resolveTableOffset, tableShape, type RangeBounds } from "../formulaRefs";
import { approximateMatchIndex, isApproximateMatch, type LookupCell } from "./lookup-math";

import { arrayFormVectors, lookupAnswer, vectorCells } from "./lookup-vector-math";
import { NA_ERROR, REF_ERROR, VALUE_ERROR, isSpreadsheetError, isSpreadsheetErrorValue, spreadsheetError, type SpreadsheetError } from "../spreadsheet-errors";
import { namedReference } from "./reference-calls";
import { positionsOf, referenceBounds, spansSeveral } from "./reference-math";
import { valueArea, valuePositions } from "../valueArgument";
import { isLeftOut, numberArg } from "./table-args";
import { isUnion, unionPieces } from "../referenceAreas";
import { isSoleReference } from "../spillCandidate";
import { snappedToWhole, snappedWhole } from "../digitCount";
import { indexPositions, type IndexPositions } from "../indexPositions";
import { readThroughReference } from "./referencedError";
import { writtenTableAnswer } from "./lookupWrittenTable";
import {
  calledTable,
  classicLookupValue,
  columnValues,
  exactMatchIndex,
  indexedPosition,
  lookupCells,
  lookupTable,
  rowValues,
  type LookupTable,
} from "./lookupReading";
import { BLANK_ELEMENT } from "../blankElement";
import type { CellValue } from "../types";
import { propagatedError } from "../formulaError";
import { xlookupChosenArgument, xlookupHandler, xmatchHandler } from "./xlookup";
import { lookupCellOf, lookupRowsOf } from "../lookupBlankCells";
import { enterReadAheadArgument, leaveReadAheadArgument } from "../readAheadValues";
import { tableReadInPlace } from "./drawnArgumentOrder";
import { readerArgument } from "./chosenArgument";
import { isLoneFoldExpression } from "../oneValueFolds";
import { refusedOversizedTable } from "../hugeTableAnswer";
import { answersValueByGrammar } from "../valueGrammar";

/** MATCH's, VLOOKUP's and HLOOKUP's position: match type 0 exact, 1 the largest value not past the
 *  target in an ascending list, -1 the smallest not below it in a descending list. -1 for none. */
function classicMatchIndex(lookupValue: LookupCell, cells: readonly LookupCell[], matchType: number): number {
  if (matchType === 0) return exactMatchIndex(lookupValue, cells, 1, "characters");
  return matchType === 1 || matchType === -1 ? approximateMatchIndex(cells, lookupValue, matchType) : -1;
}

/** One column (`alongRow` false) or one row of a table's reference, as a range text; null for a table a call answers. */
function lineRange(tableArg: string, { sheetPrefix, startRow, endRow, startCol, endCol }: RangeBounds, alongRow: boolean): string | null {
  if (answersTable(tableArg) || startRow > endRow || startCol > endCol) return null;
  const first = `${indexToColumn(startCol)}${startRow}`;
  return `${sheetPrefix}${first}:${alongRow ? indexToColumn(endCol) : indexToColumn(startCol)}${alongRow ? startRow : endRow}`;
}

/** VLOOKUP's and HLOOKUP's position in the table's first column or row: from the index for an exact match where it can answer, else by scanning. */
function tableMatchIndex(
  context: FunctionContext,
  tableArg: string,
  table: LookupTable,
  lookupValue: LookupCell,
  matchType: number,
  alongRow: boolean,
): number {
  const line = lineRange(tableArg, table.bounds, alongRow);
  const indexed = line === null || matchType !== 0 ? undefined : indexedPosition(context, line, lookupValue, 1, "characters");
  if (indexed !== undefined) return indexed;
  return classicMatchIndex(lookupValue, line === null ? tableLine(table, alongRow) : lookupCells(context, line), matchType);
}

/** The first column (or, `alongRow`, the first row) of a table a call answers, a blank element as a blank cell. */
function tableLine(table: LookupTable, alongRow: boolean): LookupCell[] {
  const { startRow, endRow, startCol, endCol } = table.bounds;
  return (alongRow ? rowValues(table, startRow, startCol, endCol) : columnValues(table, startCol, startRow, endRow)).map(lookupCellOf);
}

/** VLOOKUP / HLOOKUP's `range_lookup` as a match type (approximate when left out); an error in it is the answer. */
function classicMatchType(args: string[], context: FunctionContext, written: WrittenValues): 0 | 1 | SpreadsheetError {
  const rangeLookup = args.length === 4 ? valueAt(args, context, written, 3) : true;
  if (isSpreadsheetErrorValue(rangeLookup)) return rangeLookup;
  return isApproximateMatch(rangeLookup) ? 1 : 0;
}

/** Whether a lookup's table or lookup array is a value written in place: not a reference, an array or
 *  a call answering a table. */
const isWrittenTable = (arg: string): boolean => !isSoleReference(arg) && !answersTable(arg);

/** The value of each argument after the first written in place (not a reference, an array, a call answering a table
 *  or empty), by position, calculated once: Excel calculates them all before the function reads any, where a
 *  referenced cell is read only when the function needs it. The first error stops it, as it is the answer. */
type WrittenValues = ReadonlyMap<number, CellValue>;

function writtenValues(args: string[], context: FunctionContext): WrittenValues {
  const values = new Map<number, CellValue>();
  args.some((arg, at) => {
    if (at === 0 || !isWrittenTable(arg) || arg.trim() === "") return false;
    const value = context.evaluateFormula(arg);
    values.set(at, value);
    return isSpreadsheetErrorValue(value);
  });
  return values;
}

/** The first error among the written values, left to right. */
const firstWrittenError = (written: WrittenValues): SpreadsheetError | null => [...written.values()].find(isSpreadsheetErrorValue) ?? null;

/** Argument `at`'s value: the one already calculated when it is written in place, else read now. */
const valueAt = (args: string[], context: FunctionContext, written: WrittenValues, at: number): CellValue =>
  written.get(at) ?? context.evaluateFormula(requiredArg(context, args, at));

/** VLOOKUP's and HLOOKUP's table to search, or the answer for a value written in its place. */
function searchedTable(args: string[], context: FunctionContext, written: WrittenValues): LookupTable | SpreadsheetError {
  const arg = requiredArg(context, args, 1);
  const table = lookupTable(arg, context, context.getCalledTableKeepingBlanks ?? context.getRangeGrid);
  if (table) return table;
  if (isWrittenTable(arg)) return writtenTableAnswer(valueAt(args, context, written, 1));
  throw new Error("Invalid table array range");
}

/** A lookup's position argument `at` (VLOOKUP's column, HLOOKUP's row, MATCH's match type) as a number: a reference to
 *  a cell holding an error is #REF!; a value written in place as `numberArgument` reads it, from its one calculation. */
function positionArgument(args: string[], context: FunctionContext, written: WrittenValues, at: number): number | SpreadsheetError {
  const arg = requiredArg(context, args, at);
  const value = written.get(at);
  if (value !== undefined) return writtenNumber(arg, value, context);
  const referenced = isSoleReference(arg) ? readThroughReference(context.evaluateFormula(arg), true, REF_ERROR) : "";
  return isSpreadsheetErrorValue(referenced) ? referenced : numberArgument(arg, context);
}

/** `numberArgument` over a value already calculated: a blank reference is 0, an error is raised. */
function writtenNumber(arg: string, value: CellValue, context: FunctionContext): number {
  if (context.isBlankReference?.(arg) === true) return 0;
  const number = numberOrError(value, context);
  if (isSpreadsheetErrorValue(number)) throw propagatedError(number.code);
  return number;
}

/** VLOOKUP's column (`alongRow` false) or HLOOKUP's row offset in the table, read after the search
 *  as Excel reads it: an error there, a position outside the table, is the answer. */
function tableOffset(args: string[], context: FunctionContext, written: WrittenValues, bounds: RangeBounds, alongRow: boolean): number | SpreadsheetError {
  const position = positionArgument(args, context, written, 2);
  if (isSpreadsheetErrorValue(position)) return position;
  const whole = snappedWhole(position);
  const size = alongRow ? bounds.endRow - bounds.startRow + 1 : bounds.endCol - bounds.startCol + 1;
  return resolveTableOffset(whole, size) ?? positionOutsideError(whole, "lookup");
}

/** VLOOKUP (`alongRow` false) and HLOOKUP: the lookup value, the table where a call that may answer anew answers it,
 *  an error written in any other argument, range_lookup, a value written as the table, and the search come first; a
 *  referenced index is read only once the value is found. */
const tableLookupHandler =
  (alongRow: boolean): FunctionHandler =>
  (args, context) => {
    const lookupValue = classicLookupValue(context, requiredArg(context, args, 0));
    if (isSpreadsheetErrorValue(lookupValue)) return lookupValue;
    return tableLookup(args, tableReadInPlace(args, context, 1), lookupValue, alongRow);
  };

/** VLOOKUP's or HLOOKUP's answer once its lookup value is read. */
function tableLookup(args: string[], context: FunctionContext, lookupValue: LookupCell, alongRow: boolean): CellValue {
  const tableArg = requiredArg(context, args, 1);
  const written = writtenValues(args, context);
  const writtenError = firstWrittenError(written);
  if (writtenError) return writtenError;
  const matchType = classicMatchType(args, context, written);
  if (isSpreadsheetErrorValue(matchType)) return matchType;
  const table = searchedTable(args, context, written);
  if (isSpreadsheetErrorValue(table)) return table;
  const matchIdx = tableMatchIndex(context, tableArg, table, lookupValue, matchType, alongRow);
  if (matchIdx === -1) return NA_ERROR;
  const offset = tableOffset(args, context, written, table.bounds, alongRow);
  if (isSpreadsheetErrorValue(offset)) return offset;
  const { startRow, startCol } = table.bounds;
  return alongRow
    ? foundCell(tableArg, table, startRow + offset, startCol + matchIdx, context)
    : foundCell(tableArg, table, startRow + matchIdx, startCol + offset, context);
}

/** The cell VLOOKUP, HLOOKUP or INDEX found: a blank cell of a referenced table as a blank element, as a call's table holds one. */
function foundCell(tableArg: string, table: LookupTable, row: number, col: number, context: FunctionContext): CellValue {
  const answer = table.cellAt(row, col);
  if (answersTable(tableArg)) return answer;
  return context.isBlankReference?.(`${table.bounds.sheetPrefix}${indexToColumn(col)}${row}`) === true ? BLANK_ELEMENT : answer;
}

/** MATCH's match type, truncated (0.9999999 is an exact match); approximate when left out. */
const matchTypeOf = (args: string[], context: FunctionContext, written: WrittenValues): number | SpreadsheetError => {
  if (args.length !== 3) return 1;
  const matchType = positionArgument(args, context, written, 2);
  return isSpreadsheetErrorValue(matchType) ? matchType : Math.trunc(matchType);
};

const matchHandler: FunctionHandler = (args, called) => {
  const lookupValue = classicLookupValue(called, requiredArg(called, args, 0));
  if (isSpreadsheetErrorValue(lookupValue)) return lookupValue;
  const context = tableReadInPlace(args, called, 1);
  const lookupArrayRange = requiredArg(context, args, 1);
  const written = writtenValues(args, context);
  const writtenError = firstWrittenError(written);
  if (writtenError) return writtenError;
  const matchType = matchTypeOf(args, context, written);
  if (isSpreadsheetErrorValue(matchType)) return matchType;
  if (isWrittenTable(lookupArrayRange)) return writtenTableAnswer(valueAt(args, context, written, 1));

  // Every cell, not numbers only: MATCH answers with a POSITION, so a dropped text
  // cell renumbers everything after it and returns a different row (#2765).
  const indexed = matchType === 0 ? indexedPosition(context, lookupArrayRange, lookupValue, 1, "characters") : undefined;
  const index = indexed ?? classicMatchIndex(lookupValue, lookupCells(context, lookupArrayRange), matchType);

  return index === -1 ? NA_ERROR : index + 1; // 1-based index
};

/** INDEX's row and column positions, each read as a number (text that is not one is #VALUE!, an
 *  error itself), as `indexPositions` places them in the table. */
function indexedPositions(args: string[], context: FunctionContext, bounds: RangeBounds): IndexPositions | SpreadsheetError {
  const first = numberArg(args, context, 1);
  if (isSpreadsheetErrorValue(first)) return first;
  const second = args.length < 3 ? undefined : numberArg(args, context, 2);
  if (isSpreadsheetErrorValue(second)) return second;
  return indexPositions(tableShape(bounds), snappedToWhole(first), second === undefined ? undefined : snappedToWhole(second));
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

/** The table INDEX reads: a reference's cells, or what any other argument answers, one value
 *  (`INDEX(SUM(1,2),2)`) as a 1×1 table, which Excel reads as it reads a single cell. */
function indexTable(area: string, context: FunctionContext): LookupTable | null {
  // A call's blank element is INDEX's answer as it is (`ISBLANK(INDEX(SORT(A1:A3),3,1))` with A2 blank is TRUE).
  const readCall = context.getCalledTableKeepingBlanks ?? context.getRangeGrid;
  const table = lookupTable(area, context, readCall);
  if (table || !readCall || isSoleReference(area)) return table;
  return calledTable(readCall(area));
}

/** One cell, or the table of a whole row or column (a `0` position), which spills. */
const indexHandler: FunctionHandler = (args, context) => {
  const area = indexedArea(args, context);
  if (isSpreadsheetErrorValue(area)) return area;
  const table = indexTable(area, context);
  if (!table) throw new Error("Invalid range format");
  const positions = indexedPositions(args, context, table.bounds);
  if (isSpreadsheetErrorValue(positions)) return positions;
  const picked = resolveIndexArea(table.bounds, positions.rowNum, positions.colNum);
  if (!picked) return positionOutsideError(Math.min(positions.rowNum, positions.colNum), "index");
  const [row] = picked.rows;
  const [col] = picked.colIndexes;
  const isOneCell = picked.rows.length === 1 && picked.colIndexes.length === 1 && row !== undefined && col !== undefined;
  if (isOneCell) return isSoleReference(area) ? foundCell(area, table, row, col, context) : table.cellAt(row, col);
  const shape = { rows: picked.rows.length, columns: picked.colIndexes.length };
  const refused = refusedOversizedTable(shape, isSoleReference(area) ? [area] : [], () => undefined, context);
  if (refused !== null) return refused;
  return picked.rows.map((pickedRow) => picked.colIndexes.map((pickedCol) => table.cellAt(pickedRow, pickedCol)));
};

// ROW / COLUMN: of a reference, every row or column it spans, or of the cell calculating the formula
// when there is none; of a value, its elements' answers (valueArgument.ts).
const positionHandler =
  (axis: "row" | "column"): FunctionHandler =>
  (args, context) => {
    if (args.length === 0) {
      const cell = context.currentCell;
      if (!cell) return VALUE_ERROR;
      return axis === "row" ? cell.row + 1 : cell.col + 1;
    }
    const written = readerArgument(requiredArg(context, args, 0));
    enterReadAheadArgument(context.currentCell, written);
    try {
      const reference = namedReference(written, context);
      if (isSpreadsheetError(reference)) return spreadsheetError(reference);
      const bounds = referenceBounds(reference);
      if (bounds) return positionsOf(bounds, axis);
      return namesValue(reference) ? valuePositions((context.evaluateValue ?? context.evaluateFormula)(reference)) : VALUE_ERROR;
    } finally {
      leaveReadAheadArgument();
    }
  };

/** Whether an argument ROW or COLUMN found no reference in is a value: not written as a reference or union
 *  (a reference across sheets has no one row). */
const namesValue = (argument: string): boolean => !isSoleReference(argument) && !isUnion(argument);

// ROWS / COLUMNS: of a reference, of the table a spilling call answers, or of a scalar value (one cell).
/** The error a table is, when it is one cell holding one: a call answering an error (an XLOOKUP
 *  that found nothing) has no size, and the error is the answer. */
function soleError({ bounds, cellAt }: LookupTable): SpreadsheetError | undefined {
  if (bounds.startRow !== bounds.endRow || bounds.startCol !== bounds.endCol) return undefined;
  const only = cellAt(bounds.startRow, bounds.startCol);
  return isSpreadsheetErrorValue(only) ? only : undefined;
}

const sizeOrValueError = (bounds: RangeBounds | null, of: (bounds: RangeBounds) => number): number | SpreadsheetError => (bounds ? of(bounds) : VALUE_ERROR);

/** The table ROWS or COLUMNS sizes for an argument that may answer one: in a call that is the cell's whole formula, one
 *  fold beside only literals and operators (`isLoneFoldExpression`) that was read ahead stands as that reading, as `LET`
 *  binding it does. Elsewhere a draw outside the call, or within the argument, may run between or out of order. */
function sizedTable(arg: string, context: FunctionContext): LookupTable | null {
  const kept = context.isCellFormula === true && isLoneFoldExpression(arg) ? context.readAheadTableOf?.(arg) : undefined;
  return kept === undefined ? lookupTable(arg, context) : calledTable(kept);
}

/** ROWS' or COLUMNS' answer for an argument that answers no table: the size of the reference it is, or of
 *  the value it is when it is written as neither a reference nor a union. */
function referenceOrValueSize(arg: string, context: FunctionContext, of: (bounds: RangeBounds) => number): number | SpreadsheetError {
  const bounds = referenceBounds(arg);
  if (bounds || !namesValue(arg)) return sizeOrValueError(bounds, of);
  const area = valueArea((context.evaluateValue ?? context.evaluateFormula)(arg));
  return isSpreadsheetErrorValue(area) ? area : of(area);
}

const ONE_CELL: RangeBounds = { sheetPrefix: "", startRow: 0, endRow: 0, startCol: 0, endCol: 0 };

/** Whether ROWS or COLUMNS sizes `arg` as the one cell the evaluator read it as, as `LET` binding it would: it answers a
 *  value by its grammar, never a reference, and its one reading ahead drew nothing and is one cell holding no error, so
 *  reading it again answers one cell too. */
function readsAheadAsOneCell(arg: string, context: FunctionContext): boolean {
  const [row, ...rows] = (answersValueByGrammar(arg, isPublicBuiltIn) ? context.undrawnReadAheadTableOf?.(arg) : undefined) ?? [];
  return row !== undefined && rows.length === 0 && row.length === 1 && !isSpreadsheetErrorValue(row[0]);
}

const sizeHandler =
  (of: (bounds: RangeBounds) => number): FunctionHandler =>
  (args, context) => {
    const written = readerArgument(requiredArg(context, args, 0));
    enterReadAheadArgument(context.currentCell, written);
    try {
      const arg = namedReference(written, context);
      if (isSpreadsheetError(arg)) return spreadsheetError(arg);
      // A union has no one size: Excel answers #REF!.
      if (isUnion(arg)) return REF_ERROR;
      if (readsAheadAsOneCell(arg, context)) return of(ONE_CELL);
      if (!answersTable(arg)) return referenceOrValueSize(arg, context, of);
      const table = sizedTable(arg, context);
      return (table && soleError(table)) ?? sizeOrValueError(table?.bounds ?? null, of);
    } finally {
      leaveReadAheadArgument();
    }
  };

// Register functions
functionRegistry.register({
  name: "VLOOKUP",
  readsTrailingEmpty: true,
  handler: tableLookupHandler(false),
  minArgs: 3,
  maxArgs: 4,
  description: "Looks for a value in the leftmost column of a table, and then returns a value in the same row from a column you specify",
  examples: ["VLOOKUP(105, A2:C10, 2)", 'VLOOKUP("Smith", A2:E10, 5, FALSE)'],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "HLOOKUP",
  readsTrailingEmpty: true,
  handler: tableLookupHandler(true),
  minArgs: 3,
  maxArgs: 4,
  description: "Looks for a value in the top row of a table, and then returns a value in the same column from a row you specify",
  examples: ['HLOOKUP("Axles", A1:C10, 2, TRUE)'],
  category: "Lookup & Reference",
});

/** A LOOKUP vector or array as rows: a range's cells as the other lookups read them (a blank cell
 *  null), a table answer as its cells, anything else as its one value. */
function lookupGrid(arg: string, context: FunctionContext): LookupCell[][] {
  const bounds = parseRangeBounds(arg);
  if (bounds && !answersTable(arg)) {
    const width = Math.abs(bounds.endCol - bounds.startCol) + 1;
    const cells = lookupCells(context, arg);
    return Array.from({ length: Math.ceil(cells.length / width) }, (_, row) => cells.slice(row * width, (row + 1) * width));
  }
  const readCall = context.getCalledTableKeepingBlanks ?? context.getRangeGrid;
  return readCall ? lookupRowsOf(readCall(arg)) : [[context.evaluateFormula(arg)]];
}

/** LOOKUP(lookup_value, lookup_vector, [result_vector]) or LOOKUP(lookup_value, array). */
const lookupHandler: FunctionHandler = (args, context) => {
  const target = classicLookupValue(context, requiredArg(context, args, 0));
  if (isSpreadsheetErrorValue(target)) return target;
  const gridOf = (index: number): LookupCell[][] => lookupGrid(requiredArg(context, args, index), context);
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
  asksSpillRoom: true,
  minArgs: 2,
  maxArgs: 4,
  spills: true,
  description:
    "Returns the value of an element in a table or an array, selected by the row and column number indexes; 0 picks the whole row or column, which spills, as one index does on a table of several rows and columns (the whole row). Given a union such as (A1:B3,D1:E3), area_num picks the area",
  examples: ["INDEX(A1:B5, 2, 2)", "INDEX(A1:A10, 5)", "INDEX((A1:B3, D1:E3), 1, 2, 2)"],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "XLOOKUP",
  handler: xlookupHandler,
  chosenArgument: xlookupChosenArgument,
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
