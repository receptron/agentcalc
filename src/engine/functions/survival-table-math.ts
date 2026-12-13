/**
 * NELSONAALEN's and RMST's answers laid out: a header and a row per event time, or rmst and variance per
 * group (labels in order of first appearance).
 */

import { fitsInSheet } from "../cellArray";
import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import type { HazardStep } from "./nelson-aalen-math";
import { restrictedMean } from "./rmst-math";
import type { Cohort } from "./survival-subjects";
import { groupNumbers } from "./survival-subjects";

const HAZARD_HEADER: readonly CellValue[] = ["time", "at_risk", "events", "cumulative_hazard", "variance", "lower_95", "upper_95"];

/** The cumulative hazard as a table: the header, then a row per event time; #NUM! past the sheet. */
export function hazardTable(steps: readonly HazardStep[]): CellArray | SpreadsheetError {
  if (!fitsInSheet(steps.length + 1, HAZARD_HEADER.length)) return NUM_ERROR;
  const rows = steps.map(({ time, atRisk, events, cumulativeHazard, variance, lower, upper }): CellValue[] => [
    time,
    atRisk,
    events,
    cumulativeHazard,
    variance,
    lower,
    upper,
  ]);
  return [[...HAZARD_HEADER], ...rows];
}

/** Each group's first label, in order of first appearance. */
function distinctLabels(labels: readonly CellValue[]): CellValue[] {
  const { numbers } = groupNumbers(labels);
  return labels.filter((_label, at) => numbers.indexOf(numbers[at] ?? 0) === at);
}

/** RMST's answer: rmst and variance, or with `labels` a header and a row per group. A horizon below 0
 *  is #NUM!; no subject is #DIV/0!. */
export function restrictedMeanAnswer(cohort: Cohort, horizon: number, labels?: readonly CellValue[]): CellArray | SpreadsheetError {
  if (horizon < 0) return NUM_ERROR;
  if (cohort.subjects.length === 0) return DIV_ZERO_ERROR;
  if (!labels) {
    const { rmst, variance } = restrictedMean(cohort.subjects, horizon);
    return [
      ["rmst", rmst],
      ["variance", variance],
    ];
  }
  const rows = distinctLabels(labels).map((label, group): CellValue[] => {
    const { rmst, variance } = restrictedMean(
      cohort.subjects.filter((subject) => subject.group === group),
      horizon,
    );
    return [label, rmst, variance];
  });
  return [["group", "rmst", "variance"], ...rows];
}
