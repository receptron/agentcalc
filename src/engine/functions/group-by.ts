/**
 * GROUPBY and PIVOTBY. The function argument is a function's name (SUM, AVERAGE, COUNT, …) or a
 * LAMBDA of one parameter, given each group's values as a column; or one of two (PERCENTOF), also
 * given the values the group's are a share of (let-lambda.ts); or a row or column of those
 * (groupFunctionsArg.ts). The layout rules live in group-by-math.ts and pivotLayout.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { groupByTable, hasHeaderRow, type GroupByOptions } from "./group-by-math";
import { groupSortPlan, type FieldRelationship, type GroupSortPlan } from "./groupOrder";
import { groupFunctionsOf } from "./groupFunctionsArg";
import { acrossLabels, aggregateLines, lineLabel, repeatedValueNames, type GroupFunctions } from "./groupFunctionLayout";
import { pivotTable, type PivotLabels, type PivotOptions } from "./pivotLayout";
import { RELATIVE_TO, relativeToOf, type RelativeTo } from "./pivotRelativeTo";
import { optionalNumberArg, tableArg } from "./table-args";
import { generatedFieldNames } from "./groupByLabels";
import { failedFunctionAnswer, rowsKept, totalDepthWithin } from "./groupArgumentLimits";

const isLeftOut = (args: string[], index: number): boolean => (args[index]?.trim() ?? "") === "";

/** The function argument: one function or a vector of them (groupFunctionsArg.ts). */
const functionsArg = (args: string[], context: FunctionContext, index: number): GroupFunctions | SpreadsheetError =>
  groupFunctionsOf(requiredArg(context, args, index), context);

/** How many value columns the answer has for sort_order to name: the first line's aggregate columns. */
const sortableWidth = (functions: GroupFunctions, valueWidth: number): number => aggregateLines(functions, valueWidth)[0]?.length ?? 0;

/** field_headers: 0 none, 1 there and hidden, 2 not there and made up, 3 there and shown; left out,
 *  1 when the values have a header row (group-by-math's hasHeaderRow), else 0. */
function headerMode(args: string[], context: FunctionContext, index: number, values: CellArray): number | SpreadsheetError {
  if (isLeftOut(args, index)) return hasHeaderRow(values) ? 1 : 0;
  const mode = optionalNumberArg(args, context, index, 0);
  if (typeof mode !== "number") return mode;
  return [0, 1, 2, 3].includes(mode) ? mode : VALUE_ERROR;
}

/** A sort_order argument as a plan (groupOrder.ts); left out, the keys ascending. */
function groupSortArg(args: string[], context: FunctionContext, index: number, keyWidth: number, valueWidth: number): GroupSortPlan | SpreadsheetError {
  if (isLeftOut(args, index)) return groupSortPlan([], keyWidth, valueWidth) ?? VALUE_ERROR;
  const cells = tableArg(args, context, index).flat();
  const error = cells.find(isSpreadsheetErrorValue);
  if (error) return error;
  const orders = cells.map((cell) => (typeof cell === "number" ? Math.trunc(cell) : 0));
  return groupSortPlan(orders, keyWidth, valueWidth) ?? VALUE_ERROR;
}

/** GROUPBY's field_relationship: 0 or left out a hierarchy, 1 a flat table, anything else #VALUE!. */
function relationshipArg(args: string[], context: FunctionContext, index: number): FieldRelationship | SpreadsheetError {
  const chosen = optionalNumberArg(args, context, index, 0);
  if (typeof chosen !== "number") return chosen;
  return chosen === 0 ? "hierarchy" : chosen === 1 ? "table" : VALUE_ERROR;
}

/** A total_depth within the key columns (groupArgumentLimits.ts), or #VALUE! for subtotals (a depth past 1
 *  either way) of a flat table: Excel lays out no subtotal without a hierarchy. */
function depthFor(depth: number, keyWidth: number, relationship: FieldRelationship): number | SpreadsheetError {
  const within = totalDepthWithin(depth, keyWidth);
  return relationship === "table" && typeof within === "number" && Math.abs(within) >= 2 ? VALUE_ERROR : within;
}

/** PIVOTBY's relative_to: 0 when left out; a number naming none of 0–4 is #VALUE!. */
function relativeToArg(args: string[], context: FunctionContext, index: number): RelativeTo | SpreadsheetError {
  const chosen = optionalNumberArg(args, context, index, RELATIVE_TO.columnTotal);
  if (typeof chosen !== "number") return chosen;
  return relativeToOf(chosen) ?? VALUE_ERROR;
}

/** A PIVOTBY total depth: 0, ±1, or as deep as the axis has key columns, whole; else #VALUE!. */
function depthArg(args: string[], context: FunctionContext, index: number, keyWidth: number): number | SpreadsheetError {
  const depth = optionalNumberArg(args, context, index, 1);
  return typeof depth === "number" ? totalDepthWithin(depth, keyWidth) : depth;
}

/** Which data rows a filter_array keeps: TRUE, or a number other than 0, for each; all when it is left
 *  out, #VALUE! when it keeps none. It runs alongside the fields, so where they have a header row it does
 *  too, and that row is dropped. */
function includedRows(args: string[], context: FunctionContext, index: number, height: number, hasHeaders: boolean): boolean[] | SpreadsheetError {
  if (isLeftOut(args, index)) return Array.from({ length: height }, () => true);
  const all = tableArg(args, context, index).flat();
  if (all.length !== height + (hasHeaders ? 1 : 0)) return VALUE_ERROR;
  const cells = hasHeaders ? all.slice(1) : all;
  const error = cells.find(isSpreadsheetErrorValue);
  if (error) return error;
  return cells.every((cell) => typeof cell === "boolean" || typeof cell === "number")
    ? rowsKept(cells.map((cell) => cell === true || (typeof cell === "number" && cell !== 0)))
    : VALUE_ERROR;
}

/** A table argument, or #VALUE! when it does not have `height` rows. */
function tableOfHeight(args: string[], context: FunctionContext, index: number, height: number): CellArray | SpreadsheetError {
  const table = tableArg(args, context, index);
  return table.length === height ? table : VALUE_ERROR;
}

/** A table's data rows and, when it has a header row, that row's cells. */
interface Split {
  data: CellArray;
  header: CellValue[];
}

/** The data without its header row when there is one, and the header cells. */
const split = (table: CellArray, hasHeaders: boolean): Split => (hasHeaders ? { data: table.slice(1), header: table[0] ?? [] } : { data: table, header: [] });

/** GROUPBY's field names to show, keys' and values': the header rows' cells (field_headers 3), made up (2), or none. */
function groupByFieldNames(mode: number, keys: Split, values: Split): [CellValue[], CellValue[]] | null {
  if (mode === 3) return [keys.header, values.header];
  const [keyWidth, valueWidth] = [keys.data[0]?.length ?? 0, values.data[0]?.length ?? 0];
  return mode === 2 ? [generatedFieldNames("row", keyWidth), generatedFieldNames("value", valueWidth)] : null;
}

/** The rows above GROUPBY's answer: the functions' labels across, then the field names when shown. */
function groupByHeaders(mode: number, keys: Split, values: Split, functions: GroupFunctions): CellArray {
  const keyWidth = keys.data[0]?.length ?? 0;
  const labels = acrossLabels(functions, values.data[0]?.length ?? 0);
  const labelRows = labels ? [[...Array.from({ length: keyWidth }, (): CellValue => ""), ...labels]] : [];
  const names = groupByFieldNames(mode, keys, values);
  if (names === null) return labelRows;
  const [keyNames, valueNames] = names;
  return [...labelRows, [...keyNames, ...lineLabel(functions, 0).map((): CellValue => ""), ...repeatedValueNames(functions, valueNames)]];
}

/** GROUPBY's options read from its arguments, and the data rows filter_array keeps. */
interface GroupByReading extends Omit<GroupByOptions, "headers"> {
  included: boolean[];
}

/** GROUPBY's arguments after field_headers, read in order: the first error found, or the options. */
function groupByOptions(args: string[], context: FunctionContext, keys: Split, sortWidth: number, hasHeaders: boolean): GroupByReading | SpreadsheetError {
  const totalDepth = optionalNumberArg(args, context, 4, 1);
  const sortPlan = groupSortArg(args, context, 5, keys.data[0]?.length ?? 0, sortWidth);
  const included = includedRows(args, context, 6, keys.data.length, hasHeaders);
  const relationship = relationshipArg(args, context, 7);
  if (typeof totalDepth !== "number" || isSpreadsheetErrorValue(sortPlan) || isSpreadsheetErrorValue(included) || isSpreadsheetErrorValue(relationship)) {
    return [totalDepth, sortPlan, included, relationship].find(isSpreadsheetErrorValue) ?? VALUE_ERROR;
  }
  const depth = depthFor(totalDepth, keys.data[0]?.length ?? 0, relationship);
  return isSpreadsheetErrorValue(depth) ? depth : { totalDepth: depth, sortPlan, relationship, included };
}

// GROUPBY(row_fields, values, function, [field_headers], [total_depth], [sort_order], [filter_array], [field_relationship])
const groupByHandler: FunctionHandler = (args, context) => {
  const keysTable = tableArg(args, context, 0);
  const valuesTable = tableOfHeight(args, context, 1, keysTable.length);
  if (isSpreadsheetErrorValue(valuesTable)) return valuesTable;
  const functions = functionsArg(args, context, 2);
  if (isSpreadsheetErrorValue(functions)) return failedFunctionAnswer(functions, valuesTable);
  const mode = headerMode(args, context, 3, valuesTable);
  if (isSpreadsheetErrorValue(mode)) return mode;
  const hasHeaders = mode === 1 || mode === 3;
  const [keys, values] = [split(keysTable, hasHeaders), split(valuesTable, hasHeaders)];
  const reading = groupByOptions(args, context, keys, sortableWidth(functions, values.data[0]?.length ?? 0), hasHeaders);
  if (isSpreadsheetErrorValue(reading)) return reading;
  const { included, ...options } = reading;
  const data = { keys: keys.data, values: values.data, included, functions };
  return groupByTable(data, { ...options, headers: groupByHeaders(mode, keys, values, functions) });
};

/** PIVOTBY's three tables, or #VALUE! when they are not as tall as each other. */
function pivotTables(args: string[], context: FunctionContext): CellArray[] | SpreadsheetError {
  const rowKeys = tableArg(args, context, 0);
  const columnKeys = tableOfHeight(args, context, 1, rowKeys.length);
  const values = tableOfHeight(args, context, 2, rowKeys.length);
  return isSpreadsheetErrorValue(columnKeys) || isSpreadsheetErrorValue(values) ? VALUE_ERROR : [rowKeys, columnKeys, values];
}

/** The field names to show: the header rows' cells (field_headers 3), made up (2), or none. */
function pivotLabels(mode: number, headers: CellValue[][], widths: number[]): PivotLabels | null {
  const [row = [], column = [], value = []] = headers;
  if (mode === 3) return { row, column, value };
  const [rowWidth = 0, columnWidth = 0, valueWidth = 0] = widths;
  if (mode !== 2) return null;
  return { row: generatedFieldNames("row", rowWidth), column: generatedFieldNames("column", columnWidth), value: generatedFieldNames("value", valueWidth) };
}

/** PIVOTBY's arguments after field_headers, read in order: the first error found, or the options. */
function pivotOptions(
  args: string[],
  context: FunctionContext,
  widths: number[],
  labels: PivotLabels | null,
  valueWidth: number,
): Omit<PivotOptions, "relativeTo"> | SpreadsheetError {
  const [rowWidth = 0, columnWidth = 0] = widths;
  const rowDepth = depthArg(args, context, 5, rowWidth);
  const rowPlan = groupSortArg(args, context, 6, rowWidth, valueWidth);
  const columnDepth = depthArg(args, context, 7, columnWidth);
  const columnPlan = groupSortArg(args, context, 8, columnWidth, valueWidth);
  if (isSpreadsheetErrorValue(rowDepth) || isSpreadsheetErrorValue(rowPlan) || isSpreadsheetErrorValue(columnDepth) || isSpreadsheetErrorValue(columnPlan)) {
    return [rowDepth, rowPlan, columnDepth, columnPlan].find(isSpreadsheetErrorValue) ?? VALUE_ERROR;
  }
  return { rowDepth, columnDepth, rowPlan, columnPlan, labels };
}

/** PIVOTBY's answer once its tables, field_headers and function are read. */
function pivotAnswer(args: string[], context: FunctionContext, tables: CellArray[], mode: number, functions: GroupFunctions): CellArray | SpreadsheetError {
  const hasHeaders = mode === 1 || mode === 3;
  const parts = tables.map((table) => split(table, hasHeaders));
  const widths = parts.map((part) => part.data[0]?.length ?? 0);
  const labels = pivotLabels(
    mode,
    parts.map((part) => part.header),
    widths,
  );
  const options = pivotOptions(args, context, widths, labels, sortableWidth(functions, widths[2] ?? 0));
  const included = includedRows(args, context, 9, parts[0]?.data.length ?? 0, hasHeaders);
  const relativeTo = relativeToArg(args, context, 10);
  if (isSpreadsheetErrorValue(options) || isSpreadsheetErrorValue(included) || isSpreadsheetErrorValue(relativeTo)) {
    return [options, included, relativeTo].find(isSpreadsheetErrorValue) ?? VALUE_ERROR;
  }
  const [rowKeys = [], columnKeys = [], values = []] = parts.map((part) => part.data);
  return pivotTable({ rowKeys, columnKeys, values, included, functions }, { ...options, relativeTo });
}

// PIVOTBY(row_fields, col_fields, values, function, [field_headers], [row_total_depth], [row_sort_order],
// [col_total_depth], [col_sort_order], [filter_array], [relative_to])
const pivotByHandler: FunctionHandler = (args, context) => {
  const tables = pivotTables(args, context);
  if (isSpreadsheetErrorValue(tables)) return tables;
  const functions = functionsArg(args, context, 3);
  if (isSpreadsheetErrorValue(functions)) return failedFunctionAnswer(functions, tables[2] ?? []);
  const mode = headerMode(args, context, 4, tables[2] ?? []);
  if (isSpreadsheetErrorValue(mode)) return mode;
  return pivotAnswer(args, context, tables, mode, functions);
};

const GROUP_FUNCTIONS = [
  {
    name: "GROUPBY",
    handler: groupByHandler,
    minArgs: 3,
    maxArgs: 8,
    description:
      "Groups rows by row_fields and aggregates values for each group with a function (SUM, AVERAGE, … or a LAMBDA, or several as HSTACK(SUM, AVERAGE)), sorted, with a total row labelled 合計 (and subtotals for a total_depth past 1); spills",
    examples: ["GROUPBY(A2:A100, C2:C100, SUM)", "GROUPBY(A1:B100, C1:C100, AVERAGE, 3, 2, -3)", "GROUPBY(A2:A100, C2:C100, HSTACK(SUM, AVERAGE))"],
  },
  {
    name: "PIVOTBY",
    handler: pivotByHandler,
    minArgs: 4,
    maxArgs: 11,
    description:
      "Aggregates values by row_fields down the side and col_fields across the top, with total rows and columns labelled 合計 (and subtotals for a total depth past 1); spills",
    examples: ["PIVOTBY(A2:A100, B2:B100, C2:C100, SUM)", "PIVOTBY(A1:A100, B1:B100, C1:C100, COUNT, 3, 0)"],
  },
];

GROUP_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Lookup & Reference", spills: true }));
