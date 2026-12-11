/**
 * A pivot table as a sheet stores it, and the lists its field settings are drawn from: the value fields'
 * functions, the report filters, the date groups and Show Values As. Shapes only; reading them is
 * pivotTables.ts, pivotFilters.ts and pivotOptions.ts.
 */

import type { CellCoordinates } from "./cellCoordinates";

/** The aggregations a pivot's value fields take: the functions Excel's value field settings offer. */
export const PIVOT_FUNCTIONS = ["SUM", "COUNT", "COUNTA", "AVERAGE", "MAX", "MIN", "PRODUCT", "MEDIAN", "STDEV.S", "STDEV.P", "VAR.S", "VAR.P"] as const;

export type PivotFunction = (typeof PIVOT_FUNCTIONS)[number];

/** An item a filter keeps: as a source cell holds it. */
export type PivotItem = string | number | boolean;

export interface PivotFilter {
  field: string;
  /** The items kept; empty when every item is. */
  items: PivotItem[];
}

export const SHOW_VALUES_AS = ["percentOfGrandTotal", "percentOfColumnTotal", "percentOfRowTotal"] as const;

export type ShowValuesAs = (typeof SHOW_VALUES_AS)[number];

export const DATE_GROUPS = ["year", "quarter", "month"] as const;

export type DateGroup = (typeof DATE_GROUPS)[number];

export interface PivotTable {
  /** The source range as written, its sheet prefix (`Data!`) included when given. */
  source: string;
  /** The anchor cell (`H2`, its `$` dropped), and where it is. */
  at: string;
  anchor: CellCoordinates;
  rows: string[];
  columns: string[];
  values: string[];
  /** Each value field's function, in the order of `values`. */
  functions: PivotFunction[];
  /** The report filters, shown above the table; empty when there are none. */
  filters: PivotFilter[];
  /** Each row and column field's date group, in the order of `rows` and `columns`; absent when none is grouped. */
  rowGroups?: (DateGroup | null)[];
  columnGroups?: (DateGroup | null)[];
  /** Each value field's Show Values As, in the order of `values`; absent when every one shows its value. */
  showAs?: (ShowValuesAs | null)[];
}
