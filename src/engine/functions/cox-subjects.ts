/**
 * COXPH's subjects: durations and events read as KAPLANMEIER reads them, a row of covariates per subject
 * and an optional stratum, matched by position. A subject with a blank cell anywhere is left out; columns
 * of different lengths are #N/A, and a covariate that is not a number #VALUE!. Covariates too large to lay out are
 * kept as their stored cells: a subject's full row of them is #NUM!, the cap's answer. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { SparseCells, SparseGrid } from "../sparseCells";
import type { CellValue } from "../types";
import { blockKeptCells, blockShape, isSparse, type CellBlock } from "./cellBlock";
import type { CoxSubject } from "./cox-math";
import { filledRows, firstError, groupNumbers, isStored, lengthOf, subjectOf, type SubjectColumn } from "./survival-subjects";
import { allRead, type Read } from "./table-args";

const columnsOf = (grid: readonly (readonly CellValue[])[], width: number): CellValue[][] =>
  Array.from({ length: width }, (_, col) => grid.map((row) => row[col] ?? ""));

/** Each column of a stored block as its own stored cells, a place per row. */
function storedColumnsOf({ size, columns, places, values }: SparseGrid): SparseCells[] {
  const height = columns === 0 ? 0 : size / columns;
  const split = Array.from({ length: columns }, (): { places: number[]; values: CellValue[] } => ({ places: [], values: [] }));
  places.forEach((place, at) => {
    const column = split[place % columns];
    column?.places.push(Math.floor(place / columns));
    column?.values.push(values[at] ?? "");
  });
  return split.map((column) => ({ size: height, ...column }));
}

/** A stratum of 0 wherever `durations` can hold a subject. */
const noStrata = (durations: SubjectColumn): SubjectColumn =>
  isStored(durations) ? { size: durations.size, places: durations.places, values: durations.places.map(() => 0) } : durations.map(() => 0);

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
export function coxSubjects(durations: SubjectColumn, events: SubjectColumn, covariates: CellBlock, strata: SubjectColumn | null): Read<CoxSubject[]> {
  const { height, width, even } = blockShape(covariates);
  if (height !== lengthOf(durations) || !even) return NA_ERROR;
  const covariateColumns = isSparse(covariates) ? storedColumnsOf(covariates) : columnsOf(covariates, width);
  const rows = filledRows([durations, events, strata ?? noStrata(durations), ...covariateColumns]);
  if (isSpreadsheetErrorValue(rows)) return rows;
  const failed = firstError([durations, events, blockKeptCells(covariates), strata ?? []]);
  if (failed) return failed;
  return isSparse(covariates) && rows.length > 0 ? NUM_ERROR : subjectsOf(rows, width);
}

/** The subjects in some event's risk set: at or after their stratum's first event. */
export function subjectsAtRisk(subjects: readonly CoxSubject[]): CoxSubject[] {
  const firstEvents = new Map<number, number>();
  subjects
    .filter((subject) => subject.event)
    .forEach((subject) => firstEvents.set(subject.stratum, Math.min(firstEvents.get(subject.stratum) ?? Infinity, subject.duration)));
  return subjects.filter((subject) => subject.duration >= (firstEvents.get(subject.stratum) ?? Infinity));
}
