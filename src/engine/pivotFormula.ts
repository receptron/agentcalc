/**
 * A pivot as the formula that draws it: PIVOTBY over its source's columns (GROUPBY when it has no column
 * fields), each field's column found by its header without case, field headers shown, and a subtotal for
 * every row and column field but the last beside the grand totals, as Excel's pivot tables show them.
 * Value fields with different functions are drawn by one call given every function, its diagonal kept.
 * With several value fields under column fields, the grand-total columns PIVOTBY leaves blank are drawn
 * as an Excel PivotTable draws them (pivotGrandTotals.ts).
 * Report filters are its filter_array, and are shown above the table, a blank row between (pivotFilters.ts).
 * A value field shown as a share is a two-parameter function, its total named by relative_to, and a date
 * field grouped by year, quarter or month is read as its labels (pivotOptions.ts).
 * The source is trimmed of blank edges (TRIMRANGE), so the formula reads only the data. Pure.
 */

import { quotedSheetName } from "./sheetNameQuoting";
import type { PivotTable, DateGroup } from "./pivotSpec";
import { filterArray, filterRows } from "./pivotFilters";
import { emptyPivotShell, shellFormula, textConstant } from "./pivotEmptyShell";
import { grandTotalsFilled, leavesGrandTotalsBlank, type LetTail } from "./pivotGrandTotals";
import { baseShownTable, groupByShareFunction, groupedColumn, isShareShowValuesAs, RELATIVE_TO_OF, shareFunction } from "./pivotOptions";
import type { RelativeTo } from "./functions/pivotRelativeTo";

// PIVOTBY's and GROUPBY's field_headers: the source has headers, and they are shown.
const HEADERS_SHOWN = 3;

/** The pivot's source with its sheet named: as written, or on `sheetName` when it names none. */
export const qualifiedSource = (pivot: PivotTable, sheetName: string): string =>
  pivot.source.includes("!") ? pivot.source : `${quotedSheetName(sheetName)}!${pivot.source}`;

/** The source's column named `field`, its date group's labels in place of its dates. */
const columnNamed = (field: string, group: DateGroup | null): string => {
  const column = `CHOOSECOLS(pivot_source,XMATCH(${textConstant(field)},pivot_header,0))`;
  return group === null ? column : groupedColumn(column, group);
};

/** The source's columns named by `fields`, in that order, each grouped by its group in `groups`. */
const columnsNamed = (fields: readonly string[], groups: readonly (DateGroup | null)[] = []): string =>
  groups.some((group) => group !== null)
    ? `HSTACK(${fields.map((field, index) => columnNamed(field, groups[index] ?? null)).join(",")})`
    : `CHOOSECOLS(pivot_source,XMATCH({${fields.map(textConstant).join(",")}},pivot_header,0))`;

/** The PIVOTBY or GROUPBY call over the bound source, aggregating by `functionText`, its filter_array the filters', and
 *  PIVOTBY's relative_to when given. */
function pivotCall(pivot: PivotTable, functionText: string, relativeTo?: RelativeTo): string {
  const rows = columnsNamed(pivot.rows, pivot.rowGroups);
  const values = columnsNamed(pivot.values);
  const kept = filterArray(pivot.filters, "pivot_source", "pivot_header");
  const filter = kept === "" ? "" : `,,${kept}`;
  if (pivot.columns.length === 0) return `GROUPBY(${rows},${values},${functionText},${HEADERS_SHOWN},${pivot.rows.length}${filter})`;
  const columns = columnsNamed(pivot.columns, pivot.columnGroups);
  const tail = relativeTo === undefined ? filter : `,,${kept},${relativeTo}`;
  return `PIVOTBY(${rows},${columns},${values},${functionText},${HEADERS_SHOWN},${pivot.rows.length},,${pivot.columns.length}${tail})`;
}

/** Value field `index`'s function: its aggregation, or the share its Show Values As takes as the pivot is drawn. */
function fieldFunction(pivot: PivotTable, index: number): string {
  const aggregation = pivot.functions[index] ?? "SUM";
  const showAs = pivot.showAs?.[index] ?? null;
  if (!isShareShowValuesAs(showAs)) return aggregation;
  return pivot.columns.length === 0 ? groupByShareFunction(aggregation, showAs) : shareFunction(aggregation);
}

/** Value field `index`'s relative_to: the total its share is of, under column fields; undefined otherwise. */
function fieldRelativeTo(pivot: PivotTable, index: number): RelativeTo | undefined {
  const showAs = pivot.showAs?.[index] ?? null;
  return !isShareShowValuesAs(showAs) || pivot.columns.length === 0 ? undefined : RELATIVE_TO_OF[showAs];
}

/** The relative_to values the value fields take, each once, in the order they first appear. */
const relativesOf = (pivot: PivotTable): RelativeTo[] => [...new Set(pivot.values.flatMap((_, index) => fieldRelativeTo(pivot, index) ?? []))];

/** The one function every value field takes, or null when they differ. */
function sharedFunction(pivot: PivotTable): string | null {
  const functions = new Set(pivot.values.map((_, index) => fieldFunction(pivot, index)));
  return functions.size === 1 && relativesOf(pivot).length <= 1 ? ([...functions][0] ?? null) : null;
}

/** The bound table `name` without the row of function names a row of functions adds: the one just above the
 *  row naming the fields, found by its first row field (with no source rows, PIVOTBY folds its column key rows). */
const withoutFunctionNames = (pivot: PivotTable, name: string): string =>
  `FILTER(${name},SEQUENCE(ROWS(${name}))<>IFERROR(XMATCH(${textConstant(pivot.rows[0] ?? "")},TAKE(${name},,1),0)-1,0))`;

/** The tail that keeps, under each column key, function i over value field i: the call aggregates every function
 *  over every field, function-major, so field i of key k is column rows + k·n² + i·(n+1) + 1. */
function diagonalPick(pivot: PivotTable): LetTail {
  const keys = pivot.rows.length;
  const count = pivot.values.length;
  const functions = `HSTACK(${pivot.values.map((_, index) => fieldFunction(pivot, index)).join(",")})`;
  const relatives = relativesOf(pivot);
  if (relatives.length > 1) return pickAcrossCalls(pivot, functions, relatives);
  const drawn = pivotCall(pivot, functions, relatives[0]);
  const pick = `HSTACK(SEQUENCE(1,${keys}),${diagonalColumn(keys, count)})`;
  const steps = `SEQUENCE(1,(COLUMNS(pivot_all)-${keys})/${count},0)`;
  return {
    bindings: `pivot_drawn,${drawn},pivot_all,${withoutFunctionNames(pivot, "pivot_drawn")},pivot_step,${steps},`,
    result: `CHOOSECOLS(pivot_all,${pick})`,
  };
}

/** The column of the drawn table holding function i over field i under each column key, for step `pivot_step`. */
const diagonalColumn = (keys: number, count: number): string => `${keys}+INT(pivot_step/${count})*${count * count}+MOD(pivot_step,${count})*${count + 1}+1`;

/** The diagonal pick when value fields' shares are of different totals: one call per relative_to, the tables side by
 *  side, each field's column taken from the call of its own relative_to (the first call for a field shown as is). */
function pickAcrossCalls(pivot: PivotTable, functions: string, relatives: readonly RelativeTo[]): LetTail {
  const keys = pivot.rows.length;
  const count = pivot.values.length;
  const calls = relatives.map((relativeTo, call) => {
    const drawn = `pivot_drawn_${call}`;
    return `${drawn},${pivotCall(pivot, functions, relativeTo)},pivot_all_${call},${withoutFunctionNames(pivot, drawn)},`;
  });
  const callOf = pivot.values.map((_, index) => {
    const relativeTo = fieldRelativeTo(pivot, index);
    return relativeTo === undefined ? 0 : relatives.indexOf(relativeTo);
  });
  const offset = `CHOOSE(MOD(pivot_step,${count})+1,${callOf.join(",")})*COLUMNS(pivot_all_0)`;
  const steps = `SEQUENCE(1,(COLUMNS(pivot_all_0)-${keys})/${count},0)`;
  return {
    bindings: `${calls.join("")}pivot_all,HSTACK(${relatives.map((_, call) => `pivot_all_${call}`).join(",")}),pivot_step,${steps},`,
    result: `CHOOSECOLS(pivot_all,HSTACK(SEQUENCE(1,${keys}),${diagonalColumn(keys, count)}+${offset}))`,
  };
}

/** The tail drawing the pivot's table as PIVOTBY lays it out. */
const pivotByTail = (pivot: PivotTable): LetTail => {
  const shared = sharedFunction(pivot);
  return shared === null ? diagonalPick(pivot) : { bindings: "", result: pivotCall(pivot, shared, relativesOf(pivot)[0]) };
};

/** Value field `index` alone over the pivot's rows, without its column fields. */
const fieldAlone = (pivot: PivotTable, index: number): PivotTable => ({
  ...pivot,
  columns: [],
  values: [pivot.values[index] ?? ""],
  functions: [pivot.functions[index] ?? "SUM"],
  ...(pivot.showAs === undefined ? {} : { showAs: [pivot.showAs[index] ?? null] }),
});

/** Each value field's GROUPBY over the pivot's rows: the row totals of its grand-total column. */
const rowTotalCalls = (pivot: PivotTable): string[] =>
  pivot.values.map((_, index) => {
    const alone = fieldAlone(pivot, index);
    return pivotCall(alone, fieldFunction(alone, 0));
  });

/** The tail drawing the pivot's table, a grand-total column per value field drawn where PIVOTBY leaves it blank. */
function filledTail(pivot: PivotTable): LetTail {
  const table = pivotByTail(pivot);
  if (!leavesGrandTotalsBlank(pivot)) return table;
  const filled = grandTotalsFilled(table.result, rowTotalCalls(pivot));
  return { bindings: `${table.bindings}${filled.bindings}`, result: filled.result };
}

/** The tail drawing the pivot's table, each value field shown against a base field drawn so (pivotOptions.ts). */
function tableTail(pivot: PivotTable): LetTail {
  const table = filledTail(pivot);
  return { bindings: table.bindings, result: baseShownTable(table.result, pivot) };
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
