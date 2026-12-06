/**
 * The functions that answer a table and spill it: FILTER, SORT, SORTBY, UNIQUE, SEQUENCE, TRANSPOSE,
 * CHOOSECOLS, CHOOSEROWS, HSTACK, VSTACK, TAKE and DROP. A table argument is a range (each cell
 * as `=A1` reads it, a blank as 0), a call that answers a table, or a single value as a 1×1 table.
 * The rules live in array-functions-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { CALC_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellArray, FormulaValue } from "../types";
import { allRead, booleanArg, numberArg, optionalCountArg, optionalNumberArg, optionalNumbersArg, placedTableArg, tableArg, type Read } from "./table-args";
import {
  chooseColumns,
  filterTable,
  chooseRows,
  dropFrom,
  sequence,
  sortTable,
  sortTableBy,
  stackHorizontally,
  stackVertically,
  takeFrom,
  constrainTo,
  transpose,
  uniqueTable,
  type ByArray,
} from "./array-functions-math";
import { snappedToWhole } from "../digitCount";

const MAX_ARGS = 255;
const ASCENDING = 1;

/** FILTER(array, include, [if_empty]): if_empty is read only when nothing is kept. */
const filterHandler: FunctionHandler = (args, context) => {
  const kept = filterTable(tableArg(args, context, 0), tableArg(args, context, 1));
  if (kept !== null) return kept;
  return (args[2]?.trim() ?? "") === "" ? CALC_ERROR : ifEmptyAnswer(tableArg(args, context, 2));
};

/** if_empty as FILTER answers it: one value as that value, not a one-element array (`TYPE` reads 2 for "x"). */
function ifEmptyAnswer(ifEmpty: CellArray): FormulaValue {
  const [only] = ifEmpty.length === 1 && ifEmpty[0]?.length === 1 ? ifEmpty[0] : [];
  return only ?? ifEmpty;
}

/** SORT(array, [sort_index], [sort_order], [by_col]): an index or order may be a list, one a key. */
const sortHandler: FunctionHandler = (args, context) => {
  const table = tableArg(args, context, 0);
  const lists = allRead([optionalNumbersArg(args, context, 1, 1), optionalNumbersArg(args, context, 2, ASCENDING)]);
  if (!Array.isArray(lists)) return lists;
  const byColumn = booleanArg(args, context, 3);
  if (typeof byColumn !== "boolean") return byColumn;
  const [indexes = [1], orders = [ASCENDING]] = lists;
  return sortTable(table, indexes, orders, byColumn);
};

/** SORTBY(array, by_array1, [order1], by_array2, [order2], …). */
const sortByHandler: FunctionHandler = (args, context) => {
  const table = tableArg(args, context, 0);
  const pairStarts = Array.from({ length: Math.ceil((args.length - 1) / 2) }, (_, pair) => 1 + pair * 2);
  const keys = pairStarts.map((start): Read<ByArray> => {
    const key = tableArg(args, context, start);
    const order = optionalNumberArg(args, context, start + 1, ASCENDING);
    return typeof order === "number" ? { table: key, order } : order;
  });
  const read = allRead(keys);
  return Array.isArray(read) ? sortTableBy(table, read) : read;
};

const uniqueHandler: FunctionHandler = (args, context) => {
  const table = tableArg(args, context, 0);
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

const transposeHandler: FunctionHandler = (args, context) => {
  return transpose(tableArg(args, context, 0));
};

/** CHOOSEROWS / CHOOSECOLS(array, num1, …). */
const chooseHandler =
  (choose: (table: CellArray, picks: number[]) => Read<CellArray>): FunctionHandler =>
  (args, context) => {
    const table = tableArg(args, context, 0);
    const picks = allRead(args.slice(1).map((_, offset) => numberArg(args, context, offset + 1)));
    return Array.isArray(picks) ? choose(table, picks) : picks;
  };

const stackHandler =
  (stack: (tables: CellArray[]) => CellArray): FunctionHandler =>
  (args, context) =>
    stack(args.map((_, index) => placedTableArg(args, context, index)));

/** TAKE / DROP(array, rows, [columns]). */
const sliceHandler =
  (slice: (table: CellArray, rows: number | undefined, columns: number | undefined) => Read<CellArray>): FunctionHandler =>
  (args, context) => {
    const table = tableArg(args, context, 0);
    const [rows, columns] = [optionalCountArg(args, context, 1), optionalCountArg(args, context, 2)];
    if (isSpreadsheetErrorValue(rows)) return rows;
    if (isSpreadsheetErrorValue(columns)) return columns;
    return slice(table, rows, columns);
  };

interface ArrayFunction {
  name: string;
  handler: FunctionHandler;
  minArgs: number;
  maxArgs: number;
  description: string;
  examples: string[];
  category: string;
}

const LOOKUP = "Lookup & Reference";

const ARRAY_FUNCTIONS: ArrayFunction[] = [
  {
    name: "FILTER",
    handler: filterHandler,
    minArgs: 2,
    maxArgs: 3,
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
    description: "Sorts a range by one of its columns (or rows), ascending (1) or descending (-1); spills",
    examples: ["SORT(A2:C20)", "SORT(A2:C20, 3, -1)"],
    category: LOOKUP,
  },
  {
    name: "SORTBY",
    handler: sortByHandler,
    minArgs: 2,
    maxArgs: MAX_ARGS,
    description: "Sorts a range by other ranges of the same height, each ascending (1) or descending (-1); spills",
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
    handler: stackHandler(stackHorizontally),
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
    handler: sliceHandler(takeFrom),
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
    handler: sliceHandler(dropFrom),
    minArgs: 2,
    maxArgs: 3,
    description: "Returns a range without its first (or, negative, its last) rows and columns; spills",
    examples: ["DROP(A1:C20, 1)"],
    category: LOOKUP,
  },
];

ARRAY_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, spills: true }));
