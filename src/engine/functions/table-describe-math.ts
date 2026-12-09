/**
 * DESCRIBE's `include` argument, as pandas' `describe(include=...)`: text columns summarised by count,
 * unique, top and freq, number columns by the rows DESCRIBE always answered (table-profile-math.ts).
 */

import { CALC_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { columnSummary, DESCRIBE_LABELS, firstError, labelled, valueCounts } from "./table-profile-math";

export const DESCRIBE_INCLUDES = ["all", "object", "number"] as const;
export type DescribeInclude = (typeof DESCRIBE_INCLUDES)[number];

const OBJECT_LABELS: readonly string[] = ["count", "unique", "top", "freq"];
/** pandas' index of `describe(include="all")`: the object rows, then the number rows, count shared. */
const ALL_LABELS: readonly string[] = [...OBJECT_LABELS, ...DESCRIBE_LABELS.slice(1)];
const NOT_APPLICABLE = "";

/** Whether a column is described as text: a non-blank cell in it is not a number (pandas' object and bool columns). */
export const isTextColumn = (cells: readonly CellValue[]): boolean => cells.some((cell) => cell !== "" && typeof cell !== "number");

/** A text column's count, unique, top and freq, its values grouped as VALUECOUNTS groups them. */
export function objectSummary(cells: readonly CellValue[]): CellValue[] {
  const ranked = valueCounts(cells, false);
  if (!Array.isArray(ranked)) return OBJECT_LABELS.map(() => ranked);
  const [top = NOT_APPLICABLE, freq = NOT_APPLICABLE] = ranked[0] ?? [];
  return [cells.filter((cell) => cell !== "").length, ranked.length, top, freq];
}

const notApplicable = (labels: readonly string[]): CellValue[] => labels.map(() => NOT_APPLICABLE);

/** A column's cells under ALL_LABELS, blank where the row does not apply to its kind. */
function allRowsOf(cells: readonly CellValue[], text: boolean): CellValue[] {
  if (text) return [...objectSummary(cells), ...notApplicable(DESCRIBE_LABELS.slice(1))];
  const [count = 0, ...spread] = columnSummary(cells);
  return [count, ...notApplicable(OBJECT_LABELS.slice(1)), ...spread];
}

interface DescribedColumn {
  cells: readonly CellValue[];
  header: CellValue;
  text: boolean;
}

const isIncluded = (include: DescribeInclude, text: boolean): boolean => include === "all" || (include === "object") === text;

/** The rows shown: those of the kinds among the columns kept. */
function shownRows(kept: readonly DescribedColumn[]): number[] {
  const hasText = kept.some((column) => column.text);
  const hasNumber = kept.some((column) => !column.text);
  const shows = (label: string): boolean => (hasText && OBJECT_LABELS.includes(label)) || (hasNumber && DESCRIBE_LABELS.includes(label));
  return ALL_LABELS.flatMap((label, row) => (shows(label) ? [row] : []));
}

/** DESCRIBE with include: the columns of the kinds asked; #CALC! when none is. */
export function describeIncluded(columns: readonly CellValue[][], include: DescribeInclude, headers?: readonly CellValue[]): CellArray | SpreadsheetError {
  const failed = firstError(columns.flat()) ?? (headers ? firstError(headers) : undefined);
  if (failed) return failed;
  const kept = columns
    .map((cells, at): DescribedColumn => ({ cells, header: headers?.[at] ?? "", text: isTextColumn(cells) }))
    .filter((column) => isIncluded(include, column.text));
  if (kept.length === 0) return CALC_ERROR;
  const rows = shownRows(kept);
  const pick = (cells: readonly CellValue[]): CellValue[] => rows.map((row) => cells[row] ?? NOT_APPLICABLE);
  const summaries = kept.map((column) => pick(allRowsOf(column.cells, column.text)));
  return labelled(pick(ALL_LABELS), summaries, headers ? kept.map((column) => column.header) : undefined);
}
