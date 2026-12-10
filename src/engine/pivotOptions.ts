/**
 * A pivot's Show Values As and date grouping, as Excel's PivotTable offers them: a value field shown as a
 * share of the grand total, of its column's total or of its row's total; a date field grouped by year,
 * quarter or month. Their names as the tool writes them, and their formula text: the two-parameter
 * function GROUPBY and PIVOTBY give a cell's values and those of its total (with PIVOTBY's relative_to
 * naming the total), and the label a date takes in its group. Pure.
 */

import { RELATIVE_TO, type RelativeTo } from "./functions/pivotRelativeTo";

export const SHOW_VALUES_AS = ["percentOfGrandTotal", "percentOfColumnTotal", "percentOfRowTotal"] as const;
export type ShowValuesAs = (typeof SHOW_VALUES_AS)[number];

export const DATE_GROUPS = ["year", "quarter", "month"] as const;
export type DateGroup = (typeof DATE_GROUPS)[number];

export const isShowValuesAs = (name: unknown): name is ShowValuesAs => SHOW_VALUES_AS.some((each) => each === name);
export const isDateGroup = (name: unknown): name is DateGroup => DATE_GROUPS.some((each) => each === name);

/** The total each Show Values As divides by, as PIVOTBY's relative_to names it. */
export const RELATIVE_TO_OF: Readonly<Record<ShowValuesAs, RelativeTo>> = {
  percentOfGrandTotal: RELATIVE_TO.grandTotal,
  percentOfColumnTotal: RELATIVE_TO.columnTotal,
  percentOfRowTotal: RELATIVE_TO.rowTotal,
};

/** The function a cell's values and its total's values are given: `aggregation` over the part, divided by it over the whole. */
export const shareFunction = (aggregation: string): string => `LAMBDA(pivot_part,pivot_whole,${aggregation}(pivot_part)/${aggregation}(pivot_whole))`;

/** The same as GROUPBY draws it, which has no relative_to and gives every cell the whole column: a row's
 *  total is the row itself, so its share is the part over itself. */
export const groupByShareFunction = (aggregation: string, showAs: ShowValuesAs): string =>
  showAs === "percentOfRowTotal" ? `LAMBDA(pivot_part,pivot_whole,${aggregation}(pivot_part)/${aggregation}(pivot_part))` : shareFunction(aggregation);

/** The label formula a date serial `serial` takes in `group`: the year (2024), `2024-Q1`, or `2024-01`. */
const LABELS: Readonly<Record<DateGroup, (serial: string) => string>> = {
  year: (serial) => `YEAR(${serial})`,
  quarter: (serial) => `YEAR(${serial})&"-Q"&ROUNDUP(MONTH(${serial})/3,0)`,
  month: (serial) => `YEAR(${serial})&"-"&TEXT(MONTH(${serial}),"00")`,
};

/** A source column (its header row first) with each date below the header replaced by its group's label; a
 *  cell that is no number, or a number no date has, is kept as it is. */
export const groupedColumn = (column: string, group: DateGroup): string =>
  `LET(pivot_dates,${column},IF(SEQUENCE(ROWS(pivot_dates))=1,pivot_dates,IF(ISNUMBER(pivot_dates),IFERROR(${LABELS[group]("pivot_dates")},pivot_dates),pivot_dates)))`;
