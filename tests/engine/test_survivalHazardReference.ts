// NELSONAALEN and RMST against lifelines itself, over the samples tests/tools/generate_survival_hazard_reference.py
// drew: ties between events and censorings, fractions, no event, only events, horizons at 0, inside the data,
// at an event time and past the last time. Numbers at a relative 1e-9; RMST's variance against the second moment summed
// exactly over lifelines' own Kaplan-Meier steps (lifelines integrates it with quad, which misses on a step curve).

import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { assertTableAgrees, closeToPandas, describeReference, isCellList, isNumberList, pandasReference } from "./pandasReference.ts";

interface Hazard {
  times: number[];
  at_risk: number[];
  events: number[];
  cumulative_hazard: number[];
  variance: number[];
  lower: number[];
  upper: number[];
}

interface HazardCase {
  durations: number[];
  events: number[];
  groups: (number | string)[];
  horizon: number;
  smoothed: Hazard;
  discrete: Hazard;
  rmst: number[];
  rmst_groups: (number | string)[][];
}

const HAZARD_KEYS = ["times", "at_risk", "events", "cumulative_hazard", "variance", "lower", "upper"];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isHazard = (value: unknown): value is Hazard => isRecord(value) && HAZARD_KEYS.every((key) => isNumberList(value[key]));
const isLabels = (value: unknown): value is (number | string)[] => isCellList(value) && value.every((cell) => cell !== null);

const isHazardCase = (value: unknown): value is HazardCase =>
  isRecord(value) &&
  isNumberList(value["durations"]) &&
  isNumberList(value["events"]) &&
  isLabels(value["groups"]) &&
  typeof value["horizon"] === "number" &&
  isHazard(value["smoothed"]) &&
  isHazard(value["discrete"]) &&
  isNumberList(value["rmst"]) &&
  Array.isArray(value["rmst_groups"]) &&
  value["rmst_groups"].every(isLabels);

const reference = pandasReference("survival-hazard-reference.json", isHazardCase);

const sheetOf = (each: HazardCase): StoredCellValue[][] => each.durations.map((duration, at) => [duration, each.events[at] ?? "", each.groups[at] ?? ""]);
const answerOf = (each: HazardCase, formula: string): CellValue[][] => spilledBeside(formula, sheetOf(each));
const range = (each: HazardCase, column: string): string => `${column}1:${column}${each.durations.length}`;

const agrees = (actual: CellValue | undefined, expected: number | string | null): boolean =>
  typeof expected === "number" ? typeof actual === "number" && closeToPandas(actual, expected) : actual === expected;

const hazardTable = ({ times, at_risk, events, cumulative_hazard, variance, lower, upper }: Hazard): (number | string)[][] => [
  ["time", "at_risk", "events", "cumulative_hazard", "variance", "lower_95", "upper_95"],
  ...times.map((time, at) => [time, at_risk[at] ?? 0, events[at] ?? 0, cumulative_hazard[at] ?? 0, variance[at] ?? 0, lower[at] ?? 0, upper[at] ?? 0]),
];

describeReference(
  "NELSONAALEN against lifelines' NelsonAalenFitter",
  reference,
  (each) => `${each.durations.length} subjects`,
  (each) => {
    const columns = `${range(each, "A")},${range(each, "B")}`;
    assertTableAgrees(answerOf(each, `=NELSONAALEN(${columns})`), hazardTable(each.smoothed), agrees);
    assertTableAgrees(answerOf(each, `=NELSONAALEN(${columns},,FALSE)`), hazardTable(each.discrete), agrees);
  },
);

describeReference(
  "RMST against lifelines' restricted_mean_survival_time",
  reference,
  (each) => `${each.durations.length} subjects to ${each.horizon}`,
  (each) => {
    const columns = `${range(each, "A")},${range(each, "B")},${each.horizon}`;
    const [mean = 0, variance = 0] = each.rmst;
    const whole = answerOf(each, `=RMST(${columns})`);
    assert.equal(whole[0]?.[0], "rmst");
    assert.ok(agrees(whole[0]?.[1], mean), `${String(whole[0]?.[1])} vs ${mean}`);
    assert.ok(agrees(whole[1]?.[1], variance), `${String(whole[1]?.[1])} vs ${variance}`);
    const grouped = answerOf(each, `=RMST(${columns},${range(each, "C")})`);
    assertTableAgrees(grouped, [["group", "rmst", "variance"], ...each.rmst_groups], agrees);
  },
);
