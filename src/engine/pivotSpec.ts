/**
 * A pivot table as a sheet stores it, and the lists its field settings are drawn from: the value fields'
 * functions, the report filters, the date groups and Show Values As. Shapes only; reading them is
 * pivotTables.ts, pivotFilters.ts and pivotOptions.ts.
 */

import type { CellCoordinates } from "./cellCoordinates";

/** The aggregations a pivot's value fields take: the functions Excel's value field settings offer. */
export const PIVOT_FUNCTIONS = ["SUM", "COUNT", "COUNTA", "AVERAGE", "MAX", "MIN", "PRODUCT", "MEDIAN", "STDEV.S", "STDEV.P", "VAR.S", "VAR.P"] as const;

/** A value field's aggregation, such as `SUM` or `AVERAGE`. */
export type PivotFunction = (typeof PIVOT_FUNCTIONS)[number];

/** An item a filter keeps: as a source cell holds it. */
export type PivotItem = string | number | boolean;

/** A report filter: a field and the items it keeps. */
export interface PivotFilter {
  /** The field's name, a header of the source range. */
  field: string;
  /** The items kept; empty when every item is. */
  items: PivotItem[];
}

export const SHOW_VALUES_AS = [
  "percentOfGrandTotal",
  "percentOfColumnTotal",
  "percentOfRowTotal",
  "runningTotalIn",
  "differenceFrom",
  "percentDifferenceFrom",
] as const;

/** How a value field shows its values: as a percentage of the grand, column or row total, or against a base field. */
export type ShowValuesAs = (typeof SHOW_VALUES_AS)[number];

/** The Show Values As options that compare a cell with other items of a base field. */
export const BASE_SHOW_VALUES_AS = ["runningTotalIn", "differenceFrom", "percentDifferenceFrom"] as const satisfies readonly ShowValuesAs[];

/** A Show Values As that reads a base field. */
export type BaseShowValuesAs = (typeof BASE_SHOW_VALUES_AS)[number];

/** A Show Values As that divides by a total. */
export type ShareShowValuesAs = Exclude<ShowValuesAs, BaseShowValuesAs>;

/** The base items written in place of an item: the one before or after the cell's own. */
export const RELATIVE_BASE_ITEMS = ["(previous)", "(next)"] as const;

/** The base field of a value field shown against one, and its base item (absent for Running Total In). */
export interface PivotBase {
  /** A row or column field of the pivot, by name. */
  field: string;
  /** The item the difference is from: one of the field's items, `(previous)` or `(next)`. */
  item?: PivotItem;
}

export const DATE_GROUPS = ["year", "quarter", "month"] as const;

/** How a date field is grouped: by year, quarter or month. */
export type DateGroup = (typeof DATE_GROUPS)[number];

/** A pivot table drawn on a sheet: its source, where it is placed, and its fields. */
export interface PivotTable {
  /** The source range as written, its sheet prefix (`Data!`) included when given. */
  source: string;
  /** The anchor cell (`H2`, its `$` dropped), and where it is. */
  at: string;
  /** The anchor cell as a position. */
  anchor: CellCoordinates;
  /** The row fields, by header name, outermost first. */
  rows: string[];
  /** The column fields, by header name, outermost first. */
  columns: string[];
  /** The value fields, by header name. */
  values: string[];
  /** Each value field's function, in the order of `values`. */
  functions: PivotFunction[];
  /** The report filters, shown above the table; empty when there are none. */
  filters: PivotFilter[];
  /** Each row field's date group, in the order of `rows`; absent when none is grouped. */
  rowGroups?: (DateGroup | null)[];
  /** Each column field's date group, in the order of `columns`; absent when none is grouped. */
  columnGroups?: (DateGroup | null)[];
  /** Each value field's Show Values As, in the order of `values`; absent when every one shows its value. */
  showAs?: (ShowValuesAs | null)[];
  /** Each value field's base field and item, in the order of `values`; absent when no field is shown against one. */
  bases?: (PivotBase | null)[];
}
