/**
 * Where GROUPBY's and PIVOTBY's aggregations go when there are several functions: across, each function
 * over every value column in turn, the functions' labels in a row above; down, a line of the answer per
 * function, its label in a column after the keys. One function without labels is laid out as before.
 */

import type { CellArray, CellValue } from "../types";

export type Aggregate = (values: CellArray, whole: CellArray) => CellValue;

/** The functions: one, or several laid out across the answer or down it, labelled when `labels` is given. */
export interface GroupFunctions {
  aggregates: Aggregate[];
  down: boolean;
  labels: CellValue[] | null;
}

export const singleFunction = (aggregate: Aggregate): GroupFunctions => ({ aggregates: [aggregate], down: false, labels: null });

/** A column of aggregates: a value column and the function over it. */
export interface AggregateColumn {
  col: number;
  aggregate: Aggregate;
}

const columnsOf = (aggregate: Aggregate, valueWidth: number): AggregateColumn[] => Array.from({ length: valueWidth }, (_, col) => ({ col, aggregate }));

/** The answer's lines of aggregate columns for each group: across, one line holding each function over
 *  every value column in turn; down, a line per function. The first line is what sort_order names. */
export const aggregateLines = (functions: GroupFunctions, valueWidth: number): AggregateColumn[][] =>
  functions.down
    ? functions.aggregates.map((aggregate) => columnsOf(aggregate, valueWidth))
    : [functions.aggregates.flatMap((aggregate) => columnsOf(aggregate, valueWidth))];

/** How many columns a label column takes after the keys: one when labelled down, else none. */
export const labelColumnWidth = (functions: GroupFunctions): number => (functions.down && functions.labels !== null ? 1 : 0);

/** The cells a line starts with after its keys: down and labelled, its function's label; else none. */
export const lineLabel = (functions: GroupFunctions, line: number): CellValue[] => (labelColumnWidth(functions) === 1 ? [functions.labels?.[line] ?? ""] : []);

/** The labels over the aggregate columns across, each over its function's value columns; null down or unlabelled. */
export const acrossLabels = (functions: GroupFunctions, valueWidth: number): CellValue[] | null =>
  functions.down || functions.labels === null ? null : functions.labels.flatMap((label) => Array.from({ length: valueWidth }, () => label));

/** Value-column field names under the aggregate columns: across, once per function; down, once. */
export const repeatedValueNames = (functions: GroupFunctions, names: readonly CellValue[]): CellValue[] =>
  functions.down ? [...names] : functions.aggregates.flatMap(() => names);
