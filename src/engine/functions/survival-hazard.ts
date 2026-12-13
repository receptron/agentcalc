/**
 * NELSONAALEN and RMST: not Excel or Google Sheets functions; lifelines' NelsonAalenFitter and
 * restricted_mean_survival_time on a Kaplan-Meier fit. The rules live in nelson-aalen-math.ts,
 * rmst-math.ts and survival-table-math.ts; durations and events are read as KAPLANMEIER reads them.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { nelsonAalen } from "./nelson-aalen-math";
import { cohortOf, filledRows, type Cohort } from "./survival-subjects";
import { columnArg } from "./survival";
import { hazardTable, restrictedMeanAnswer } from "./survival-table-math";
import { booleanArg, isLeftOut, numberArg, type Read } from "./table-args";

const [DURATIONS_AT, EVENTS_AT] = [0, 1];

/** The columns of durations, events and (when `groupsAt` is given) groups, has_header at `headerAt`. */
function columnsArg(args: string[], context: FunctionContext, headerAt: number, groupsAt?: number): Read<CellValue[][]> {
  const hasHeader = booleanArg(args, context, headerAt);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const at = groupsAt === undefined || isLeftOut(args, groupsAt) ? [DURATIONS_AT, EVENTS_AT] : [DURATIONS_AT, EVENTS_AT, groupsAt];
  return at.map((index) => columnArg(args, context, index, hasHeader));
}

const cohortOfColumns = ([durations = [], events = [], groups]: CellValue[][]): Read<Cohort> => cohortOf(durations, events, groups);

// NELSONAALEN(durations, events, [has_header], [smoothing])
const nelsonAalenHandler: FunctionHandler = (args, context) => {
  const columns = columnsArg(args, context, 2);
  if (isSpreadsheetErrorValue(columns)) return columns;
  const cohort = cohortOfColumns(columns);
  if (isSpreadsheetErrorValue(cohort)) return cohort;
  const smoothed = booleanArg(args, context, 3, true);
  return isSpreadsheetErrorValue(smoothed) ? smoothed : hazardTable(nelsonAalen(cohort.subjects, smoothed));
};

// RMST(durations, events, horizon, [groups], [has_header])
const restrictedMeanHandler: FunctionHandler = (args, context) => {
  const columns = columnsArg(args, context, 4, 3);
  if (isSpreadsheetErrorValue(columns)) return columns;
  const ungrouped = cohortOfColumns(columns.slice(0, 2));
  if (isSpreadsheetErrorValue(ungrouped)) return ungrouped;
  const horizon = numberArg(args, context, 2);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const cohort = columns.length < 3 ? ungrouped : cohortOfColumns(columns);
  if (isSpreadsheetErrorValue(cohort)) return cohort;
  const rows = filledRows(columns);
  const labels = isSpreadsheetErrorValue(rows) || columns.length < 3 ? undefined : rows.map((row) => row[2] ?? "");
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
