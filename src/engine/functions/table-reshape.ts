/**
 * DROPDUPLICATES, DUPLICATED, DROPNA, MELT and EXPLODE: not Excel functions; they compute what pandas'
 * `drop_duplicates`, `duplicated`, `dropna`, `melt` and `explode` do to a table. The rules live in table-reshape-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { fitsInSheet } from "../cellArray";
import { NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { booleanArg, cellGrid, isLeftOut, tableArg, type Read } from "./table-args";
import { naFailureAsMissing } from "./naFailureAsMissing";
import {
  duplicatedFlags,
  exploded,
  explodedItems,
  isKeepChoice,
  isMissingHow,
  melted,
  withoutDuplicates,
  withoutMissing,
  type KeepChoice,
  type MissingHow,
} from "./table-reshape-math";
import { delimitersArg } from "./text-characters";
import { pieces, refusesDelimiters } from "./text-split-math";

const widthOf = (table: CellArray): number => table.reduce((widest, row) => Math.max(widest, row.length), 0);
const allColumns = (width: number): number[] => Array.from({ length: width }, (_, column) => column);
const isWholeIn = (value: CellValue, low: number, high: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= low && value <= high;

/** The columns of DROPDUPLICATES, DUPLICATED and DROPNA: every column when left out, else 1-based column numbers within the table. */
function subsetArg(args: string[], context: FunctionContext, width: number): Read<number[]> {
  if (isLeftOut(args, 1)) return allColumns(width);
  const picks = tableArg(args, context, 1).flat();
  const failed = picks.find(isSpreadsheetErrorValue);
  if (failed && isSpreadsheetErrorValue(failed)) return failed;
  return picks.every((pick) => isWholeIn(pick, 1, width)) ? picks.map((pick) => Number(pick) - 1) : VALUE_ERROR;
}

/** The keep of DROPDUPLICATES and DUPLICATED: "first" (the default), "last", or "none" / FALSE, pandas' keep=False. */
function keepArg(args: string[], context: FunctionContext): Read<KeepChoice> {
  if (isLeftOut(args, 2)) return "first";
  const value = context.evaluateFormula(requiredArg(context, args, 2));
  if (isSpreadsheetErrorValue(value)) return value;
  if (value === false) return "none";
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return isKeepChoice(name) ? name : VALUE_ERROR;
}

/** A table without the rows `drop` leaves out, the first row kept above them when it is a header; no row
 *  left is the header alone. */
function withHeaderKept(grid: CellArray, hasHeader: boolean, drop: (rows: CellArray) => CellArray | SpreadsheetError): CellArray | SpreadsheetError {
  const kept = drop(hasHeader ? grid.slice(1) : grid);
  if (!hasHeader) return kept;
  return isSpreadsheetErrorValue(kept) ? [grid[0] ?? []] : [grid[0] ?? [], ...kept];
}

// DROPDUPLICATES(table, [columns], [keep], [has_header])
const dropDuplicatesHandler: FunctionHandler = (args, context) => {
  const grid = cellGrid(args, context, 0);
  const columns = subsetArg(args, context, widthOf(grid));
  const keep = keepArg(args, context);
  const hasHeader = booleanArg(args, context, 3, false);
  if (isSpreadsheetErrorValue(columns) || isSpreadsheetErrorValue(keep) || isSpreadsheetErrorValue(hasHeader))
    return [columns, keep, hasHeader].find(isSpreadsheetErrorValue) ?? VALUE_ERROR;
  return withHeaderKept(grid, hasHeader, (rows) => withoutDuplicates(rows, columns, keep));
};

// DUPLICATED(table, [columns], [keep]): a column of TRUE / FALSE, one per row.
const duplicatedHandler: FunctionHandler = (args, context) => {
  const grid = cellGrid(args, context, 0);
  const columns = subsetArg(args, context, widthOf(grid));
  const keep = keepArg(args, context);
  if (isSpreadsheetErrorValue(columns) || isSpreadsheetErrorValue(keep)) return isSpreadsheetErrorValue(columns) ? columns : keep;
  return duplicatedFlags(grid, columns, keep).map((flag) => [flag]);
};

/** DROPNA's how: "any" (the default) or "all", in any case. */
function howArg(args: string[], context: FunctionContext): Read<MissingHow> {
  if (isLeftOut(args, 2)) return "any";
  const value = context.evaluateFormula(requiredArg(context, args, 2));
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return isMissingHow(name) ? name : VALUE_ERROR;
}

// DROPNA(table, [columns], [how], [has_header])
const dropnaHandler: FunctionHandler = (args, context) => {
  const grid = naFailureAsMissing(() => cellGrid(args, context, 0));
  const columns = subsetArg(args, context, widthOf(grid));
  const how = howArg(args, context);
  const hasHeader = booleanArg(args, context, 3, false);
  if (isSpreadsheetErrorValue(columns) || isSpreadsheetErrorValue(how) || isSpreadsheetErrorValue(hasHeader))
    return [columns, how, hasHeader].find(isSpreadsheetErrorValue) ?? VALUE_ERROR;
  return withHeaderKept(grid, hasHeader, (rows) => withoutMissing(rows, columns, how));
};

/** MELT's id columns: a count of leading columns, or one header or a list of them. */
function idColumnsArg(args: string[], context: FunctionContext, header: readonly CellValue[]): Read<number[]> {
  const picks = tableArg(args, context, 1).flat();
  const failed = picks.find(isSpreadsheetErrorValue);
  if (failed && isSpreadsheetErrorValue(failed)) return failed;
  const [only] = picks;
  if (picks.length === 1 && typeof only === "number") return isWholeIn(only, 0, header.length) ? allColumns(only) : VALUE_ERROR;
  const columns = picks.map((pick) => (typeof pick === "string" ? soleColumn(header, pick) : -1));
  return columns.every((column) => column >= 0) && new Set(columns).size === columns.length ? columns : VALUE_ERROR;
}

/** The column a header names, or -1 when no header or more than one has it (pandas refuses duplicate id columns). */
function soleColumn(header: readonly CellValue[], name: string): number {
  const column = header.indexOf(name);
  return column >= 0 && header.lastIndexOf(name) === column ? column : -1;
}

/** A name argument: `fallback` when left out, else its value; an error is the answer. */
function nameArg(args: string[], context: FunctionContext, index: number, fallback: string): CellValue {
  return isLeftOut(args, index) ? fallback : context.evaluateFormula(requiredArg(context, args, index));
}

// MELT(table, id_columns, [var_name], [value_name]): a value_name that is already a header is #VALUE!, as pandas refuses it.
const meltHandler: FunctionHandler = (args, context) => {
  const [header = [], ...body] = cellGrid(args, context, 0);
  const idColumns = idColumnsArg(args, context, header);
  const [variable, value] = [nameArg(args, context, 2, "variable"), nameArg(args, context, 3, "value")];
  if (isSpreadsheetErrorValue(idColumns)) return idColumns;
  if (isSpreadsheetErrorValue(variable) || isSpreadsheetErrorValue(value)) return isSpreadsheetErrorValue(variable) ? variable : value;
  return header.includes(value) ? VALUE_ERROR : melted(header, body, idColumns, { variable, value });
};

/** EXPLODE's column: a 1-based number within the table, or a header only one column has when there is a header row. */
function explodeColumnArg(args: string[], context: FunctionContext, grid: CellArray, hasHeader: boolean): Read<number> {
  const pick = context.evaluateFormula(requiredArg(context, args, 1));
  if (isSpreadsheetErrorValue(pick)) return pick;
  if (isWholeIn(pick, 1, widthOf(grid))) return pick - 1;
  const column = hasHeader && typeof pick === "string" ? soleColumn(grid[0] ?? [], pick) : -1;
  return column >= 0 ? column : VALUE_ERROR;
}

/** EXPLODE's delimiters, read as TEXTSPLIT reads its col_delimiter; none or an empty one is #VALUE!. */
function explodeDelimitersArg(args: string[], context: FunctionContext): Read<string[]> {
  const delimiters = delimitersArg(args, context, 2);
  if (isSpreadsheetErrorValue(delimiters)) return delimiters;
  return refusesDelimiters(delimiters) ? VALUE_ERROR : delimiters;
}

/** The body rows exploded on `column`, the header (when there is one) above; #NUM! past the sheet, counted before any row is built. */
function explodedTable(grid: CellArray, column: number, split: (text: string) => string[], hasHeader: boolean): CellArray | SpreadsheetError {
  const [head, body] = hasHeader ? [grid.slice(0, 1), grid.slice(1)] : [[], grid];
  const items = body.map((row) => explodedItems(row[column] ?? "", split));
  const height = head.length + items.reduce((total, rowItems) => total + rowItems.length, 0);
  if (!fitsInSheet(height, widthOf(grid))) return NUM_ERROR;
  return [...head, ...exploded(body, column, items)];
}

// EXPLODE(table, column, delimiter, [has_header], [ignore_empty])
const explodeHandler: FunctionHandler = (args, context) => {
  const grid = cellGrid(args, context, 0);
  const hasHeader = booleanArg(args, context, 3, false);
  const ignoreEmpty = booleanArg(args, context, 4, false);
  const column = explodeColumnArg(args, context, grid, hasHeader === true);
  const delimiters = explodeDelimitersArg(args, context);
  if (isSpreadsheetErrorValue(column) || isSpreadsheetErrorValue(delimiters) || isSpreadsheetErrorValue(hasHeader) || isSpreadsheetErrorValue(ignoreEmpty))
    return [column, delimiters, hasHeader, ignoreEmpty].find(isSpreadsheetErrorValue) ?? VALUE_ERROR;
  return explodedTable(grid, column, (text) => pieces(text, delimiters, { ignoreEmpty, ignoreCase: false }), hasHeader);
};

[
  {
    name: "DROPDUPLICATES",
    handler: dropDuplicatesHandler,
    minArgs: 1,
    maxArgs: 4,
    description:
      'The rows of a table without duplicates on the given column numbers (all when left out), keeping the "first" (default), "last" or "none" of each set, as pandas\' drop_duplicates; text compares by case; spills (not an Excel function)',
    examples: ["DROPDUPLICATES(A2:D100)", 'DROPDUPLICATES(A1:D100, {1,3}, "last", TRUE)'],
  },
  {
    name: "DUPLICATED",
    handler: duplicatedHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      'A column of TRUE / FALSE, one per row of a table: TRUE where the row repeats another on the given column numbers (all when left out), every one of a set but the "first" (default), but the "last", or all ("none"), as pandas\' duplicated; rows compare as DROPDUPLICATES compares them; spills (not an Excel function)',
    examples: ["DUPLICATED(A2:D100)", 'FILTER(A2:D100, DUPLICATED(A2:D100, {1,2}, "none"))'],
  },
  {
    name: "DROPNA",
    handler: dropnaHandler,
    minArgs: 1,
    maxArgs: 4,
    description:
      'The rows of a table without those missing a value (a blank or #N/A) on the given column numbers (all when left out): "any" (default) drops a row with one missing, "all" a row with every one missing, as pandas\' dropna; spills (not an Excel function)',
    examples: ["DROPNA(A2:D100)", 'DROPNA(A1:D100, {2,3}, "all", TRUE)'],
  },
  {
    name: "MELT",
    handler: meltHandler,
    minArgs: 2,
    maxArgs: 4,
    description:
      "Turns a wide table with a header row into a long one, as pandas' melt: the id columns (a count of leading columns, or headers) repeat beside each other column's header and value; spills (not an Excel function)",
    examples: ["MELT(A1:M20, 1)", 'MELT(A1:E20, {"region","product"}, "month", "sales")'],
  },
  {
    name: "EXPLODE",
    handler: explodeHandler,
    minArgs: 3,
    maxArgs: 5,
    description:
      "Splits the cells of one column at a delimiter and gives each row once per item, the other cells repeated, as pandas' str.split then explode; the column is a 1-based number, or a header with has_header TRUE; ignore_empty TRUE drops empty items; spills (not an Excel function)",
    examples: ['EXPLODE(A2:C100, 3, ";")', 'EXPLODE(A1:C100, "tags", ",", TRUE, TRUE)'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Lookup & Reference", spills: true }));
