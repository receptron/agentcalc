/**
 * VALUECOUNTS, DESCRIBE, CORRMATRIX and COVMATRIX: not Excel functions; they compute what pandas'
 * `value_counts()`, `describe()`, `corr()` and `cov()` do, the first look an analyst takes at a table.
 * The rules live in table-profile-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { correlationMatrix, covarianceMatrix, describeColumns, firstError, keptCellsOf, valueCounts, type ProfileColumn } from "./table-profile-math";
import { cellAt, cellsPast, type SparseGrid } from "../sparseCells";
import { isSparse, storedColumns } from "./cellBlock";
import { isTooLargeToLayOut } from "./completeRows";
import { oversizedCells } from "./pairSides";
import { correlationMethodArg } from "./correlation-tests";
import { booleanArg, cellGrid, cellGridUnlessOversized, isLeftOut, type Read } from "./table-args";
import { DESCRIBE_INCLUDES, describeIncluded, type DescribeInclude } from "./table-describe-math";

interface Columns {
  columns: ProfileColumn[];
  headers?: CellValue[];
}

/** A laid-out table's columns, its first row taken as their headers when `hasHeader`. */
function laidOutColumns(grid: CellArray, hasHeader: boolean): Columns {
  const width = grid.reduce((widest, row) => Math.max(widest, row.length), 0);
  const body = hasHeader ? grid.slice(1) : grid;
  const columns = Array.from({ length: width }, (_, column) => body.map((row) => row[column] ?? ""));
  return hasHeader ? { columns, headers: Array.from({ length: width }, (_, column) => grid[0]?.[column] ?? "") } : { columns };
}

/** A stored table's columns, each as its stored cells, its first row taken as their headers when `hasHeader`. */
function storedTableColumns(block: SparseGrid, hasHeader: boolean): Columns {
  const columns = storedColumns(block);
  return hasHeader ? { columns: columns.map((column) => cellsPast(column, 1)), headers: columns.map((column) => cellAt(column)(0)) } : { columns };
}

/** The table's columns, its first row taken as their headers when `has_header` (at headerAt) is TRUE. */
function columnsArg(args: string[], context: FunctionContext, headerAt: number): Read<Columns> {
  const hasHeader = booleanArg(args, context, headerAt, false);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const block = cellGridUnlessOversized(args, context, 0);
  return isSparse(block) ? storedTableColumns(block, hasHeader) : laidOutColumns(block, hasHeader);
}

/** The pairwise matrix, or past its first error cell #NUM!, the cap's answer, for a stored table too wide for it. */
function pairwiseOrCap(table: Columns, matrix: () => CellArray | SpreadsheetError): CellArray | SpreadsheetError {
  if (!matrixTooLarge(table)) return matrix();
  return firstError(table.columns.flatMap(keptCellsOf)) ?? (table.headers ? firstError(table.headers) : undefined) ?? NUM_ERROR;
}

/** A table too large to lay out whose matrix, a row and a column per column, could not be laid out either. */
const matrixTooLarge = ({ columns }: Columns): boolean =>
  columns.some((column) => !Array.isArray(column)) && isTooLargeToLayOut(columns.length, columns.length);

// VALUECOUNTS(values, [normalize])
const valueCountsHandler: FunctionHandler = (args, context) => {
  const normalize = booleanArg(args, context, 1, false);
  if (isSpreadsheetErrorValue(normalize)) return normalize;
  const stored = oversizedCells(requiredArg(context, args, 0), context);
  return valueCounts(stored ? stored.values : cellGrid(args, context, 0).flat(), normalize);
};

/** DESCRIBE's include, read without regard to case; undefined when left out. */
function includeArg(args: string[], context: FunctionContext, at: number): Read<DescribeInclude> | undefined {
  if (isLeftOut(args, at)) return undefined;
  const value = context.evaluateFormula(requiredArg(context, args, at));
  if (isSpreadsheetErrorValue(value)) return value;
  const include = typeof value === "string" ? DESCRIBE_INCLUDES.find((name) => name === value.toLowerCase()) : undefined;
  return include ?? VALUE_ERROR;
}

// DESCRIBE(range, [has_header], [include])
const describeHandler: FunctionHandler = (args, context) => {
  const include = includeArg(args, context, 2);
  if (isSpreadsheetErrorValue(include)) return include;
  const table = columnsArg(args, context, 1);
  if (isSpreadsheetErrorValue(table)) return table;
  // Every summary reads only a column's filled cells, in order, so a stored column's kept cells stand for it.
  const columns = table.columns.map(keptCellsOf);
  return include === undefined ? describeColumns(columns, table.headers) : describeIncluded(columns, include, table.headers);
};

// CORRMATRIX(range, [method], [has_header])
const corrMatrixHandler: FunctionHandler = (args, context): CellArray | SpreadsheetError => {
  const method = correlationMethodArg(args, context, 1);
  if (isSpreadsheetErrorValue(method)) return method;
  const table = columnsArg(args, context, 2);
  if (isSpreadsheetErrorValue(table)) return table;
  return pairwiseOrCap(table, () => correlationMatrix(table.columns, method, table.headers));
};

// COVMATRIX(range, [sample], [has_header])
const covMatrixHandler: FunctionHandler = (args, context): CellArray | SpreadsheetError => {
  const sample = booleanArg(args, context, 1, true);
  if (isSpreadsheetErrorValue(sample)) return sample;
  const table = columnsArg(args, context, 2);
  if (isSpreadsheetErrorValue(table)) return table;
  return pairwiseOrCap(table, () => covarianceMatrix(table.columns, sample, table.headers));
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
    maxArgs: 3,
    description:
      'Count, mean, std, min, quartiles and max of each column\'s numbers, as pandas\' describe; include "object" describes the text columns by count, unique, top and freq, "number" the number columns, "all" both; headers from the first row when has_header is TRUE; spills (not an Excel function)',
    examples: ["DESCRIBE(A1:D100, TRUE)", 'DESCRIBE(A1:D100, TRUE, "all")'],
  },
  {
    name: "CORRMATRIX",
    handler: corrMatrixHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      'The correlation of every pair of columns over the rows where both hold a number, "pearson" (the default), "spearman" or "kendall", as pandas\' corr; headers from the first row when has_header is TRUE; spills (not an Excel function)',
    examples: ["CORRMATRIX(B2:E100)", 'CORRMATRIX(B1:E100, "spearman", TRUE)', 'CORRMATRIX(B2:E100, "kendall")'],
  },
  {
    name: "COVMATRIX",
    handler: covMatrixHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      "The covariance of every pair of columns over the rows where both hold a number, divided by n - 1 (sample, the default, as COVARIANCE.S) or by n when sample is FALSE (as COVARIANCE.P), as pandas' cov; headers from the first row when has_header is TRUE; spills (not an Excel function)",
    examples: ["COVMATRIX(B2:E100)", "COVMATRIX(B1:E100, FALSE, TRUE)", "MMULT(MMULT(TRANSPOSE(H2:H5), COVMATRIX(B2:E100)), H2:H5)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
