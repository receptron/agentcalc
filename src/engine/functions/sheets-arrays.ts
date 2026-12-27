/**
 * SORTN, FLATTEN, COUNTUNIQUE and COUNTUNIQUEIFS, from Google Sheets. The rules live
 * in sheets-arrays-math.ts; an error in an argument is the answer, except a COUNTUNIQUEIFS
 * criterion, which is read as COUNTIFS reads it (an error there matches the cells holding it).
 */

import { answersTable, blankAwareRangeReader, functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { isSoleRangeReference, isSoleReference } from "../spillCandidate";
import type { CellArray, CellValue } from "../types";
import { countUnique, everyColumnAscending, flattened, sortN, TIES, type SortnKey } from "./sheets-arrays-math";
import { matchedFilledValues } from "./statistical-analysis";
import { allRead, booleanArg, cellGrid, numberArg, optionalNumberArg, referenceSize, tableArg, type Read } from "./table-args";
import { oversizedCells } from "./pairSides";
import { isTooLargeToLayOut } from "./completeRows";
import { PAIRED_PLACES } from "../requiredPlace";

const LOOKUP = "Lookup & Reference";
const STATISTICAL = "Statistical";
const MAX_ARGS = 255;
// SORTN's sort_column / is_ascending pairs start after range, n and display_ties_mode.
const FIRST_SORT_COLUMN = 3;

// Any reference is a sort range, a single cell too: only a plain number names a column.
const isSortRange = (arg: string): boolean => answersTable(arg) || isSoleReference(arg);
const widthOf = (table: CellArray): number => table.reduce((widest, row) => Math.max(widest, row.length), 0);

/** One SORTN key: a column index in the range, or a column as tall as it; anything else is #VALUE!. */
function sortnKey(args: string[], context: FunctionContext, index: number, rows: CellArray): Read<SortnKey> {
  const ascending = booleanArg(args, context, index + 1, true);
  if (isSpreadsheetErrorValue(ascending)) return ascending;
  if (isSortRange(requiredArg(context, args, index).trim())) {
    const column = cellGrid(args, context, index);
    return widthOf(column) === 1 && column.length === rows.length ? { values: column.map((row) => row[0] ?? ""), ascending } : VALUE_ERROR;
  }
  const position = numberArg(args, context, index);
  if (isSpreadsheetErrorValue(position)) return position;
  const column = Math.trunc(position);
  return column >= 1 && column <= widthOf(rows) ? { values: rows.map((row) => row[column - 1] ?? ""), ascending } : VALUE_ERROR;
}

/** The sort keys from FIRST_SORT_COLUMN on, or every column ascending when none is given. */
function sortnKeys(args: string[], context: FunctionContext, rows: CellArray): Read<SortnKey[]> {
  const starts = Array.from({ length: Math.ceil((args.length - FIRST_SORT_COLUMN) / 2) }, (_, pair) => FIRST_SORT_COLUMN + pair * 2);
  return starts.length === 0 ? everyColumnAscending(rows) : allRead(starts.map((start) => sortnKey(args, context, start, rows)));
}

// SORTN(range, [n], [display_ties_mode], [sort_column1, is_ascending1], …)
const sortnHandler: FunctionHandler = (args, context) => {
  const rows = cellGrid(args, context, 0);
  const numbers = allRead([optionalNumberArg(args, context, 1, 1), optionalNumberArg(args, context, 2, TIES.FIRST_N)]);
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  const keys = sortnKeys(args, context, rows);
  if (isSpreadsheetErrorValue(keys)) return keys;
  const [n = 1, ties = TIES.FIRST_N] = numbers;
  return sortN(rows, n, ties, keys);
};

// FLATTEN(range1, [range2, …])
const flattenHandler: FunctionHandler = (args, context) => flattened(args.map((_arg, index) => cellGrid(args, context, index)));

/** The cells one COUNTUNIQUE argument stands for, a blank one as empty text. */
function uniqueCells(args: string[], context: FunctionContext, index: number): readonly CellValue[] {
  const arg = requiredArg(context, args, index).trim();
  const stored = oversizedCells(arg, context);
  if (stored) return stored.values;
  if (isSoleRangeReference(arg)) return blankAwareRangeReader(context)(arg);
  if (answersTable(arg)) return tableArg(args, context, index).flat();
  return context.isBlankReference?.(arg) ? [""] : [context.evaluateFormula(arg)];
}

// COUNTUNIQUE(value1, [value2, …])
const countUniqueHandler: FunctionHandler = (args, context) => countUnique(args.flatMap((_arg, index) => uniqueCells(args, context, index)));

/** Google requires the count range and every criteria range to share rows and columns, not just their cell count. */
function rangesShareShape(args: string[], context: FunctionContext): boolean {
  const rangeIndexes = args.flatMap((_arg, index) => (index === 0 || index % 2 === 1 ? [index] : []));
  const shapes = rangeIndexes.map((index) => rangeShape(args, context, index));
  return shapes.every((shape) => shape === shapes[0]);
}

/** A range argument's rows and columns, those of a reference too large to lay out as written. */
function rangeShape(args: string[], context: FunctionContext, index: number): string {
  const size = referenceSize(requiredArg(context, args, index).trim());
  if (size && isTooLargeToLayOut(size.rows, size.columns)) return `${String(size.rows)}x${String(size.columns)}`;
  const table = tableArg(args, context, index);
  return `${String(table.length)}x${String(widthOf(table))}`;
}

// COUNTUNIQUEIFS(range, criteria_range1, criterion1, …)
const countUniqueIfsHandler: FunctionHandler = (args, context) => {
  if (!rangesShareShape(args, context)) return VALUE_ERROR;
  // A blank cell counts for no value, so the blank cells past the sheet need not be listed.
  const values = matchedFilledValues(args, context);
  return isSpreadsheetErrorValue(values) ? values : countUnique(values);
};

[
  {
    name: "SORTN",
    handler: sortnHandler,
    minArgs: 1,
    maxArgs: MAX_ARGS,
    description:
      "The first n rows of a range after sorting (by every column when no sort_column is given); display_ties_mode 0 the first n, 1 with rows tied with the nth, 2 without duplicates, 3 every row of the first n distinct keys",
    examples: ["SORTN(A2:C20, 5, 0, 2, FALSE)"],
    category: LOOKUP,
    spills: true,
  },
  {
    name: "FLATTEN",
    handler: flattenHandler,
    minArgs: 1,
    maxArgs: MAX_ARGS,
    description: "Every cell of the ranges given, row by row, in one column, blank cells kept",
    examples: ["FLATTEN(A1:C3)", "FLATTEN(A1:A5, C1:C5)"],
    category: LOOKUP,
    spills: true,
  },
  {
    name: "COUNTUNIQUE",
    handler: countUniqueHandler,
    minArgs: 1,
    maxArgs: MAX_ARGS,
    description: "How many distinct values the arguments hold, blank cells left out and text compared without regard to case",
    examples: ["COUNTUNIQUE(A2:A100)", "COUNTUNIQUE(1, 1, 2, A2, B6:B9)"],
    category: STATISTICAL,
  },
  {
    name: "COUNTUNIQUEIFS",
    handler: countUniqueIfsHandler,
    minArgs: 3,
    maxArgs: MAX_ARGS,
    groupSize: PAIRED_PLACES,
    description: "How many distinct values range holds in the rows meeting every criterion, the criteria read as COUNTIFS reads them",
    examples: ['COUNTUNIQUEIFS(B2:B100, A2:A100, "East", C2:C100, ">10")'],
    category: STATISTICAL,
  },
].forEach((definition) => functionRegistry.register(definition));
