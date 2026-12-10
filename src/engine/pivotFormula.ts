/**
 * A pivot as the formula that draws it: PIVOTBY over its source's columns (GROUPBY when it has no column
 * fields), each field's column found by its header without case, field headers shown, and a subtotal for
 * every row and column field but the last beside the grand totals, as Excel's pivot tables show them.
 * Value fields with different functions are drawn by one call given every function, its diagonal kept.
 * With several value fields under column fields, the grand-total columns PIVOTBY leaves blank are drawn
 * as an Excel PivotTable draws them (pivotGrandTotals.ts).
 * Report filters are its filter_array, and are shown above the table, a blank row between (pivotFilters.ts).
 * The source is trimmed of blank edges (TRIMRANGE), so the formula reads only the data. Pure.
 */

import { quotedSheetName } from "./sheetNameQuoting";
import type { PivotTable } from "./pivotTables";
import { filterArray, filterRows } from "./pivotFilters";
import { emptyPivotShell, shellFormula, textConstant } from "./pivotEmptyShell";
import { grandTotalsFilled, leavesGrandTotalsBlank, type LetTail } from "./pivotGrandTotals";

// PIVOTBY's and GROUPBY's field_headers: the source has headers, and they are shown.
const HEADERS_SHOWN = 3;

/** The pivot's source with its sheet named: as written, or on `sheetName` when it names none. */
export const qualifiedSource = (pivot: PivotTable, sheetName: string): string =>
  pivot.source.includes("!") ? pivot.source : `${quotedSheetName(sheetName)}!${pivot.source}`;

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

/** The bound table `name` without the row of function names a row of functions adds: the one just above the
 *  row naming the fields, found by its first row field (with no source rows, PIVOTBY folds its column key rows). */
const withoutFunctionNames = (pivot: PivotTable, name: string): string =>
  `FILTER(${name},SEQUENCE(ROWS(${name}))<>IFERROR(XMATCH(${textConstant(pivot.rows[0] ?? "")},TAKE(${name},,1),0)-1,0))`;

/** The tail that keeps, under each column key, function i over value field i: the call aggregates every function
 *  over every field, function-major, so field i of key k is column rows + k·n² + i·(n+1) + 1. */
function diagonalPick(pivot: PivotTable): LetTail {
  const keys = pivot.rows.length;
  const count = pivot.values.length;
  const drawn = pivotCall(pivot, `HSTACK(${pivot.functions.join(",")})`);
  const pick = `HSTACK(SEQUENCE(1,${keys}),${keys}+INT(pivot_step/${count})*${count * count}+MOD(pivot_step,${count})*${count + 1}+1)`;
  const steps = `SEQUENCE(1,(COLUMNS(pivot_all)-${keys})/${count},0)`;
  return {
    bindings: `pivot_drawn,${drawn},pivot_all,${withoutFunctionNames(pivot, "pivot_drawn")},pivot_step,${steps},`,
    result: `CHOOSECOLS(pivot_all,${pick})`,
  };
}

/** The tail drawing the pivot's table as PIVOTBY lays it out. */
const pivotByTail = (pivot: PivotTable): LetTail => {
  const shared = sharedFunction(pivot);
  return shared === null ? diagonalPick(pivot) : { bindings: "", result: pivotCall(pivot, shared) };
};

/** Each value field's GROUPBY over the pivot's rows: the row totals of its grand-total column. */
const rowTotalCalls = (pivot: PivotTable): string[] =>
  pivot.values.map((field, index) => pivotCall({ ...pivot, columns: [], values: [field] }, pivot.functions[index] ?? "SUM"));

/** The tail drawing the pivot's table, a grand-total column per value field drawn where PIVOTBY leaves it blank. */
function tableTail(pivot: PivotTable): LetTail {
  const table = pivotByTail(pivot);
  if (!leavesGrandTotalsBlank(pivot)) return table;
  const filled = grandTotalsFilled(table.result, rowTotalCalls(pivot));
  return { bindings: `${table.bindings}${filled.bindings}`, result: filled.result };
}

/** How many source rows the pivot keeps: its data rows, or those every report filter keeps. */
function keptRows(pivot: PivotTable): string {
  const kept = filterArray(pivot.filters, "DROP(pivot_source,1)", "pivot_header");
  return kept === "" ? "ROWS(pivot_source)-1" : `IF(ROWS(pivot_source)=1,0,SUM((${kept})*1))`;
}

/** Whether the source's header names every field the formula reads. */
function fieldsNamed(pivot: PivotTable): string {
  const filtered = pivot.filters.filter((filter) => filter.items.length > 0).map((filter) => filter.field);
  const fields = [...pivot.rows, ...pivot.columns, ...pivot.values, ...filtered];
  return `ISNUMBER(XMATCH({${fields.map(textConstant).join(",")}},pivot_header,0))`;
}

/** A field's name as the source's header spells it. */
const headerSpelling = (field: string): string => `INDEX(pivot_header,1,XMATCH(${textConstant(field)},pivot_header,0))`;

/** The tail drawing `table`, or the empty pivot's shell when the source names every field and keeps no row; a source that is an error draws `table`. */
function withEmptyShell(pivot: PivotTable, table: LetTail): LetTail {
  const empty = `IFERROR(AND(pivot_kept=0,${fieldsNamed(pivot)}),FALSE)`;
  return {
    bindings: `${table.bindings}pivot_kept,${keptRows(pivot)},`,
    result: `IF(${empty},${shellFormula(emptyPivotShell(pivot), headerSpelling)},${table.result})`,
  };
}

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
  const tail = withFilterRows(pivot, withEmptyShell(pivot, tableTail(pivot)));
  return `=LET(pivot_source,${trimmedSource(pivot, sheetName)},pivot_header,TAKE(pivot_source,1),${tail.bindings}${tail.result})`;
}

/** The source as the pivot reads it: its blank edges trimmed. */
export const trimmedSource = (pivot: PivotTable, sheetName: string): string => `TRIMRANGE(${qualifiedSource(pivot, sheetName)})`;
