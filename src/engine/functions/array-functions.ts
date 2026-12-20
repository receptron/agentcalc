/**
 * The functions that answer a table and spill it: FILTER, SORT, SORTBY, UNIQUE, SEQUENCE, TRANSPOSE,
 * CHOOSECOLS, CHOOSEROWS, HSTACK, VSTACK, TAKE and DROP. A table argument is a range (each cell
 * as `=A1` reads it, a blank as 0), a call that answers a table, or a single value as a 1×1 table.
 * The rules live in array-functions-math.ts.
 */

import { answersTable, functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { CALC_ERROR, SPILL_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { TableShape } from "../arrayExpression";
import { rangeShape, refusesRangeAnswer, transposedShape } from "../hugeTableAnswer";
import { isHugeTable } from "../spillRefusal";
import type { CellArray, FormulaValue } from "../types";
import {
  allRead,
  booleanArg,
  isOneValueArgument,
  numberCellsArg,
  optionalCountArg,
  optionalNumberArg,
  optionalNumbersArg,
  placedTableArg,
  placedTableArgKeepingBlanks,
  tableArg,
  tableArgKeepingBlanks,
  type Read,
} from "./table-args";
import {
  chooseColumns,
  filterTable,
  chooseRows,
  dropFrom,
  sequence,
  sortKeysError,
  sortTable,
  sortTableBy,
  stackHorizontally,
  stackVertically,
  takeFrom,
  constrainTo,
  transpose,
  uniqueTable,
  type BlankRows,
  type ByArray,
} from "./array-functions-math";
import { snappedToWhole } from "../digitCount";
import { rowsOfRange } from "../cellArray";
import { isSoleRangeReference, isSoleReference } from "../spillCandidate";
import { blankCellsOf } from "./sortBlanks";
import { blankElementRows, blankElementsPlaced } from "../blankElement";
import { referenceBounds, referenceText } from "../referenceArithmetic";
import { soleErrorOf } from "./soleError";
import { stackScalarError } from "./stackScalarError";
import type { RangeBounds } from "../formulaRefs";
import { slicedBounds, type SliceKind } from "./sliceSpans";
import { referenceNamedBy } from "./chosenArgument";
import { isUnion } from "../referenceAreas";
import { filterRowLocal } from "./rowLocalFilter";
import type { SparseGrid } from "../sparseCells";

const MAX_ARGS = 255;
const [FILTER_LEAST_ARGUMENTS, FILTER_MOST_ARGUMENTS] = [2, 3];
const ASCENDING = 1;

/** FILTER(array, include, [if_empty]): if_empty is read only when nothing is kept. */
const filterHandler: FunctionHandler = (args, context) => {
  const kept = filterKept(args, context);
  if (kept !== null) return kept;
  return (args[2]?.trim() ?? "") === "" ? CALC_ERROR : ifEmptyAnswer(tableArg(args, context, 2));
};

/** What FILTER keeps of its array, or its error; null when nothing is kept. */
function filterKept(args: string[], context: FunctionContext): ReturnType<typeof filterTable> {
  const cut = rowLocalFiltered(args, context);
  return cut === undefined ? filterTable(tableArg(args, context, 0), tableArg(args, context, 1)) : cut;
}

/** Whether FILTER reads its if_empty: when nothing is kept. */
const filterReadsIfEmpty = (args: string[], context: FunctionContext): boolean | undefined =>
  args.length < FILTER_LEAST_ARGUMENTS || args.length > FILTER_MOST_ARGUMENTS ? undefined : filterKept(args, context) === null;

/** FILTER over its arguments read row by row past the sheet (rowLocalFilter.ts), array first as the
 *  whole read reads it; undefined when either is no such read or the whole must be read. */
function rowLocalFiltered(args: string[], context: FunctionContext): ReturnType<typeof filterRowLocal> {
  const read = (index: number): SparseGrid | null => context.getRowLocalExpression?.(requiredArg(context, args, index)) ?? null;
  const array = read(0);
  const include = array && read(1);
  return array && include ? filterRowLocal(array, include) : undefined;
}

/** if_empty as FILTER answers it: one value as that value, not a one-element array (`TYPE` reads 2 for "x"). */
function ifEmptyAnswer(ifEmpty: CellArray): FormulaValue {
  const [only] = ifEmpty.length === 1 && ifEmpty[0]?.length === 1 ? ifEmpty[0] : [];
  return only ?? ifEmpty;
}

/** SORT's keys: which columns (rows when `byColumn`) it sorts by, and in which direction. */
interface SortKeys {
  indexes: number[];
  orders: number[];
  byColumn: boolean;
}

function sortKeysArg(args: string[], context: FunctionContext): Read<SortKeys> {
  const lists = allRead([optionalNumbersArg(args, context, 1, 1), optionalNumbersArg(args, context, 2, ASCENDING)]);
  if (!Array.isArray(lists)) return lists;
  const byColumn = booleanArg(args, context, 3);
  if (typeof byColumn !== "boolean") return byColumn;
  const [indexes = [1], orders = [ASCENDING]] = lists;
  return { indexes, orders, byColumn };
}

/** The shape of a range with more cells than a table may hold, sorted as the cell's whole formula:
 *  its cells inside the sheet are read (failing as reading the table would), and the table is built
 *  only once the sheet is known to have room. Null for any other argument. */
function hugeSortedRange(arg: string, context: FunctionContext): TableShape | null {
  const shape = context.refusesTable ? rangeShape(arg) : null;
  if (!shape || !isHugeTable(shape)) return null;
  context.getFilledRangeValues?.(arg);
  return shape;
}

/** A huge SORT's answer before its table is built: #VALUE! for a key it does not have, #SPILL! when
 *  the sheet has no room; null when the table is to be built. */
function hugeSortAnswer(shape: TableShape, { indexes, orders, byColumn }: SortKeys, context: FunctionContext): SpreadsheetError | null {
  const keysError = sortKeysError(byColumn ? shape.rows : shape.columns, indexes, orders);
  if (keysError) return keysError;
  return context.refusesTable?.(shape) === true ? SPILL_ERROR : null;
}

/** Which cells of a table argument are blank, row by row, when it is a range the table is read from;
 *  none for any other argument. */
function blankRowsArg(args: string[], context: FunctionContext, index: number): BlankRows {
  return blankRowsOf(args[index]?.trim() ?? "", context);
}

/** Which cells of a range `arg` reads are blank, row by row; none for any other text. */
function blankRowsOf(arg: string, context: FunctionContext): BlankRows {
  const readCells = context.getCriteriaRangeCells;
  const bounds = isSoleRangeReference(arg) && !answersTable(arg) ? referenceBounds(arg) : null;
  if (!readCells || !bounds || !context.getRangeValuesRaw) return [];
  const rows = rowsOfRange(arg, (range) => blankCellsOf(readCells(range), (place) => isAnsweredPlace(bounds, place, context)));
  return rows?.map((row) => row.map((cell) => cell === true)) ?? [];
}

/** Whether the cell at `place` (in reading order) of a range holds something: a value, a formula, or a
 *  table's spill, on any sheet. */
function isAnsweredPlace(bounds: RangeBounds, place: number, context: FunctionContext): boolean {
  const width = Math.abs(bounds.endCol - bounds.startCol) + 1;
  const [row, col] = [Math.min(bounds.startRow, bounds.endRow) + Math.floor(place / width), Math.min(bounds.startCol, bounds.endCol) + (place % width)];
  const cell = referenceText({ sheetPrefix: bounds.sheetPrefix, startRow: row, endRow: row, startCol: col, endCol: col });
  return (context.countFilledCells?.(cell) ?? 0) > 0;
}

/** A table argument as `readTable` reads it, a range's blank cells as blank elements, which SORT, TAKE and
 *  DROP answer as they found them (`COUNT(SORT(A1:A3))` with A2 blank is 2, as Excel records). A
 *  reference is read as the range `rangeOf` writes it as. */
const withRangeBlanks =
  (readTable: TableArgReading, rangeOf: (arg: string) => string = (arg) => arg): TableArgReading =>
  (args, context, index) =>
    blankElementsPlaced(readTable(args, context, index), blankRowsOf(rangeOf(args[index]?.trim() ?? ""), context));

/** A one-cell reference written as the range of that cell (`B6` → `B6:B6`): TAKE and DROP keep a reference,
 *  so a blank cell they are given stays blank, as a range's does. */
function asCellRange(arg: string): string {
  const bounds = isSoleReference(arg) && !isSoleRangeReference(arg) && !isUnion(arg) ? referenceBounds(arg) : null;
  return bounds === null ? arg : `${arg}:${referenceText({ ...bounds, sheetPrefix: "" })}`;
}

/** SORT's table, a range's blank cells and a call's blank elements as blank elements. */
const sortedTableArg = (args: string[], context: FunctionContext): CellArray => withRangeBlanks(tableArgKeepingBlanks)(args, context, 0);

/** SORT(array, [sort_index], [sort_order], [by_col]): an index or order may be a list, one a key. */
const sortHandler: FunctionHandler = (args, context) => {
  const huge = hugeSortedRange(requiredArg(context, args, 0), context);
  const read = huge === null ? sortedTableArg(args, context) : null;
  const tableError = read === null ? null : soleErrorOf(read);
  if (tableError) return tableError;
  const keys = sortKeysArg(args, context);
  if (isSpreadsheetErrorValue(keys)) return keys;
  const decided = huge === null ? null : hugeSortAnswer(huge, keys, context);
  return decided ?? sortedWithBlanksLast(read ?? sortedTableArg(args, context), keys);
};

/** The table sorted by its keys, a blank element last. */
const sortedWithBlanksLast = (table: CellArray, { indexes, orders, byColumn }: SortKeys): CellArray | SpreadsheetError =>
  sortTable(table, indexes, orders, byColumn, blankElementRows(table));

/** SORTBY(array, by_array1, [order1], by_array2, [order2], …): read in that order, an array argument that
 *  is one error value failing as that error, before the by_arrays are checked against the array's size. */
const sortByHandler: FunctionHandler = (args, context) => {
  const table = tableArg(args, context, 0);
  const tableError = soleErrorOf(table);
  if (tableError) return tableError;
  const pairStarts = Array.from({ length: Math.ceil((args.length - 1) / 2) }, (_, pair) => 1 + pair * 2);
  // Each pair is read only once those before it have not failed, so a later argument's error does not win.
  const read = pairStarts.reduce<Read<ByArray[]>>(
    (keys, start) => (isSpreadsheetErrorValue(keys) ? keys : withRead(keys, byArrayArg(args, context, start))),
    [],
  );
  return isSpreadsheetErrorValue(read) ? read : sortTableBy(table, read);
};

const withRead = <T>(values: T[], next: Read<T>): Read<T[]> => (isSpreadsheetErrorValue(next) ? next : [...values, next]);

/** One by_array of SORTBY with its order, or the first failure of the two. */
function byArrayArg(args: string[], context: FunctionContext, start: number): Read<ByArray> {
  const key = tableArg(args, context, start);
  const keyError = soleErrorOf(key);
  if (keyError) return keyError;
  const order = optionalNumberArg(args, context, start + 1, ASCENDING);
  return typeof order === "number" ? { table: key, order, blankRows: blankRowsArg(args, context, start) } : order;
}

const uniqueHandler: FunctionHandler = (args, context) => {
  const table = tableArg(args, context, 0);
  const tableError = soleErrorOf(table);
  if (tableError) return tableError;
  const flags = allRead([booleanArg(args, context, 1), booleanArg(args, context, 2)]);
  if (!Array.isArray(flags)) return flags;
  const [byColumn = false, exactlyOnce = false] = flags;
  return uniqueTable(table, byColumn, exactlyOnce);
};

const sequenceHandler: FunctionHandler = (args, context) => {
  // Each argument left empty is 1, rows included: SEQUENCE(,3) is one row of three.
  const numbers = allRead([
    optionalNumberArg(args, context, 0, 1),
    optionalNumberArg(args, context, 1, 1),
    optionalNumberArg(args, context, 2, 1),
    optionalNumberArg(args, context, 3, 1),
  ]);
  if (!Array.isArray(numbers)) return numbers;
  const [rows = 1, columns = 1, start = 1, step = 1] = numbers;
  return sequence(snappedToWhole(rows), snappedToWhole(columns), start, step);
};

/** TRANSPOSE(array): a range too large for the sheet once turned, as the cell's whole formula, is
 *  #SPILL! unbuilt. */
const transposeHandler: FunctionHandler = (args, context) =>
  refusesRangeAnswer(requiredArg(context, args, 0), context, transposedShape) ? SPILL_ERROR : transpose(tableArg(args, context, 0));

/** A num of CHOOSEROWS / CHOOSECOLS: one number, or a one-row or one-column array of them, each picked
 *  in reading order (`CHOOSECOLS(A1:C1,{-1,1})` is the last column, then the first); a table of
 *  several rows and columns is #VALUE!, as in Excel. */
function picksArg(args: string[], context: FunctionContext, index: number): Read<number[]> {
  const cells = numberCellsArg(args, context, index);
  return cells.length > 1 && (cells[0]?.length ?? 0) > 1 ? VALUE_ERROR : allRead(cells.flat());
}

/** CHOOSEROWS / CHOOSECOLS(array, num1, …). */
const chooseHandler =
  (choose: (table: CellArray, picks: number[]) => Read<CellArray>): FunctionHandler =>
  (args, context) => {
    const table = tableArg(args, context, 0);
    const picks = allRead(args.slice(1).map((_, offset) => picksArg(args, context, offset + 1)));
    return Array.isArray(picks) ? choose(table, picks.flat()) : picks;
  };

/** How a table function reads its table arguments: HSTACK and TAKE pass a call's blank elements on, as
 *  Excel records (`COUNT(TAKE(EXPAND({2;1},3,1,),3))` is 2); the others read them as 0. */
type TableArgReading = (args: string[], context: FunctionContext, index: number) => CellArray;

/** VSTACK / HSTACK(array1, …): an argument that is one error value is the answer (stackScalarError.ts). */
const stackHandler =
  (stack: (tables: CellArray[]) => CellArray, readTable: TableArgReading = placedTableArg): FunctionHandler =>
  (args, context) => {
    const tables = args.map((_, index) => readTable(args, context, index));
    const oneValueError = stackScalarError(tables.map((table, index) => ({ table, oneValue: isOneValueArgument(args[index] ?? "") })));
    return oneValueError ?? stack(tables);
  };

/** TAKE / DROP(array, rows, [columns]). */
const sliceHandler =
  (
    slice: (table: CellArray, rows: number | undefined, columns: number | undefined) => Read<CellArray>,
    readTable: TableArgReading = tableArg,
  ): FunctionHandler =>
  (args, context) => {
    const table = readTable(args, context, 0);
    const [rows, columns] = [optionalCountArg(args, context, 1), optionalCountArg(args, context, 2)];
    if (isSpreadsheetErrorValue(rows)) return rows;
    if (isSpreadsheetErrorValue(columns)) return columns;
    return slice(table, rows, columns);
  };

/** The bounds of the one reference an argument names, written or reached through a choosing call, or null. */
function namedBounds(arg: string, context: FunctionContext): RangeBounds | null {
  const named = referenceNamedBy(arg, context) ?? arg.trim();
  return isSoleReference(named) && !isUnion(named) ? referenceBounds(named) : null;
}

/** TAKE / DROP of one reference, each count one value: the reference of the rectangle kept, as Excel
 *  answers a reference there (ISREF is TRUE, COUNTA skips its blank cells); null for any other call. */
const slicedReference =
  (kind: SliceKind) =>
  (args: string[], context: FunctionContext): string | null => {
    if (args.length < 2 || args.length > 3 || args.slice(1).some((arg) => answersTable(arg.trim()))) return null;
    const bounds = namedBounds(args[0] ?? "", context);
    if (bounds === null) return null;
    const [rows, columns] = [optionalCountArg(args, context, 1), optionalCountArg(args, context, 2)];
    if (isSpreadsheetErrorValue(rows) || isSpreadsheetErrorValue(columns)) return null;
    const kept = slicedBounds(bounds, kind, { rows, columns });
    return kept === null ? null : referenceText(kept);
  };

interface ArrayFunction {
  name: string;
  handler: FunctionHandler;
  minArgs: number;
  maxArgs: number;
  description: string;
  examples: string[];
  category: string;
  asksSpillRoom?: boolean;
  chosenArgument?: (args: string[], context: FunctionContext) => string | null;
  readsArgumentWhenNeeded?: (args: string[], context: FunctionContext) => boolean | undefined;
}

const LOOKUP = "Lookup & Reference";

const ARRAY_FUNCTIONS: ArrayFunction[] = [
  {
    name: "FILTER",
    handler: filterHandler,
    readsArgumentWhenNeeded: filterReadsIfEmpty,
    minArgs: FILTER_LEAST_ARGUMENTS,
    maxArgs: FILTER_MOST_ARGUMENTS,
    description:
      "Keeps the rows of a range whose include value is TRUE (or a number other than 0), or its columns when include is a row; if_empty, or #CALC!, when none is kept; spills",
    examples: ["FILTER(A2:C20, B2:B20 > 100)", 'FILTER(A2:C20, (B2:B20 = "East") * (C2:C20 > 5), "none")'],
    category: LOOKUP,
  },
  {
    name: "SORT",
    handler: sortHandler,
    minArgs: 1,
    maxArgs: 4,
    description: "Sorts a range by one of its columns (or rows), ascending (1) or descending (-1), a blank cell last; spills",
    examples: ["SORT(A2:C20)", "SORT(A2:C20, 3, -1)"],
    category: LOOKUP,
    asksSpillRoom: true,
  },
  {
    name: "SORTBY",
    handler: sortByHandler,
    minArgs: 2,
    maxArgs: MAX_ARGS,
    description: "Sorts a range by other ranges of the same height, each ascending (1) or descending (-1), a blank key cell last; spills",
    examples: ["SORTBY(A2:B20, C2:C20, -1)"],
    category: LOOKUP,
  },
  {
    name: "UNIQUE",
    handler: uniqueHandler,
    minArgs: 1,
    maxArgs: 3,
    description: "Returns the distinct rows (or columns) of a range, or those that occur exactly once; spills",
    examples: ["UNIQUE(A2:A100)", "UNIQUE(A2:B100, FALSE, TRUE)"],
    category: LOOKUP,
  },
  {
    name: "SEQUENCE",
    handler: sequenceHandler,
    minArgs: 1,
    maxArgs: 4,
    description: "Returns rows × columns of numbers from start, step apart; spills",
    examples: ["SEQUENCE(10)", "SEQUENCE(3, 4, 0, 5)"],
    category: "Mathematical",
  },
  {
    name: "TRANSPOSE",
    handler: transposeHandler,
    minArgs: 1,
    maxArgs: 1,
    description: "Turns a range's rows into columns; spills",
    examples: ["TRANSPOSE(A1:C2)"],
    category: LOOKUP,
    asksSpillRoom: true,
  },
  {
    name: "CHOOSECOLS",
    handler: chooseHandler(chooseColumns),
    minArgs: 2,
    maxArgs: MAX_ARGS,
    description: "Returns the given columns of a range (negative counts from the end); spills",
    examples: ["CHOOSECOLS(A2:E20, 1, 3)"],
    category: LOOKUP,
  },
  {
    name: "CHOOSEROWS",
    handler: chooseHandler(chooseRows),
    minArgs: 2,
    maxArgs: MAX_ARGS,
    description: "Returns the given rows of a range (negative counts from the end); spills",
    examples: ["CHOOSEROWS(A2:E20, 1, -1)"],
    category: LOOKUP,
  },
  {
    name: "HSTACK",
    handler: stackHandler(stackHorizontally, placedTableArgKeepingBlanks),
    minArgs: 1,
    maxArgs: MAX_ARGS,
    description: "Puts ranges side by side, a shorter one filled with #N/A; spills",
    examples: ["HSTACK(A2:A10, C2:C10)"],
    category: LOOKUP,
  },
  {
    name: "VSTACK",
    handler: stackHandler(stackVertically),
    minArgs: 1,
    maxArgs: MAX_ARGS,
    description: "Puts ranges one under another, a narrower one filled with #N/A; spills",
    examples: ["VSTACK(A2:C5, A10:C12)"],
    category: LOOKUP,
  },
  {
    name: "TAKE",
    handler: sliceHandler(takeFrom, withRangeBlanks(tableArgKeepingBlanks, asCellRange)),
    chosenArgument: slicedReference("take"),
    minArgs: 2,
    maxArgs: 3,
    description: "Returns the first (or, negative, the last) rows and columns of a range; spills",
    examples: ["TAKE(A2:C20, 5)", "TAKE(A2:C20, -3, 2)"],
    category: LOOKUP,
  },
  {
    name: "ARRAY_CONSTRAIN",
    handler: sliceHandler(constrainTo),
    minArgs: 3,
    maxArgs: 3,
    description: "Returns the first num_rows rows and num_cols columns of a range (Google Sheets); spills",
    examples: ["ARRAY_CONSTRAIN(A1:C10, 2, 3)", "ARRAY_CONSTRAIN(SORT(A1:F100, 1, TRUE), 10, 6)"],
    category: LOOKUP,
  },
  {
    name: "DROP",
    handler: sliceHandler(dropFrom, withRangeBlanks(tableArg, asCellRange)),
    chosenArgument: slicedReference("drop"),
    minArgs: 2,
    maxArgs: 3,
    description: "Returns a range without its first (or, negative, its last) rows and columns; spills",
    examples: ["DROP(A1:C20, 1)"],
    category: LOOKUP,
  },
];

ARRAY_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, spills: true }));
