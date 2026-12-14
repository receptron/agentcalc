/**
 * NELSONAALEN and RMST: not Excel or Google Sheets functions; lifelines' NelsonAalenFitter and
 * restricted_mean_survival_time on a Kaplan-Meier fit. The rules live in nelson-aalen-math.ts,
 * rmst-math.ts and survival-table-math.ts; durations and events are read as KAPLANMEIER reads them.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { nelsonAalen } from "./nelson-aalen-math";
import { cohortOf, filledRows, firstError } from "./survival-subjects";
import { columnArg } from "./survival";
import { hazardTable, restrictedMeanAnswer } from "./survival-table-math";
import { booleanArg, isLeftOut, numberArg, type Read } from "./table-args";

const [DURATIONS_AT, EVENTS_AT, GROUPS_AT] = [0, 1, 3];

/** A reader of the column arguments, has_header at `headerAt` read first, as KAPLANMEIER reads it. */
function columnReader(args: string[], context: FunctionContext, headerAt: number): Read<(at: number) => CellValue[]> {
  const hasHeader = booleanArg(args, context, headerAt);
  return isSpreadsheetErrorValue(hasHeader) ? hasHeader : (at: number) => columnArg(args, context, at, hasHeader);
}

// NELSONAALEN(durations, events, [has_header], [smoothing])
const nelsonAalenHandler: FunctionHandler = (args, context) => {
  const column = columnReader(args, context, 2);
  if (isSpreadsheetErrorValue(column)) return column;
  const cohort = cohortOf(column(DURATIONS_AT), column(EVENTS_AT));
  if (isSpreadsheetErrorValue(cohort)) return cohort;
  const smoothed = booleanArg(args, context, 3, true);
  return isSpreadsheetErrorValue(smoothed) ? smoothed : hazardTable(nelsonAalen(cohort.subjects, smoothed));
};

/** What cohortOf answers before it reads a subject: #N/A for columns of different lengths, then the first error cell. */
function columnsProblem(columns: readonly (readonly CellValue[])[]): SpreadsheetError | undefined {
  const rows = filledRows(columns);
  return isSpreadsheetErrorValue(rows) ? rows : firstError(columns);
}

/** RMST's horizon: #NUM! below 0, decided before groups are read. */
function horizonArg(args: string[], context: FunctionContext): Read<number> {
  const horizon = numberArg(args, context, 2);
  return !isSpreadsheetErrorValue(horizon) && horizon < 0 ? NUM_ERROR : horizon;
}

// RMST(durations, events, horizon, [groups], [has_header])
const restrictedMeanHandler: FunctionHandler = (args, context) => {
  const column = columnReader(args, context, 4);
  if (isSpreadsheetErrorValue(column)) return column;
  const [durations, events] = [column(DURATIONS_AT), column(EVENTS_AT)];
  const failed = columnsProblem([durations, events]);
  if (failed) return failed;
  const horizon = horizonArg(args, context);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const groups = isLeftOut(args, GROUPS_AT) ? undefined : column(GROUPS_AT);
  const cohort = cohortOf(durations, events, groups);
  if (isSpreadsheetErrorValue(cohort)) return cohort;
  const rows = groups ? filledRows([durations, events, groups]) : undefined;
  const labels = rows && !isSpreadsheetErrorValue(rows) ? rows.map((row) => row[2] ?? "") : undefined;
  return restrictedMeanAnswer(cohort, horizon, labels);
};

[
  {
    name: "NELSONAALEN",
    handler: nelsonAalenHandler,
    minArgs: 2,
    maxArgs: 4,
    description:
      "The Nelson-Aalen cumulative hazard of durations, events 1 (the event) or 0 (censored), as lifelines' NelsonAalenFitter: spills each event time with the number at risk, the events, the cumulative hazard, its variance and the 95% interval; smoothing FALSE adds d/n at a time with tied events instead of lifelines' default 1/n + 1/(n-1) + …; has_header TRUE skips each range's first cell; spills (not an Excel function)",
    examples: ["NELSONAALEN(B2:B200, C2:C200)", "NELSONAALEN(B1:B200, C1:C200, TRUE, FALSE)"],
  },
  {
    name: "RMST",
    handler: restrictedMeanHandler,
    minArgs: 3,
    maxArgs: 5,
    description:
      "The restricted mean survival time up to horizon, the area under the Kaplan-Meier curve, as lifelines' restricted_mean_survival_time: spills rmst and the variance of the survival time cut at horizon; with groups, a row per group in order of first appearance; has_header TRUE skips each range's first cell; spills (not an Excel function)",
    examples: ["RMST(B2:B400, C2:C400, 365)", "RMST(B2:B400, C2:C400, 365, D2:D400)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
