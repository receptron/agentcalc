/**
 * VALUECOUNTS, DESCRIBE and CORRMATRIX: not Excel functions; they compute what pandas'
 * `value_counts()`, `describe()` and `corr()` do, the first look an analyst takes at a table.
 * The rules live in table-profile-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { isSoleReference } from "../spillCandidate";
import type { CellArray, CellValue } from "../types";
import { correlationMatrix, describeColumns, valueCounts, type CorrelationMethod } from "./table-profile-math";
import { booleanArg, isLeftOut, tableArg, type Read } from "./table-args";

const METHODS: readonly CorrelationMethod[] = ["pearson", "spearman"];

/** A table argument's cells, a reference's blank cells as empty text rather than 0. */
function cellGrid(args: string[], context: FunctionContext, index: number): CellArray {
  const arg = requiredArg(context, args, index).trim();
  return isSoleReference(arg) && context.getRangeGrid ? context.getRangeGrid(arg) : tableArg(args, context, index);
}

interface Columns {
  columns: CellValue[][];
  headers?: CellValue[];
}

/** The table's columns, its first row taken as their headers when `has_header` (at headerAt) is TRUE. */
function columnsArg(args: string[], context: FunctionContext, headerAt: number): Read<Columns> {
  const hasHeader = booleanArg(args, context, headerAt, false);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const grid = cellGrid(args, context, 0);
  const width = grid.reduce((widest, row) => Math.max(widest, row.length), 0);
  const body = hasHeader ? grid.slice(1) : grid;
  const columns = Array.from({ length: width }, (_, column) => body.map((row) => row[column] ?? ""));
  return hasHeader ? { columns, headers: Array.from({ length: width }, (_, column) => grid[0]?.[column] ?? "") } : { columns };
}

/** CORRMATRIX's method: "pearson" (the default) or "spearman", in any case; anything else #VALUE!. */
function methodArg(args: string[], context: FunctionContext): Read<CorrelationMethod> {
  if (isLeftOut(args, 1)) return "pearson";
  const value = context.evaluateFormula(requiredArg(context, args, 1));
  if (isSpreadsheetErrorValue(value)) return value;
  const method = typeof value === "string" ? METHODS.find((name) => name === value.toLowerCase()) : undefined;
  return method ?? VALUE_ERROR;
}

// VALUECOUNTS(values, [normalize])
const valueCountsHandler: FunctionHandler = (args, context) => {
  const normalize = booleanArg(args, context, 1, false);
  return isSpreadsheetErrorValue(normalize) ? normalize : valueCounts(cellGrid(args, context, 0).flat(), normalize);
};

// DESCRIBE(range, [has_header])
const describeHandler: FunctionHandler = (args, context) => {
  const table = columnsArg(args, context, 1);
  return isSpreadsheetErrorValue(table) ? table : describeColumns(table.columns, table.headers);
};

// CORRMATRIX(range, [method], [has_header])
const corrMatrixHandler: FunctionHandler = (args, context): CellArray | SpreadsheetError => {
  const method = methodArg(args, context);
  if (isSpreadsheetErrorValue(method)) return method;
  const table = columnsArg(args, context, 2);
  return isSpreadsheetErrorValue(table) ? table : correlationMatrix(table.columns, method, table.headers);
};

[
  {
    name: "VALUECOUNTS",
    handler: valueCountsHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Each distinct value and how often it occurs (its share when normalize is TRUE), most frequent first, as pandas' value_counts; blanks left out; spills (not an Excel function)",
    examples: ["VALUECOUNTS(B2:B100)", "VALUECOUNTS(B2:B100, TRUE)"],
  },
  {
    name: "DESCRIBE",
    handler: describeHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Count, mean, std, min, quartiles and max of each column's numbers, as pandas' describe; headers from the first row when has_header is TRUE; spills (not an Excel function)",
    examples: ["DESCRIBE(A1:D100, TRUE)"],
  },
  {
    name: "CORRMATRIX",
    handler: corrMatrixHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      'The correlation of every pair of columns over the rows where both hold a number, "pearson" (the default) or "spearman", as pandas\' corr; headers from the first row when has_header is TRUE; spills (not an Excel function)',
    examples: ["CORRMATRIX(B2:E100)", 'CORRMATRIX(B1:E100, "spearman", TRUE)'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
