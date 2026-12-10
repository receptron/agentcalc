/**
 * GETPIVOTDATA(data_field, pivot_table, [field1, item1], …): a value of a pivot table (pivotTables.ts) by
 * its labels. The pivot is the one whose drawn area holds pivot_table's cell; any other cell is #REF!,
 * as Excel answers. The value is the value field's function over the source rows the pairs select, through
 * GROUPBY/PIVOTBY's own aggregator, so it is the number the pivot cell holds. The rules of which
 * arguments describe a drawn cell are in getPivotDataMath.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, REF_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { trimmedSource } from "../pivotFormula";
import type { PivotFound } from "../pivotLookup";
import { groupAggregatorFor } from "./groupAggregator";
import { pivotSelection, type PivotPair, type PivotSelection } from "./getPivotDataMath";
import { shareFunction } from "../pivotOptions";
import { referenced } from "./workbook-info";
import { topLeftCell } from "./workbook-info-math";

// Excel takes up to 126 field/item pairs after data_field and pivot_table.
const MOST_PAIRS = 126;
const FIRST_PAIR = 2;

/** The field and item arguments, in pairs. */
const pairArguments = (args: string[]): { field: string; item: string }[] =>
  Array.from({ length: (args.length - FIRST_PAIR) / 2 }, (_, index) => ({
    field: args[FIRST_PAIR + 2 * index] ?? "",
    item: args[FIRST_PAIR + 2 * index + 1] ?? "",
  }));

/** The error Excel answers before looking for the pivot: one written in data_field (not one a cell it
 *  references holds), then the first a field argument holds. */
function earlyError(args: string[], context: FunctionContext): SpreadsheetError | undefined {
  const dataField = referenced(args[0] ?? "", context);
  if (dataField.kind === "error") return dataField.error;
  return pairArguments(args)
    .map((pair) => context.evaluateFormula(pair.field))
    .find(isSpreadsheetErrorValue);
}

/** The pivot whose drawn area holds pivot_table's (top-left) cell, or null. */
function pivotOf(arg: string, context: FunctionContext): PivotFound | null {
  const read = referenced(arg, context);
  if (read.kind !== "areas" || read.areas.length !== 1) return null;
  return context.pivotTableAt?.(topLeftCell(read.areas[0] ?? "")) ?? null;
}

/** Column `col` of `grid`'s rows `rows`, as a column. */
const columnOf = (grid: CellArray, col: number, rows: readonly number[]): CellArray => rows.map((row) => [grid[row]?.[col] ?? ""]);

/** The value field's function over the selected rows of the source body, as PIVOTBY aggregates a cell: a share
 *  over its total's rows for a field shown as one. */
function aggregated(body: CellArray, selection: PivotSelection, context: FunctionContext): CellValue {
  const functionText = selection.showAs === null ? selection.aggregation : shareFunction(selection.aggregation);
  const aggregate = groupAggregatorFor(functionText, context);
  if (isSpreadsheetErrorValue(aggregate)) return aggregate;
  return aggregate(columnOf(body, selection.valueColumn, selection.rows), columnOf(body, selection.valueColumn, selection.wholeRows));
}

const getPivotDataHandler: FunctionHandler = (args, context) => {
  if (args.length % 2 === 1) return REF_ERROR;
  const early = earlyError(args, context);
  if (early !== undefined) return early;
  const found = pivotOf(args[1] ?? "", context);
  if (found === null) return REF_ERROR;
  const grid = context.getRangeGrid?.(trimmedSource(found.pivot, found.sheetName)) ?? [];
  const pairs: PivotPair[] = pairArguments(args).map((pair) => ({ field: context.evaluateFormula(pair.field), item: context.evaluateFormula(pair.item) }));
  const selection = pivotSelection(found.pivot, grid, context.evaluateFormula(args[0] ?? ""), pairs);
  return isSpreadsheetErrorValue(selection) ? selection : aggregated(grid.slice(1), selection, context);
};

functionRegistry.register({
  name: "GETPIVOTDATA",
  handler: getPivotDataHandler,
  minArgs: 2,
  maxArgs: FIRST_PAIR + 2 * MOST_PAIRS,
  description: "Returns a value of a pivot table by its labels: data_field, any cell of the pivot, then field and item pairs",
  examples: ['GETPIVOTDATA("Sales", $H$2)', 'GETPIVOTDATA("Sales", $H$2, "Region", "East", "Quarter", "Q1")'],
  category: "Lookup & Reference",
});
