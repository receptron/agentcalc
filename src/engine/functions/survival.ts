/**
 * KAPLANMEIER and LOGRANK.TEST: not Excel or Google Sheets functions; statsmodels' SurvfuncRight (the
 * Kaplan-Meier curve and its median) and survdiff (the log-rank test). The rules live in
 * survival-math.ts, logrank-math.ts and survival-subjects.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR } from "../spreadsheet-errors";
import { logRank } from "./logrank-math";
import { kaplanMeier, medianSurvival } from "./survival-math";
import { cohortOf, survivalTable, type Cohort, type SubjectColumn } from "./survival-subjects";
import { oversizedCells } from "./pairSides";
import { cellsPast } from "../sparseCells";
import { booleanArg, cellGrid, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const [DURATIONS_AT, EVENTS_AT, GROUPS_AT] = [0, 1, 2];
const PARTS = ["table", "median"] as const;

/** A column argument's cells in reading order, its first cell left out under a header; a reference too large to lay
 *  out is kept as its stored cells. */
export function columnArg(args: string[], context: FunctionContext, at: number, hasHeader: boolean): SubjectColumn {
  const skip = hasHeader ? 1 : 0;
  const stored = oversizedCells(requiredArg(context, args, at), context);
  return stored ? cellsPast(stored, skip) : cellGrid(args, context, at).flat().slice(skip);
}

/** The cohort of the durations, events and (with `withGroups`) groups arguments, has_header at `headerAt`. */
function cohortArg(args: string[], context: FunctionContext, headerAt: number, withGroups: boolean): Read<Cohort> {
  const hasHeader = booleanArg(args, context, headerAt);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const column = (at: number): SubjectColumn => columnArg(args, context, at, hasHeader);
  return cohortOf(column(DURATIONS_AT), column(EVENTS_AT), withGroups ? column(GROUPS_AT) : undefined);
}

// KAPLANMEIER(durations, events, [has_header], [part])
const kaplanMeierHandler: FunctionHandler = (args, context) => {
  const cohort = cohortArg(args, context, 2, false);
  if (isSpreadsheetErrorValue(cohort)) return cohort;
  const part = wordArg(args, context, 3, PARTS, "table");
  if (isSpreadsheetErrorValue(part)) return part;
  const steps = kaplanMeier(cohort.subjects);
  return part === "table" ? survivalTable(steps) : (medianSurvival(steps) ?? NA_ERROR);
};

// LOGRANK.TEST(durations, events, groups, [has_header])
const logRankHandler: FunctionHandler = (args, context) => {
  const cohort = cohortArg(args, context, 3, true);
  if (isSpreadsheetErrorValue(cohort)) return cohort;
  const test = logRank(cohort.subjects, cohort.groupCount);
  return isSpreadsheetErrorValue(test)
    ? test
    : [
        ["chisq", test.chisq],
        ["pvalue", test.pvalue],
      ];
};

[
  {
    name: "KAPLANMEIER",
    handler: kaplanMeierHandler,
    minArgs: 2,
    maxArgs: 4,
    description:
      "The Kaplan-Meier survival curve of durations, events 1 (the event) or 0 (censored), as statsmodels' SurvfuncRight: spills each event time with the number at risk, the events, the survival probability and its Greenwood standard error; part \"median\" answers the median survival time (#N/A when the curve never goes below one half); has_header TRUE skips each range's first cell; spills (not an Excel function)",
    examples: ["KAPLANMEIER(B2:B200, C2:C200)", 'KAPLANMEIER(B1:B200, C1:C200, TRUE, "median")'],
  },
  {
    name: "LOGRANK.TEST",
    handler: logRankHandler,
    minArgs: 3,
    maxArgs: 4,
    description:
      "The log-rank test that two or more groups have the same survival, from durations, events 1 (the event) or 0 (censored) and each subject's group, as statsmodels' survdiff: spills chisq and pvalue; has_header TRUE skips each range's first cell; spills (not an Excel function)",
    examples: ["LOGRANK.TEST(B2:B200, C2:C200, D2:D200)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
