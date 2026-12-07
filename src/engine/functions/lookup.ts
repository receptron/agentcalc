/**
 * Lookup and Reference Functions
 */

import { numberArgument, functionRegistry, answersTable, rawRangeReader, requiredArg, toString, type FunctionHandler, type FunctionContext } from "../registry";
import { parseCriteria, type PatternReading } from "../criteriaMatching";
import { indexToColumn } from "../parser";
import { parseRangeBounds, positionOutsideError, resolveIndexArea, resolveTableOffset, tableShape, type RangeBounds } from "../formulaRefs";
import {
  approximateMatchIndex,
  binarySearchIndex,
  firstMatchingText,
  isApproximateMatch,
  isNearerOnSide,
  isSameLookupCell,
  type LookupCell,
} from "./lookup-math";
import { compiledPattern, regexTest } from "./regex-math";
import type { LookupTextRule } from "../lookupTextKey";
import { characterFold } from "../textFold";

import { arrayFormVectors, lookupAnswer, vectorCells } from "./lookup-vector-math";
import type { CellValue, FormulaValue } from "../types";
import { NA_ERROR, REF_ERROR, VALUE_ERROR, isSpreadsheetError, isSpreadsheetErrorValue, spreadsheetError, type SpreadsheetError } from "../spreadsheet-errors";
import { namedReference } from "./reference-calls";
import { positionsOf, referenceBounds, spansSeveral } from "./reference-math";
import { valueArea, valuePositions } from "../valueArgument";
import { isLeftOut, numberArg } from "./table-args";
import { isUnion, unionPieces } from "../referenceAreas";
import { isSoleReference } from "../spillCandidate";
import { xlookupShapeError, type ArrayShape } from "./xlookupShape";
import { lookedUpBounds, lookupDirection } from "../lookedUpReference";
import { referenceText } from "../referenceArithmetic";
import { snappedToWhole, snappedWhole } from "../digitCount";
import { indexPositions, type IndexPositions } from "../indexPositions";
import { readThroughReference } from "./referencedError";
import { writtenTableAnswer } from "./lookupWrittenTable";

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

/** A table a call answers (or one value, as a 1×1 table), laid out from A1. */
function calledTable(grid: CellValue[][]): LookupTable {
  const bounds = { sheetPrefix: "", startRow: 1, startCol: 0, endRow: grid.length, endCol: (grid[0]?.length ?? 1) - 1 };
  return { bounds, cellAt: (row, col) => grid[row - 1]?.[col] ?? "" };
}

function lookupTable(arg: string, context: FunctionContext, readCall = context.getRangeGrid): LookupTable | null {
  if (answersTable(arg) && readCall) return calledTable(readCall(arg));
  const bounds = parseRangeBounds(asRange(arg));
  return bounds ? { bounds, cellAt: (row, col) => context.getCellValue(`${bounds.sheetPrefix}${indexToColumn(col)}${row}`) } : null;
}

// Read a vertical slice (one column, `startRow`..`endRow`) as VLOOKUP's lookup column.
const columnValues = (table: LookupTable, col: number, startRow: number, endRow: number): CellValue[] =>
  inclusiveRange(startRow, endRow).map((r) => table.cellAt(r, col));

// Read a horizontal slice (one row, `startCol`..`endCol`) as HLOOKUP's lookup row.
const rowValues = (table: LookupTable, row: number, startCol: number, endCol: number): CellValue[] =>
  inclusiveRange(startCol, endCol).map((c) => table.cellAt(row, c));

const usesWildcards = (value: LookupCell): value is string => typeof value === "string" && (value.includes("*") || value.includes("?"));

/** The position of an exact match from the first cell (`direction` 1) or the last: a text with `*` or
 *  `?` as a wildcard pattern, read character by character; anything else as `rule` compares values.
 *  A blank cell matches only a blank lookup value. */
function exactMatchIndex(lookupValue: LookupCell, cells: readonly LookupCell[], direction: 1 | -1, rule: LookupTextRule): number {
  const pattern = usesWildcards(lookupValue) ? parseCriteria(lookupValue, false, LOOKUP_PATTERN_READING) : null;
  const isMatch = (cell: LookupCell): boolean => (pattern ? cell !== null && pattern(cell) : isSameLookupCell(cell, lookupValue, rule));
  return direction === 1 ? cells.findIndex(isMatch) : cells.findLastIndex(isMatch);
}

/** MATCH's, VLOOKUP's and HLOOKUP's position: match type 0 exact, 1 the largest value not past the
 *  target in an ascending list, -1 the smallest not below it in a descending list. -1 for none. */
function classicMatchIndex(lookupValue: LookupCell, cells: readonly LookupCell[], matchType: number): number {
  if (matchType === 0) return exactMatchIndex(lookupValue, cells, 1, "characters");
  return matchType === 1 || matchType === -1 ? approximateMatchIndex(cells, lookupValue, matchType) : -1;
}

/** Each cell of a range as the lookups read it: a blank cell as null (it matches no 0 and no empty
 *  text), the rest as the raw reader gives them. A table a call answers has no blank cells. */
function lookupCells(context: FunctionContext, range: string): readonly LookupCell[] {
  const stored = context.valueOnlyRange?.(range)?.values;
  if (stored) return stored;
  const raw = rawRangeReader(context)(range);
  const keepingBlanks = context.getRangeValuesKeepingBlanks?.(range);
  if (!keepingBlanks || keepingBlanks.length !== raw.length) return raw;
  return raw.map((value, index) => (keepingBlanks[index] === "" && value !== "" ? null : value));
}

/** Whether a lookup value's argument is written empty or is a reference to a blank cell. */
const isBlankLookupValue = (context: FunctionContext, arg: string): boolean => arg.trim() === "" || context.isBlankReference?.(arg) === true;

/** MATCH's, VLOOKUP's, HLOOKUP's and LOOKUP's lookup value: a blank one is the number 0. */
const classicLookupValue = (context: FunctionContext, arg: string): CellValue => (isBlankLookupValue(context, arg) ? 0 : context.evaluateFormula(arg));

/** XLOOKUP's and XMATCH's lookup value: a blank one stays blank (null), which finds a blank cell and not a 0. */
const blankKeepingLookupValue = (context: FunctionContext, arg: string): LookupCell => (isBlankLookupValue(context, arg) ? null : context.evaluateFormula(arg));

/** The position an exact scan of `range` finds, from its index when the range holds stored values
 *  only; undefined to scan (another range, a wildcard text, a logical value, an error). */
const indexedPosition = (context: FunctionContext, range: string, lookupValue: LookupCell, direction: 1 | -1, rule: LookupTextRule): number | undefined =>
  lookupValue === null ? undefined : context.valueOnlyRange?.(range)?.index().position(lookupValue, direction, rule);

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

/** The first column (or, `alongRow`, the first row) of a table a call answers. */
function tableLine(table: LookupTable, alongRow: boolean): CellValue[] {
  const { startRow, endRow, startCol, endCol } = table.bounds;
  return alongRow ? rowValues(table, startRow, startCol, endCol) : columnValues(table, startCol, startRow, endRow);
}

/** VLOOKUP / HLOOKUP's `range_lookup` as a match type (approximate when left out); an error in it is the answer. */
function classicMatchType(args: string[], context: FunctionContext): 0 | 1 | SpreadsheetError {
  const rangeLookup = args.length === 4 ? context.evaluateFormula(requiredArg(context, args, 3)) : true;
  if (isSpreadsheetErrorValue(rangeLookup)) return rangeLookup;
  return isApproximateMatch(rangeLookup) ? 1 : 0;
}

/** Whether a lookup's table or lookup array is a value written in place: not a reference, an array or
 *  a call answering a table. */
const isWrittenTable = (arg: string): boolean => !isSoleReference(arg) && !answersTable(arg);

/** The error a written argument calculates to: Excel calculates every argument written in place
 *  before the function reads any, where a referenced cell is read only when the function needs it.
 *  Null for a reference, an array, a call answering a table, an empty argument or a value that is
 *  not an error. */
function writtenError(arg: string, context: FunctionContext): SpreadsheetError | null {
  if (!isWrittenTable(arg) || arg.trim() === "") return null;
  const value = context.evaluateFormula(arg);
  return isSpreadsheetErrorValue(value) ? value : null;
}

/** The first error written in place among `args`, left to right. */
const firstWrittenError = (args: string[], context: FunctionContext): SpreadsheetError | null =>
  args.reduce<SpreadsheetError | null>((found, arg) => found ?? writtenError(arg, context), null);

/** VLOOKUP's and HLOOKUP's table to search, or the answer for a value written in its place. */
function searchedTable(arg: string, context: FunctionContext): LookupTable | SpreadsheetError {
  const table = lookupTable(arg, context);
  if (table) return table;
  if (isWrittenTable(arg)) return writtenTableAnswer(context.evaluateFormula(arg));
  throw new Error("Invalid table array range");
}

/** A lookup's position argument (VLOOKUP's column, HLOOKUP's row, MATCH's match type) as a number:
 *  a reference to a cell holding an error is #REF!; anything else as `numberArgument` reads it. */
function positionArgument(arg: string, context: FunctionContext): number | SpreadsheetError {
  const referenced = isSoleReference(arg) ? readThroughReference(context.evaluateFormula(arg), true, REF_ERROR) : "";
  return isSpreadsheetErrorValue(referenced) ? referenced : numberArgument(arg, context);
}

/** VLOOKUP's column (`alongRow` false) or HLOOKUP's row offset in the table, read after the search
 *  as Excel reads it: an error there, a position outside the table, is the answer. */
function tableOffset(args: string[], context: FunctionContext, bounds: RangeBounds, alongRow: boolean): number | SpreadsheetError {
  const position = positionArgument(requiredArg(context, args, 2), context);
  if (isSpreadsheetErrorValue(position)) return position;
  const whole = snappedWhole(position);
  const size = alongRow ? bounds.endRow - bounds.startRow + 1 : bounds.endCol - bounds.startCol + 1;
  return resolveTableOffset(whole, size) ?? positionOutsideError(whole, "lookup");
}

/** VLOOKUP (`alongRow` false) and HLOOKUP: the lookup value, an error written in any other argument,
 *  range_lookup, a value written as the table, and the search come first; a referenced index is read
 *  only once the value is found. */
const tableLookupHandler =
  (alongRow: boolean): FunctionHandler =>
  (args, context) => {
    const lookupValue = classicLookupValue(context, requiredArg(context, args, 0));
    if (isSpreadsheetErrorValue(lookupValue)) return lookupValue;
    const tableArg = requiredArg(context, args, 1);
    const written = firstWrittenError(args.slice(1), context);
    if (written) return written;
    const matchType = classicMatchType(args, context);
    if (isSpreadsheetErrorValue(matchType)) return matchType;
    const table = searchedTable(tableArg, context);
    if (isSpreadsheetErrorValue(table)) return table;
    const matchIdx = tableMatchIndex(context, tableArg, table, lookupValue, matchType, alongRow);
    if (matchIdx === -1) return NA_ERROR;
    const offset = tableOffset(args, context, table.bounds, alongRow);
    if (isSpreadsheetErrorValue(offset)) return offset;
    const { startRow, startCol } = table.bounds;
    return alongRow ? table.cellAt(startRow + offset, startCol + matchIdx) : table.cellAt(startRow + matchIdx, startCol + offset);
  };

/** MATCH's match type, truncated (0.9999999 is an exact match); approximate when left out. */
const matchTypeOf = (args: string[], context: FunctionContext): number | SpreadsheetError => {
  if (args.length !== 3) return 1;
  const matchType = positionArgument(requiredArg(context, args, 2), context);
  return isSpreadsheetErrorValue(matchType) ? matchType : Math.trunc(matchType);
};

const matchHandler: FunctionHandler = (args, context) => {
  const lookupValue = classicLookupValue(context, requiredArg(context, args, 0));
  if (isSpreadsheetErrorValue(lookupValue)) return lookupValue;
  const lookupArrayRange = requiredArg(context, args, 1);
  const written = firstWrittenError(args.slice(1), context);
  if (written) return written;
  const matchType = matchTypeOf(args, context);
  if (isSpreadsheetErrorValue(matchType)) return matchType;
  if (isWrittenTable(lookupArrayRange)) return writtenTableAnswer(context.evaluateFormula(lookupArrayRange));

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
  const cells = picked.rows.map((row) => picked.colIndexes.map((col) => table.cellAt(row, col)));
  return cells.length === 1 && cells[0]?.length === 1 ? (cells[0][0] ?? "") : cells;
};

/** The match and search modes XLOOKUP and XMATCH have. */
const XMATCH_MODES = new Set([-1, 0, 1, 2, 3]);
const XMATCH_SEARCHES = new Set([-2, -1, 1, 2]);
const WILDCARD_MODE = 2;
const REGEX_MODE = 3;
const BINARY_SEARCHES = new Set([-2, 2]);

/** XLOOKUP's and XMATCH's modes, truncated, or #VALUE! for one they do not have. Wildcards and
 *  regular expressions have no binary search, so either with search mode 2 or -2 is #VALUE! too. */
function xmatchModes(matchMode: number, searchMode: number): { mode: number; search: number } | SpreadsheetError {
  const [mode, search] = [Math.trunc(matchMode), Math.trunc(searchMode)];
  if (!XMATCH_MODES.has(mode) || !XMATCH_SEARCHES.has(search)) return VALUE_ERROR;
  if ((mode === WILDCARD_MODE || mode === REGEX_MODE) && BINARY_SEARCHES.has(search)) return VALUE_ERROR;
  return { mode, search };
}

/** XLOOKUP's and XMATCH's position from the index, for an exact match (mode 0, or 2 with no
 *  wildcard) searched from either end; undefined to scan, or for a binary search. */
const indexedXlookup = (context: FunctionContext, range: string, lookupValue: LookupCell, matchMode: number, searchMode: number): number | undefined => {
  if ((matchMode !== 0 && matchMode !== WILDCARD_MODE) || BINARY_SEARCHES.has(searchMode)) return undefined;
  return indexedPosition(context, range, lookupValue, searchMode === -1 ? -1 : 1, "collation");
};

/** Match mode -1 or 1 over an unsorted list: an exact match at once, else the value nearest the
 *  lookup value on that side in XLOOKUP's order (numbers, texts, logicals, errors, blanks). */
function nearestMatchIndex(lookupValue: LookupCell, cells: readonly LookupCell[], side: -1 | 1, direction: 1 | -1): number {
  const order = direction === 1 ? cells.map((_, index) => index) : cells.map((_, index) => cells.length - 1 - index);
  const exact = order.find((index) => isSameLookupCell(cells[index] ?? null, lookupValue, "collation"));
  if (exact !== undefined) return exact;
  return order.reduce<number>((best, index) => {
    const candidate = best === -1 ? undefined : (cells[best] ?? null);
    return isNearerOnSide(cells[index] ?? null, lookupValue, candidate, side) ? index : best;
  }, -1);
}

/** Match mode 3: the first cell (the last, `direction` -1) whose text the lookup value, read as a
 *  case-sensitive regular expression, finds a match in; a number or logical by its text, a blank
 *  cell or an error never. An empty pattern matches the first cell searched; an invalid one is #VALUE!. */
function regexMatchIndex(lookupValue: CellValue, cells: readonly LookupCell[], direction: 1 | -1): number | SpreadsheetError {
  const source = toString(lookupValue);
  if (source === "") return cells.length === 0 ? -1 : direction === 1 ? 0 : cells.length - 1;
  const pattern = compiledPattern(source, false);
  if (!pattern) return VALUE_ERROR;
  const texts = cells.map((cell) => (cell === null || isSpreadsheetErrorValue(cell) ? null : toString(cell)));
  return firstMatchingText(texts, (text) => regexTest(text, pattern), direction);
}

/** The position XLOOKUP and XMATCH find: match mode 0 exact, 2 with wildcards, -1 exact or the next
 *  smaller, 1 exact or the next larger, 3 a regular expression; search mode 1 from the first, -1 from
 *  the last, 2 and -2 a binary search as Excel runs it, however the list is sorted. -1 for none. */
function xlookupMatchIndex(lookupValue: CellValue | null, cells: readonly LookupCell[], mode: number, search: number): number | SpreadsheetError {
  if (BINARY_SEARCHES.has(search)) return binarySearchIndex(cells, lookupValue, mode, search < 0);
  const direction = search === -1 ? -1 : 1;
  if (mode === REGEX_MODE) return lookupValue === null ? regexMatchIndex("", cells, direction) : regexMatchIndex(lookupValue, cells, direction);
  if (mode === -1 || mode === 1) return nearestMatchIndex(lookupValue, cells, mode, direction);
  return exactMatchIndex(lookupValue, cells, direction, "collation");
}

/** XLOOKUP's and XMATCH's position: from the index where it can answer, else by searching. */
const xPosition = (context: FunctionContext, range: string, lookupValue: LookupCell, modes: { mode: number; search: number }): number | SpreadsheetError =>
  indexedXlookup(context, range, lookupValue, modes.mode, modes.search) ??
  xlookupMatchIndex(lookupValue, lookupCells(context, range), modes.mode, modes.search);

/** An array argument's rows and columns: a range's, or the table a formula answers; one value is 1 by 1.
 *  A union of references has no one shape (null). */
function arrayShape(arg: string, context: FunctionContext): ArrayShape | null {
  if (isUnion(arg)) return null;
  const table = lookupTable(arg, context);
  if (!table) return { rows: 1, cols: 1 };
  const { startRow, endRow, startCol, endCol } = table.bounds;
  return { rows: endRow - startRow + 1, cols: endCol - startCol + 1 };
}

/** XLOOKUP's if_not_found, read only when nothing matches (`XLOOKUP(x,r,s,1/0)` finds x without the
 *  #DIV/0!); left out or written empty it is #N/A. */
const notFoundAnswer = (args: string[], context: FunctionContext): FormulaValue => {
  const written = args[3];
  return written === undefined || written.trim() === "" ? NA_ERROR : context.evaluateFormula(written);
};

/** The two modes at `matchAt` and `searchAt`, each defaulting as XLOOKUP and XMATCH default them. */
function writtenModes(args: string[], context: FunctionContext, matchAt: number, searchAt: number): { mode: number; search: number } | SpreadsheetError {
  const modeArg = args[matchAt];
  const searchArg = args[searchAt];
  const matchMode = modeArg === undefined ? 0 : numberArgument(modeArg, context);
  const searchMode = searchArg === undefined ? 1 : numberArgument(searchArg, context);
  return xmatchModes(matchMode, searchMode);
}

/** XLOOKUP's 0-based position in its lookup array, -1 for none, or the error it answers first. */
function xlookupSearch(args: string[], context: FunctionContext): number | SpreadsheetError {
  const lookupValue = blankKeepingLookupValue(context, requiredArg(context, args, 0));
  if (isSpreadsheetErrorValue(lookupValue)) return lookupValue;
  const lookupArrayRange = requiredArg(context, args, 1);
  const shapeError = xlookupShapeError(arrayShape(lookupArrayRange, context), arrayShape(requiredArg(context, args, 2), context));
  if (shapeError) return shapeError;
  const modes = writtenModes(args, context, 4, 5);
  return isSpreadsheetErrorValue(modes) ? modes : xPosition(context, lookupArrayRange, lookupValue, modes);
}

const xlookupHandler: FunctionHandler = (args, context) => {
  const matchIdx = xlookupSearch(args, context);
  if (isSpreadsheetErrorValue(matchIdx)) return matchIdx;
  if (matchIdx === -1) return notFoundAnswer(args, context);
  return returnedAt(context, requiredArg(context, args, 1), requiredArg(context, args, 2), matchIdx);
};

/** The argument XLOOKUP answers with as written (chosenReading.ts): the reference of the cell or line it
 *  finds in a return range written as a reference, or its if_not_found when nothing matches. Null for an
 *  array of lookup values (it answers element by element), a lookup or return array that is no written
 *  reference, and any error the lookup answers: the call is then evaluated as it always is. */
const xlookupChosenArgument = (args: string[], context: FunctionContext): string | null => {
  const [lookupArg = "", lookupArray = "", returnArray = ""] = args;
  if (args.length < XLOOKUP_ARGUMENTS.min || args.length > XLOOKUP_ARGUMENTS.max || answersTable(lookupArg.trim())) return null;
  const [lookupBounds, returnBounds] = [writtenBounds(lookupArray), writtenBounds(returnArray)];
  if (lookupBounds === null || returnBounds === null) return null;
  const matchIdx = xlookupSearch(args, context);
  if (isSpreadsheetErrorValue(matchIdx)) return null;
  if (matchIdx === -1) return args[3] === undefined || args[3].trim() === "" ? null : args[3].trim();
  const found = lookedUpBounds(returnBounds, lookupDirection(lookupBounds), matchIdx);
  return found === null ? null : referenceText(found);
};

const XLOOKUP_ARGUMENTS = { min: 3, max: 6 };

/** The bounds of an argument written as one reference (not a union), or null. */
function writtenBounds(arg: string): RangeBounds | null {
  const reference = arg.trim();
  return isSoleReference(reference) && !isUnion(reference) ? referenceBounds(reference) : null;
}

/** XLOOKUP's answer at the matched position: the matching row or column of a return range of several
 *  of both, else the return array's cell there (#N/A past its end). */
function returnedAt(context: FunctionContext, lookupArrayRange: string, returnArrayRange: string, matchIdx: number): FormulaValue {
  const returnTable = lookupTable(returnArrayRange, context);
  const lookupTableShape = lookupTable(lookupArrayRange, context);
  if (returnTable && lookupTableShape && isTwoDimensional(returnTable.bounds)) {
    return matchedLine(returnTable, isRowRange(lookupTableShape.bounds), matchIdx);
  }
  const returnArray = context.valueOnlyRange?.(returnArrayRange)?.values ?? rawRangeReader(context)(returnArrayRange);
  return returnArray[matchIdx] ?? NA_ERROR;
}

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
  const lookupValue = blankKeepingLookupValue(context, requiredArg(context, args, 0));
  if (isSpreadsheetErrorValue(lookupValue)) return lookupValue;
  const modes = writtenModes(args, context, 2, 3);
  if (isSpreadsheetErrorValue(modes)) return modes;
  const index = xPosition(context, requiredArg(context, args, 1), lookupValue, modes);
  if (isSpreadsheetErrorValue(index)) return index;
  return index === -1 ? NA_ERROR : index + 1;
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
    const reference = namedReference(requiredArg(context, args, 0), context);
    if (isSpreadsheetError(reference)) return spreadsheetError(reference);
    const bounds = referenceBounds(reference);
    if (bounds) return positionsOf(bounds, axis);
    return namesValue(reference) ? valuePositions((context.evaluateValue ?? context.evaluateFormula)(reference)) : VALUE_ERROR;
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

/** ROWS' or COLUMNS' answer for an argument that answers no table: the size of the reference it is, or of
 *  the value it is when it is written as neither a reference nor a union. */
function referenceOrValueSize(arg: string, context: FunctionContext, of: (bounds: RangeBounds) => number): number | SpreadsheetError {
  const bounds = referenceBounds(arg);
  if (bounds || !namesValue(arg)) return sizeOrValueError(bounds, of);
  const area = valueArea((context.evaluateValue ?? context.evaluateFormula)(arg));
  return isSpreadsheetErrorValue(area) ? area : of(area);
}

const sizeHandler =
  (of: (bounds: RangeBounds) => number): FunctionHandler =>
  (args, context) => {
    const arg = namedReference(requiredArg(context, args, 0), context);
    if (isSpreadsheetError(arg)) return spreadsheetError(arg);
    // A union has no one size: Excel answers #REF!.
    if (isUnion(arg)) return REF_ERROR;
    if (!answersTable(arg)) return referenceOrValueSize(arg, context, of);
    const table = lookupTable(arg, context);
    return (table && soleError(table)) ?? sizeOrValueError(table?.bounds ?? null, of);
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
  return context.getRangeGrid?.(arg) ?? [[context.evaluateFormula(arg)]];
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
