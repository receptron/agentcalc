/**
 * The subjects of CUMINC and GRAY.TEST from their columns: durations as KAPLANMEIER reads them, event types
 * (0 censored, a whole number from 1 a cause; TRUE and FALSE as 1 and 0) and optional groups, matched by
 * position. A subject with a blank cell is left out.
 */

import { fitsInSheet } from "../cellArray";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import type { CompetingSubject, Exit } from "./competing-risks-math";
import type { IncidenceStep } from "./cuminc-math";
import { durationOf, filledRows, firstError, groupNumbers } from "./survival-subjects";
import { allRead, type Read } from "./table-args";

/** The subjects, and how many groups they fall in. */
export interface CompetingCohort {
  subjects: CompetingSubject[];
  groupCount: number;
}

/** An event type: 0 or FALSE censored, a whole number from 1 (TRUE is 1) a cause; anything else #VALUE!. */
function eventTypeOf(cell: CellValue): Read<number> {
  if (typeof cell === "boolean") return cell ? 1 : 0;
  return typeof cell === "number" && Number.isInteger(cell) && cell >= 0 ? cell : VALUE_ERROR;
}

/** Whether a cause is a whole number from 1. */
export const isCause = (value: number): boolean => Number.isInteger(value) && value >= 1;

/** How a subject with `eventType` left, the cause being `cause`. */
const exitOf = (eventType: number, cause: number): Exit => {
  if (eventType === 0) return "censored";
  return eventType === cause ? "cause" : "competing";
};

/** One subject's duration and exit, the first refusal among them. */
function subjectOf(duration: CellValue, eventType: CellValue, cause: number): Read<{ duration: number; exit: Exit }> {
  const time = durationOf(duration);
  if (isSpreadsheetErrorValue(time)) return time;
  const type = eventTypeOf(eventType);
  return isSpreadsheetErrorValue(type) ? type : { duration: time, exit: exitOf(type, cause) };
}

/** The cohort of durations, event types and optional groups (all one group when left out). */
export function competingCohortOf(
  durations: readonly CellValue[],
  types: readonly CellValue[],
  cause: number,
  groups?: readonly CellValue[],
): Read<CompetingCohort> {
  const columns = groups ? [durations, types, groups] : [durations, types];
  const rows = filledRows(columns);
  if (isSpreadsheetErrorValue(rows)) return rows;
  const failed = firstError(columns);
  if (failed) return failed;
  const read = allRead(rows.map(([duration, type]) => subjectOf(duration ?? "", type ?? "", cause)));
  if (isSpreadsheetErrorValue(read)) return read;
  const { numbers, count } = groupNumbers(rows.map((row) => (groups ? (row[2] ?? "") : "")));
  return { subjects: read.map(({ duration, exit }, at) => ({ duration, exit, group: numbers[at] ?? 0 })), groupCount: count };
}

const INCIDENCE_HEADER: readonly CellValue[] = ["time", "at_risk", "events", "competing", "cumulative_incidence", "variance", "lower_95", "upper_95"];

/** One row of the curve; a bound log(-log F) cannot give (F at 0 or 1) is #DIV/0!. */
const incidenceRow = ({ time, atRisk, events, competing, incidence, variance, lower, upper }: IncidenceStep): CellValue[] => [
  time,
  atRisk,
  events,
  competing,
  incidence,
  variance,
  lower ?? DIV_ZERO_ERROR,
  upper ?? DIV_ZERO_ERROR,
];

/** CUMINC's table: the header, then a row per time, each prefixed by its group's label when `labels` is given
 *  (`curves` then holds a curve per group, in order of first appearance); #NUM! past the sheet. */
export function incidenceTable(curves: readonly IncidenceStep[][], labels?: readonly CellValue[]): CellArray | SpreadsheetError {
  const rows = curves.flatMap((curve, group) => curve.map((step) => (labels ? [labels[group] ?? "", ...incidenceRow(step)] : incidenceRow(step))));
  const header = labels ? ["group", ...INCIDENCE_HEADER] : [...INCIDENCE_HEADER];
  return fitsInSheet(rows.length + 1, header.length) ? [header, ...rows] : NUM_ERROR;
}
