// CONFORMAL.INTERVAL and CONFORMAL.SET against MAPIE 1.6.0 itself (SplitConformalRegressor,
// ConformalizedQuantileRegressor, SplitConformalClassifier), refusals included. Fixture:
// tests/tools/generate_conformal_reference.py.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import type { CellValue } from "../../src/engine/types.ts";

const AGREEMENT = 1e-12;
/** A case MAPIE raises for (too few calibration points for α, probabilities not summing to 1, a split residual that
 *  misses its value when added back) is #NUM!. */
const REFUSED = [["#NUM!"]];

interface IntervalCase {
  kind: "interval";
  method: string;
  alpha: number;
  actual: number[];
  calibration: number[] | number[][];
  fresh: number[] | number[][];
  bounds?: number[][];
  refused?: true;
}

interface SetCase {
  kind: "set";
  alpha: number;
  labels: number[];
  calibration: number[][];
  fresh: number[][];
  sets?: boolean[][];
  refused?: true;
}

type ConformalCase = IntervalCase | SetCase;

const isConformalCase = (value: unknown): value is ConformalCase =>
  isObject(value) && ["interval", "set"].includes(String(Reflect.get(value, "kind"))) && typeof Reflect.get(value, "alpha") === "number";
const isIntervalCase = (value: ConformalCase): value is IntervalCase => value.kind === "interval";

const asRows = (values: readonly (number | readonly number[])[]): number[][] => values.map((value) => (typeof value === "number" ? [value] : [...value]));
const literal = (values: readonly (number | readonly number[])[]): string =>
  `{${asRows(values)
    .map((row) => row.join(","))
    .join(";")}}`;
const spilled = (formula: string): CellValue[][] => spilledBeside(formula, [[0]]);

function close(actual: CellValue | undefined, expected: number, label: string): void {
  assert.ok(
    typeof actual === "number" && Math.abs(actual - expected) <= AGREEMENT * Math.max(1, Math.abs(expected)),
    `${label}: ${String(actual)} vs ${expected}`,
  );
}

function checkInterval(testCase: IntervalCase): void {
  const arguments_ = [literal(testCase.actual), literal(testCase.calibration), literal(testCase.fresh), testCase.alpha, `"${testCase.method}"`];
  const answer = spilled(`=CONFORMAL.INTERVAL(${arguments_.join(", ")})`);
  if (testCase.bounds === undefined) return assert.deepEqual(answer, REFUSED);
  assert.equal(answer.length, testCase.bounds.length);
  testCase.bounds.forEach(([lower = 0, upper = 0], r) => {
    close(answer[r]?.[0], lower, `${testCase.method} lower ${r}`);
    close(answer[r]?.[1], upper, `${testCase.method} upper ${r}`);
  });
}

function checkSet(testCase: SetCase): void {
  const arguments_ = [literal(testCase.labels), literal(testCase.calibration), literal(testCase.fresh), testCase.alpha];
  assert.deepEqual(spilled(`=CONFORMAL.SET(${arguments_.join(", ")})`), testCase.sets ?? REFUSED);
}

describe("conformal prediction against MAPIE", () => {
  referenceCases("conformal-reference.json", isConformalCase).forEach((testCase, at) => {
    it(`case ${at} (${isIntervalCase(testCase) ? testCase.method : "set"})`, () => {
      if (isIntervalCase(testCase)) checkInterval(testCase);
      else checkSet(testCase);
    });
  });
});
