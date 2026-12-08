/**
 * A pivot as the formula that draws it: PIVOTBY over its source's columns (GROUPBY when it has no column
 * fields), each field's column found by its header without case, field headers shown, and a subtotal for
 * every row and column field but the last beside the grand totals, as Excel's pivot tables show them.
 * Value fields with different functions are drawn by one call given every function, its diagonal kept.
 * Report filters are its filter_array, and are shown above the table, a blank row between (pivotFilters.ts).
 * The source is trimmed of blank edges (TRIMRANGE), so the formula reads only the data. Pure.
 */

import { quotedSheetName } from "./sheetNameQuoting";
import type { PivotTable } from "./pivotTables";
import { filterArray, filterRows } from "./pivotFilters";

// PIVOTBY's and GROUPBY's field_headers: the source has headers, and they are shown.
const HEADERS_SHOWN = 3;

/** The pivot's source with its sheet named: as written, or on `sheetName` when it names none. */
export const qualifiedSource = (pivot: PivotTable, sheetName: string): string =>
  pivot.source.includes("!") ? pivot.source : `${quotedSheetName(sheetName)}!${pivot.source}`;

/** Text as a formula's string constant. */
const textConstant = (text: string): string => `"${text.replaceAll('"', '""')}"`;

/** The source's columns named by `fields`, in that order. */
const columnsNamed = (fields: readonly string[]): string => `CHOOSECOLS(pivot_source,XMATCH({${fields.map(textConstant).join(",")}},pivot_header,0))`;

/** The PIVOTBY or GROUPBY call over the bound source, aggregating by `functionText`, its filter_array the filters'. */
function pivotCall(pivot: PivotTable, functionText: string): string {
  const rows = columnsNamed(pivot.rows);
  const values = columnsNamed(pivot.values);
  const kept = filterArray(pivot.filters, "pivot_source", "pivot_header");
  const filter = kept === "" ? "" : `,,${kept}`;
  if (pivot.columns.length === 0) return `GROUPBY(${rows},${values},${functionText},${HEADERS_SHOWN},${pivot.rows.length}${filter})`;
  const columns = columnsNamed(pivot.columns);
  return `PIVOTBY(${rows},${columns},${values},${functionText},${HEADERS_SHOWN},${pivot.rows.length},,${pivot.columns.length}${filter})`;
}

/** The one function every value field takes, or null when they differ. */
const sharedFunction = (pivot: PivotTable): string | null => (new Set(pivot.functions).size === 1 ? (pivot.functions[0] ?? null) : null);

/** The row of function names a row of functions adds (1-based): just above the row naming the fields. */
const functionNamesRow = (pivot: PivotTable): number => (pivot.columns.length === 0 ? 1 : pivot.columns.length + 2);

/** The bound table `name` without its 1-based row `row`. */
const withoutRow = (name: string, row: number): string => (row === 1 ? `DROP(${name},1)` : `VSTACK(TAKE(${name},${row - 1}),DROP(${name},${row}))`);

/** LET bindings, each `name,value,` in order, and the expression after them. */
interface LetTail {
  bindings: string;
  result: string;
}

/** The tail that keeps, under each column key, function i over value field i: the call aggregates every function
 *  over every field, function-major, so field i of key k is column rows + k·n² + i·(n+1) + 1. */
function diagonalPick(pivot: PivotTable): LetTail {
  const keys = pivot.rows.length;
  const count = pivot.values.length;
  const drawn = pivotCall(pivot, `HSTACK(${pivot.functions.join(",")})`);
  const pick = `HSTACK(SEQUENCE(1,${keys}),${keys}+INT(pivot_step/${count})*${count * count}+MOD(pivot_step,${count})*${count + 1}+1)`;
  const steps = `SEQUENCE(1,(COLUMNS(pivot_all)-${keys})/${count},0)`;
  return {
    bindings: `pivot_drawn,${drawn},pivot_all,${withoutRow("pivot_drawn", functionNamesRow(pivot))},pivot_step,${steps},`,
    result: `CHOOSECOLS(pivot_all,${pick})`,
  };
}

/** The tail drawing the pivot's table. */
const tableTail = (pivot: PivotTable): LetTail => {
  const shared = sharedFunction(pivot);
  return shared === null ? diagonalPick(pivot) : { bindings: "", result: pivotCall(pivot, shared) };
};

/** The tail drawing the filter rows, a blank row and the table below them, each row as wide as the table. A table that
 *  is one error (its top-left cell, a label otherwise, is one) stays that error alone: IF would spread it over the rows. */
function withFilterRows(pivot: PivotTable, table: LetTail): LetTail {
  if (pivot.filters.length === 0) return table;
  const filters = `EXPAND(${filterRows(pivot.filters)},,COLUMNS(pivot_table),"")`;
  const stacked = `VSTACK(${filters},EXPAND("",1,COLUMNS(pivot_table),""),pivot_table)`;
  const height = `IF(pivot_failed,1,ROWS(pivot_table)+${pivot.filters.length + 1})`;
  return {
    bindings: `${table.bindings}pivot_table,${table.result},pivot_corner,TAKE(pivot_table,1,1),pivot_failed,ISERROR(pivot_corner),`,
    result: `TAKE(IF(pivot_failed,pivot_corner,${stacked}),${height},IF(pivot_failed,1,COLUMNS(pivot_table)))`,
  };
}

/** The formula drawing `pivot`, which sits on the sheet named `sheetName`. */
export function pivotFormula(pivot: PivotTable, sheetName: string): string {
  const tail = withFilterRows(pivot, tableTail(pivot));
  return `=LET(pivot_source,${trimmedSource(pivot, sheetName)},pivot_header,TAKE(pivot_source,1),${tail.bindings}${tail.result})`;
}

/** The source as the pivot reads it: its blank edges trimmed. */
export const trimmedSource = (pivot: PivotTable, sheetName: string): string => `TRIMRANGE(${qualifiedSource(pivot, sheetName)})`;
