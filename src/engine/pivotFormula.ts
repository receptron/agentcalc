/**
 * A pivot as the formula that draws it: PIVOTBY over its source's columns (GROUPBY when it has no column
 * fields), each field's column found by its header without case, field headers shown, and a subtotal for
 * every row and column field but the last beside the grand totals, as Excel's pivot tables show them.
 * The source is trimmed of blank edges (TRIMRANGE), so the formula reads only the data. Pure.
 */

import { quotedSheetName } from "./sheetNameQuoting";
import type { PivotTable } from "./pivotTables";

// PIVOTBY's and GROUPBY's field_headers: the source has headers, and they are shown.
const HEADERS_SHOWN = 3;

/** The pivot's source with its sheet named: as written, or on `sheetName` when it names none. */
export const qualifiedSource = (pivot: PivotTable, sheetName: string): string =>
  pivot.source.includes("!") ? pivot.source : `${quotedSheetName(sheetName)}!${pivot.source}`;

/** Text as a formula's string constant. */
const textConstant = (text: string): string => `"${text.replaceAll('"', '""')}"`;

/** The source's columns named by `fields`, in that order. */
const columnsNamed = (fields: readonly string[]): string => `CHOOSECOLS(pivot_source,XMATCH({${fields.map(textConstant).join(",")}},pivot_header,0))`;

/** The PIVOTBY or GROUPBY call over the bound source. */
function pivotCall(pivot: PivotTable): string {
  const rows = columnsNamed(pivot.rows);
  const values = columnsNamed(pivot.values);
  if (pivot.columns.length === 0) return `GROUPBY(${rows},${values},${pivot.aggregation},${HEADERS_SHOWN},${pivot.rows.length})`;
  const columns = columnsNamed(pivot.columns);
  return `PIVOTBY(${rows},${columns},${values},${pivot.aggregation},${HEADERS_SHOWN},${pivot.rows.length},,${pivot.columns.length})`;
}

/** The formula drawing `pivot`, which sits on the sheet named `sheetName`. */
export const pivotFormula = (pivot: PivotTable, sheetName: string): string =>
  `=LET(pivot_source,${trimmedSource(pivot, sheetName)},pivot_header,TAKE(pivot_source,1),${pivotCall(pivot)})`;

/** The source as the pivot reads it: its blank edges trimmed. */
export const trimmedSource = (pivot: PivotTable, sheetName: string): string => `TRIMRANGE(${qualifiedSource(pivot, sheetName)})`;
