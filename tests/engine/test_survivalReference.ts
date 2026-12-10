// KAPLANMEIER and LOGRANK.TEST against statsmodels itself, over the samples
// tests/tools/generate_survival_reference.py drew: ties between events and censorings, fractions, no
// event, only events, a censored last time, two to four groups. Numbers at a relative 1e-9; a blank
// standard error where statsmodels has NaN is #DIV/0!; a median statsmodels does not reach is #N/A.

import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { assertTableAgrees, closeToPandas, describeReference, isCellList, isNumberList, pandasReference } from "./pandasReference.ts";

interface Curve {
  times: number[];
  at_risk: number[];
  events: number[];
  survival: number[];
  std_err: (number | null)[];
  median: number | null;
}

interface SurvivalCase {
  durations: number[];
  events: number[];
  groups: (number | string | null)[];
  km: Curve;
  logrank: [number, number] | "#DIV/0!" | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isCurve = (value: unknown): value is Curve =>
  isRecord(value) &&
  ["times", "at_risk", "events", "survival"].every((key) => isNumberList(value[key])) &&
  isCellList(value["std_err"]) &&
  (value["median"] === null || typeof value["median"] === "number");

const isLogRank = (value: unknown): value is SurvivalCase["logrank"] => value === null || value === "#DIV/0!" || (isNumberList(value) && value.length === 2);

const isSurvivalCase = (value: unknown): value is SurvivalCase =>
  isRecord(value) &&
  isNumberList(value["durations"]) &&
  isNumberList(value["events"]) &&
  isCellList(value["groups"]) &&
  isCurve(value["km"]) &&
  isLogRank(value["logrank"]);

const reference = pandasReference("survival-reference.json", isSurvivalCase);

const sheetOf = (each: SurvivalCase): StoredCellValue[][] => each.durations.map((duration, at) => [duration, each.events[at] ?? "", each.groups[at] ?? ""]);
const answerOf = (each: SurvivalCase, formula: string): CellValue[][] => spilledBeside(formula, sheetOf(each));
const ranges = (each: SurvivalCase): string => {
  const last = each.durations.length;
  return `A1:A${last},B1:B${last}`;
};

/** Whether a spilled cell shows the error `code`. */
const showsError = (cell: CellValue | undefined, code: string): boolean =>
  cell === code || (typeof cell === "object" && cell !== null && "code" in cell && cell.code === code);

/** A cell against statsmodels: a number at 1e-9, null as #DIV/0!, text exactly. */
const agrees = (actual: CellValue | undefined, expected: number | string | null): boolean => {
  if (expected === null) return showsError(actual, "#DIV/0!");
  return typeof expected === "number" ? typeof actual === "number" && closeToPandas(actual, expected) : actual === expected;
};

const curveTable = ({ times, at_risk, events, survival, std_err }: Curve): (number | string | null)[][] => [
  ["time", "at_risk", "events", "survival", "std_err"],
  ...times.map((time, at) => [time, at_risk[at] ?? 0, events[at] ?? 0, survival[at] ?? 0, std_err[at] ?? null]),
];

describeReference(
  "KAPLANMEIER against statsmodels' SurvfuncRight",
  reference,
  (each) => `${each.durations.length} subjects`,
  (each) => {
    assertTableAgrees(answerOf(each, `=KAPLANMEIER(${ranges(each)})`), curveTable(each.km), agrees);
    const median = answerOf(each, `=KAPLANMEIER(${ranges(each)},,"median")`)[0]?.[0];
    if (each.km.median === null) assert.ok(showsError(median, "#N/A"), String(median));
    else assert.equal(median, each.km.median);
  },
);

describeReference(
  "LOGRANK.TEST against statsmodels' survdiff",
  { ...reference, cases: reference.cases.filter((each) => each.logrank !== null) },
  (each) => `${each.durations.length} subjects in ${new Set(each.groups).size} groups`,
  (each) => {
    const answer = answerOf(each, `=LOGRANK.TEST(${ranges(each)},C1:C${each.durations.length})`);
    const expected =
      each.logrank === "#DIV/0!"
        ? [[null]]
        : [
            ["chisq", each.logrank?.[0] ?? 0],
            ["pvalue", each.logrank?.[1] ?? 0],
          ];
    assertTableAgrees(answer, expected, agrees);
  },
);
