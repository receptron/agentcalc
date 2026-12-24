/**
 * COXPH's subjects: durations and events read as KAPLANMEIER reads them, a row of covariates per subject
 * and an optional stratum, matched by position. A subject with a blank cell anywhere is left out; columns
 * of different lengths are #N/A, and a covariate that is not a number #VALUE!. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import type { CoxSubject } from "./cox-math";
import { filledRows, firstError, groupNumbers, subjectOf } from "./survival-subjects";
import { allRead, type Read } from "./table-args";

const columnsOf = (grid: readonly (readonly CellValue[])[], width: number): CellValue[][] =>
  Array.from({ length: width }, (_, col) => grid.map((row) => row[col] ?? ""));

// The columns in order: durations, events, strata, then the covariates.
const [STRATUM_AT, COVARIATES_FROM] = [2, 3];

/** Each kept row's covariates, #VALUE! when one is not a number. */
function covariatesOf(rows: readonly CellValue[][], width: number): Read<number[][]> {
  const xs = rows.map((row) => row.slice(COVARIATES_FROM).filter((cell): cell is number => typeof cell === "number"));
  return xs.every((x) => x.length === width) ? xs : VALUE_ERROR;
}

/** The subjects of the kept rows. */
function subjectsOf(rows: readonly CellValue[][], width: number): Read<CoxSubject[]> {
  const read = allRead(rows.map(([duration, event]) => subjectOf(duration ?? "", event ?? "")));
  if (isSpreadsheetErrorValue(read)) return read;
  const xs = covariatesOf(rows, width);
  if (isSpreadsheetErrorValue(xs)) return xs;
  const { numbers } = groupNumbers(rows.map((row) => row[STRATUM_AT] ?? ""));
  return read.map(({ duration, event }, at) => ({ duration, event, stratum: numbers[at] ?? 0, x: xs[at] ?? [] }));
}

/** The subjects of the columns: durations, events, covariates (a row per subject) and optional strata. */
export function coxSubjects(
  durations: readonly CellValue[],
  events: readonly CellValue[],
  covariates: readonly (readonly CellValue[])[],
  strata: readonly CellValue[] | null,
): Read<CoxSubject[]> {
  const width = covariates[0]?.length ?? 0;
  if (covariates.length !== durations.length || covariates.some((row) => row.length !== width)) return NA_ERROR;
  const columns = [durations, events, strata ?? durations.map(() => 0), ...columnsOf(covariates, width)];
  const rows = filledRows(columns);
  if (isSpreadsheetErrorValue(rows)) return rows;
  return firstError([durations, events, covariates.flat(), strata ?? []]) ?? subjectsOf(rows, width);
}

/** The subjects in some event's risk set: at or after their stratum's first event. The others add nothing to the
 *  partial likelihood, so a covariate of theirs far from the rest must not set its column's power. */
export function subjectsAtRisk(subjects: readonly CoxSubject[]): CoxSubject[] {
  const firstEvents = new Map<number, number>();
  subjects
    .filter((subject) => subject.event)
    .forEach((subject) => firstEvents.set(subject.stratum, Math.min(firstEvents.get(subject.stratum) ?? Infinity, subject.duration)));
  return subjects.filter((subject) => subject.duration >= (firstEvents.get(subject.stratum) ?? Infinity));
}
