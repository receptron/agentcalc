/**
 * The subjects of KAPLANMEIER and LOGRANK.TEST from their columns: durations, event flags and (for the
 * log-rank test) groups, matched by position. A subject with a blank cell is left out. A column read from a
 * reference too large to lay out is kept as its stored cells (sparseCells.ts), so only their places can hold one.
 */

import { fitsInSheet } from "../cellArray";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { cellAt, type SparseCells } from "../sparseCells";
import type { CellArray, CellValue } from "../types";
import { allRead, type Read } from "./table-args";
import { exactIdentity } from "./table-reshape-math";
import type { GroupedSubject, SurvivalStep } from "./survival-math";

/** The subjects, and how many groups they fall in. */
export interface Cohort {
  subjects: GroupedSubject[];
  groupCount: number;
}

/** A duration: a number at or above 0; below 0 #NUM!, anything else #VALUE!. */
export function durationOf(cell: CellValue): Read<number> {
  if (typeof cell !== "number") return VALUE_ERROR;
  return cell >= 0 ? cell : NUM_ERROR;
}

/** An event flag: 1 or TRUE the event, 0 or FALSE censored; anything else #VALUE!. */
function eventOf(cell: CellValue): Read<boolean> {
  if (typeof cell === "boolean") return cell;
  return cell === 0 || cell === 1 ? cell === 1 : VALUE_ERROR;
}

/** A column laid out place by place, or the stored cells of one too large to lay out. */
export type SubjectColumn = readonly CellValue[] | SparseCells;

export const isStored = (column: SubjectColumn): column is SparseCells => "places" in column;
export const lengthOf = (column: SubjectColumn): number => (isStored(column) ? column.size : column.length);
const cellsOf = (column: SubjectColumn): readonly CellValue[] => (isStored(column) ? column.values : column);
export const readerOf = (column: SubjectColumn): ((place: number) => CellValue) => (isStored(column) ? cellAt(column) : (place) => column[place] ?? "");

/** The places a filled row can be at: a stored column is blank off its kept places, so the one keeping fewest
 *  bounds them by the cells stored. */
function candidatePlaces(columns: readonly SubjectColumn[], length: number): readonly number[] {
  const stored = columns.filter(isStored).map((column) => column.places);
  const fewest = stored.reduce<readonly number[] | undefined>(
    (least, places) => (least === undefined || places.length < least.length ? places : least),
    undefined,
  );
  return fewest ?? Array.from({ length }, (_, place) => place);
}

/** The rows (one cell per column) whose cells are all filled, or #N/A when the columns differ in length. */
export function filledRows(columns: readonly SubjectColumn[]): Read<CellValue[][]> {
  const length = lengthOf(columns[0] ?? []);
  if (columns.some((column) => lengthOf(column) !== length)) return NA_ERROR;
  const readers = columns.map(readerOf);
  const filled = candidatePlaces(columns, length).filter((place) => readers.every((at) => at(place) !== ""));
  return filled.map((place) => readers.map((at) => at(place)));
}

/** The first error cell, column by column in argument order. */
export const firstError = (columns: readonly SubjectColumn[]): SpreadsheetError | undefined =>
  columns.flatMap(cellsOf).find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell));

/** Each group's number, in order of first appearance, told apart exactly (1 and "1" differ). */
export function groupNumbers(groups: readonly CellValue[]): { numbers: number[]; count: number } {
  const seen = new Map<string, number>();
  const numbers = groups.map((group) => {
    const identity = exactIdentity(group);
    if (!seen.has(identity)) seen.set(identity, seen.size);
    return seen.get(identity) ?? 0;
  });
  return { numbers, count: seen.size };
}

/** The cohort of durations, events and optional groups (all one group when left out). */
export function cohortOf(durations: SubjectColumn, events: SubjectColumn, groups?: SubjectColumn): Read<Cohort> {
  const columns = groups ? [durations, events, groups] : [durations, events];
  const rows = filledRows(columns);
  if (isSpreadsheetErrorValue(rows)) return rows;
  const failed = firstError(columns);
  if (failed) return failed;
  const read = allRead(rows.map(([duration, event]) => subjectOf(duration ?? "", event ?? "")));
  if (isSpreadsheetErrorValue(read)) return read;
  const { numbers, count } = groupNumbers(rows.map((row) => (groups ? (row[2] ?? "") : "")));
  return { subjects: read.map(({ duration, event }, at) => ({ duration, event, group: numbers[at] ?? 0 })), groupCount: count };
}

/** One subject's duration and event, the first refusal among them. */
export function subjectOf(duration: CellValue, event: CellValue): Read<{ duration: number; event: boolean }> {
  const time = durationOf(duration);
  if (isSpreadsheetErrorValue(time)) return time;
  const happened = eventOf(event);
  return isSpreadsheetErrorValue(happened) ? happened : { duration: time, event: happened };
}

/** KAPLANMEIER's columns. */
const SURVIVAL_HEADER: readonly CellValue[] = ["time", "at_risk", "events", "survival", "std_err"];

/** The curve as a table: the header, then a row per event time; a standard error statsmodels has as NaN
 *  is #DIV/0!. #NUM! past the sheet. */
export function survivalTable(steps: readonly SurvivalStep[]): CellArray | SpreadsheetError {
  if (!fitsInSheet(steps.length + 1, SURVIVAL_HEADER.length)) return NUM_ERROR;
  const rows = steps.map(({ time, atRisk, events, survival, stdErr }): CellValue[] => [time, atRisk, events, survival, stdErr ?? DIV_ZERO_ERROR]);
  return [[...SURVIVAL_HEADER], ...rows];
}
