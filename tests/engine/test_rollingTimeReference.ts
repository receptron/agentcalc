// ROLLING over a duration against pandas' rolling("7D", closed=…, min_periods=…), over the irregular dates
// tests/tools/generate_rolling_time_reference.py drew: every point at a relative error of 1e-9. "#N/A" where
// the window holds fewer than min_periods points; where pandas writes NaN for a window it does fill (STDEV
// of one point, or an empty window's AVERAGE), the engine answers the function's own error.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { closeToPandas, describeReference, isCellList, pandasReference, tableAnswer } from "./pandasReference.ts";

interface RollingTimeCase {
  window: string;
  closed: string | null;
  minPeriods: number | null;
  function: string;
  dates: number[];
  values: number[];
  points: number[];
  expected: (number | string)[];
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");

const isRollingTimeCase = (value: unknown): value is RollingTimeCase =>
  typeof value === "object" &&
  value !== null &&
  "window" in value &&
  typeof value.window === "string" &&
  "function" in value &&
  typeof value.function === "string" &&
  "dates" in value &&
  isNumberList(value.dates) &&
  "values" in value &&
  isNumberList(value.values) &&
  "points" in value &&
  isNumberList(value.points) &&
  "expected" in value &&
  isCellList(value.expected);

const reference = pandasReference("rolling-time-reference.json", isRollingTimeCase);

/** What each function answers over a blank cell, as an empty window (min_periods 0) is given one. */
const EMPTY_WINDOW: Readonly<Record<string, CellValue>> = { SUM: 0, COUNT: 0, AVERAGE: "#DIV/0!", MAX: 0, MIN: 0, STDEV: "#DIV/0!", MEDIAN: "#NUM!" };
/** The error a function answers where pandas writes NaN over points it has (STDEV of one point). */
const TOO_FEW_POINTS: Readonly<Record<string, CellValue>> = { STDEV: "#DIV/0!" };

const minPeriodsOf = (each: RollingTimeCase): number => each.minPeriods ?? 1;

function formulaOf(each: RollingTimeCase): string {
  const rows = each.dates.length;
  const optional = [each.minPeriods === null ? "" : String(each.minPeriods), `A1:A${rows}`, ...(each.closed === null ? [] : [`"${each.closed}"`])];
  return `=ROLLING(B1:B${rows},"${each.window}",${each.function},${optional.join(",")})`;
}

function expectedAt(each: RollingTimeCase, point: number): CellValue | undefined {
  const points = each.points[point] ?? 0;
  if (points < minPeriodsOf(each)) return "#N/A";
  if (points === 0) return EMPTY_WINDOW[each.function];
  const expected = each.expected[point];
  return expected === "#N/A" ? TOO_FEW_POINTS[each.function] : expected;
}

const agrees = (actual: CellValue | undefined, expected: CellValue | undefined): boolean =>
  typeof expected === "number" && typeof actual === "number" ? closeToPandas(actual, expected) : actual === expected;

describeReference(
  "ROLLING over a duration against pandas",
  reference,
  (each) => `${formulaOf(each)} over ${JSON.stringify(each.dates)}`,
  (each) => {
    const answers = tableAnswer(
      () => formulaOf(each),
      each.dates.map((date, row) => [date, each.values[row] ?? null]),
    ).flat();
    assert.equal(answers.length, each.values.length, JSON.stringify(answers));
    answers.forEach((answer, point) => {
      const expected = expectedAt(each, point);
      if (each.points[point] === 0 && minPeriodsOf(each) === 0 && (each.function === "SUM" || each.function === "COUNT"))
        assert.equal(each.expected[point], 0, "pandas' sum and count of an empty window");
      assert.ok(agrees(answer, expected), `point ${point}: ${String(answer)} vs ${String(expected)}`);
    });
  },
);
