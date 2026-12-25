/**
 * CUMINC and GRAY.TEST: not Excel or Google Sheets functions; the Aalen-Johansen cumulative incidence of one
 * cause among competing causes, with lifelines' AalenJohansenFitter variance and interval, and Gray's test as
 * R cmprsk's cuminc gives it. The rules live in cuminc-math.ts, gray-test-math.ts and competing-risks-subjects.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { competingCohortOf, incidenceTable, isCause, type CompetingCohort } from "./competing-risks-subjects";
import { cumulativeIncidence } from "./cuminc-math";
import { grayTest } from "./gray-test-math";
import { columnArg } from "./survival";
import { filledRows, firstError, type SubjectColumn } from "./survival-subjects";
import { distinctLabels, subjectsByGroup } from "./survival-table-math";
import { booleanArg, isLeftOut, optionalNumberArg, type Read } from "./table-args";

const [DURATIONS_AT, TYPES_AT, HEADER_AT] = [0, 1, 4];
const DEFAULT_CAUSE = 1;

/** The columns and cause read, with the groups' cells when given. */
interface CohortRead {
  cohort: CompetingCohort;
  labels?: CellValue[];
}

/** The cause at `at`: 1 when left out, #VALUE! unless a whole number from 1. */
function causeArg(args: string[], context: FunctionContext, at: number): Read<number> {
  const cause = optionalNumberArg(args, context, at, DEFAULT_CAUSE);
  return isSpreadsheetErrorValue(cause) || isCause(cause) ? cause : VALUE_ERROR;
}

/** has_header first, then the columns' lengths and error cells, then the cause, then the groups and subjects. */
function cohortArg(args: string[], context: FunctionContext, causeAt: number, groupsAt: number): Read<CohortRead> {
  const hasHeader = booleanArg(args, context, HEADER_AT);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const column = (at: number): SubjectColumn => columnArg(args, context, at, hasHeader);
  const [durations, types] = [column(DURATIONS_AT), column(TYPES_AT)];
  const rows = filledRows([durations, types]);
  if (isSpreadsheetErrorValue(rows)) return rows;
  const failed = firstError([durations, types]);
  if (failed) return failed;
  const cause = causeArg(args, context, causeAt);
  if (isSpreadsheetErrorValue(cause)) return cause;
  const groups = isLeftOut(args, groupsAt) ? undefined : column(groupsAt);
  const cohort = competingCohortOf(durations, types, cause, groups);
  if (isSpreadsheetErrorValue(cohort)) return cohort;
  const grouped = groups ? filledRows([durations, types, groups]) : undefined;
  return grouped && !isSpreadsheetErrorValue(grouped) ? { cohort, labels: grouped.map((row) => row[2] ?? "") } : { cohort };
}

// CUMINC(durations, event_type, [cause], [groups], [has_header])
const cumincHandler: FunctionHandler = (args, context) => {
  const read = cohortArg(args, context, 2, 3);
  if (isSpreadsheetErrorValue(read)) return read;
  if (!read.labels) return incidenceTable([cumulativeIncidence(read.cohort.subjects)]);
  return incidenceTable(subjectsByGroup(read.cohort).map(cumulativeIncidence), distinctLabels(read.labels));
};

// GRAY.TEST(durations, event_type, groups, [cause], [has_header])
const grayTestHandler: FunctionHandler = (args, context) => {
  const read = cohortArg(args, context, 3, 2);
  if (isSpreadsheetErrorValue(read)) return read;
  const test = grayTest(read.cohort.subjects, read.cohort.groupCount);
  return isSpreadsheetErrorValue(test)
    ? test
    : [
        ["chisq", test.chisq],
        ["pvalue", test.pvalue],
        ["df", test.df],
      ];
};

[
  {
    name: "CUMINC",
    handler: cumincHandler,
    minArgs: 2,
    maxArgs: 5,
    description:
      "The Aalen-Johansen cumulative incidence of one cause among competing causes, from durations and event types (0 censored, a whole number from 1 the cause), as lifelines' AalenJohansenFitter: spills each time with an event with the number at risk, the cause's events, the other causes' events, the cumulative incidence, its variance and the 95% interval; cause defaults to 1; with groups, a row block per group; has_header TRUE skips each range's first cell; spills (not an Excel function)",
    examples: ["CUMINC(B2:B300, C2:C300)", "CUMINC(B2:B300, C2:C300, 2, D2:D300)"],
  },
  {
    name: "GRAY.TEST",
    handler: grayTestHandler,
    minArgs: 3,
    maxArgs: 5,
    description:
      "Gray's test that one cause's cumulative incidence is the same in every group, from durations, event types (0 censored, a whole number from 1 the cause) and each subject's group, as R cmprsk's cuminc: spills chisq, pvalue and df; cause defaults to 1; has_header TRUE skips each range's first cell; spills (not an Excel function)",
    examples: ["GRAY.TEST(B2:B300, C2:C300, D2:D300)", "GRAY.TEST(B2:B300, C2:C300, D2:D300, 2)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
