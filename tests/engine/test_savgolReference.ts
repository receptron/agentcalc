// SAVGOL against scipy.signal.savgol_filter and CONVOLVE against numpy.convolve over the series
// tests/tools/generate_savgol_reference.py drew: every value within closeToPandas' tolerance. SAVGOL is
// held to the filter in rational arithmetic ("exact"), which scipy agrees with to fewer digits when a
// long window and a high order cost its unscaled least squares some.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { savgolCoefficients } from "../../src/engine/functions/savgol-math.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { closeToPandas, describeReference, isNumberList, pandasReference } from "./pandasReference.ts";

interface SavgolCase {
  function: "SAVGOL";
  shape: string;
  values: number[];
  window: number;
  order: number;
  deriv: number;
  delta: number;
  mode: string;
  expected: number[];
  exact: number[];
}

interface ConvolveCase {
  function: "CONVOLVE";
  shape: string;
  a: number[];
  v: number[];
  mode: string;
  expected: number[];
}

type FilterCase = SavgolCase | ConvolveCase;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isSavgolCase = (value: Record<string, unknown>): boolean =>
  value["function"] === "SAVGOL" &&
  isNumberList(value["values"]) &&
  isNumberList(value["exact"]) &&
  ["window", "order", "deriv", "delta"].every((key) => typeof value[key] === "number");

const isConvolveCase = (value: Record<string, unknown>): boolean => value["function"] === "CONVOLVE" && isNumberList(value["a"]) && isNumberList(value["v"]);

const isFilterCase = (value: unknown): value is FilterCase =>
  isRecord(value) &&
  typeof value["shape"] === "string" &&
  typeof value["mode"] === "string" &&
  isNumberList(value["expected"]) &&
  (isSavgolCase(value) || isConvolveCase(value));

/** The answer read down a column: SAVGOL over column A, CONVOLVE over columns A and B. */
function answerOf(each: FilterCase): CellValue[] {
  if (each.function === "SAVGOL") {
    const formula = `=SAVGOL(A1:A${each.values.length},${each.window},${each.order},${each.deriv},${each.delta},"${each.mode}")`;
    return spilledBeside(
      formula,
      each.values.map((value) => [value]),
    ).flat();
  }
  const rows = Math.max(each.a.length, each.v.length);
  const formula = `=CONVOLVE(A1:A${each.a.length},B1:B${each.v.length},"${each.mode}")`;
  return spilledBeside(
    formula,
    Array.from({ length: rows }, (_, index) => [each.a[index] ?? "", each.v[index] ?? ""]),
  ).flat();
}

const nameOf = (each: FilterCase): string =>
  each.function === "SAVGOL"
    ? `SAVGOL ${each.shape}, ${each.values.length} points, window ${each.window}, order ${each.order}, deriv ${each.deriv}, delta ${each.delta}, ${each.mode}`
    : `CONVOLVE ${each.shape}, ${each.a.length} by ${each.v.length}, ${each.mode}`;

describeReference("SAVGOL and CONVOLVE against scipy and numpy", pandasReference("savgol-reference.json", isFilterCase), nameOf, (each) => {
  const answer = answerOf(each);
  assert.equal(answer.length, each.expected.length, JSON.stringify(answer));

  (each.function === "SAVGOL" ? each.exact : each.expected).forEach((expected, index) => {
    const actual = answer[index];
    assert.ok(typeof actual === "number" && closeToPandas(actual, expected), `point ${index}: ${String(actual)} vs ${expected}`);
  });
});

interface WeightsCase {
  window: number;
  order: number;
  deriv: number;
  pos: number;
  weights: number[];
}

const isWeightsCase = (value: unknown): value is WeightsCase =>
  typeof value === "object" &&
  value !== null &&
  "window" in value &&
  "order" in value &&
  "deriv" in value &&
  "pos" in value &&
  "weights" in value &&
  isNumberList(value.weights);

// Near window − 1 the weights at a window's ends cancel huge terms (Runge), so fewer digits survive there.
const FAR_FROM_INTERPOLATION = 7;
const NEAR_INTERPOLATION_SHARE = 1e-5;
const FAR_SHARE = 1e-9;

describe("SAVGOL's weights at high orders against exact arithmetic", () => {
  pandasReference("savgol-weights.json", isWeightsCase).cases.forEach((each) => {
    it(`window ${each.window}, order ${each.order}, deriv ${each.deriv}, pos ${each.pos}`, () => {
      const weights = savgolCoefficients(each.window, each.order, each.deriv, 1, each.pos);
      const largest = Math.max(...each.weights.map(Math.abs));
      const share = each.window - each.order >= FAR_FROM_INTERPOLATION ? FAR_SHARE : NEAR_INTERPOLATION_SHARE;
      weights.forEach((weight, j) => assert.ok(Math.abs(weight - (each.weights[j] ?? 0)) <= share * largest, `weight ${j}: ${weight}`));
    });
  });
});
