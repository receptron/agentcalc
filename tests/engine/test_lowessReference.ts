// LOWESS against statsmodels' lowess over the series tests/tools/generate_lowess_reference.py drew:
// every fitted value within closeToPandas' tolerance, in the order of the points. Where a pass fits
// the points to within rounding, the robustness weights that follow are rounding noise
// ("rounding_decides"), and only a finite fit per point is required.

import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { closeToPandas, describeReference, isNumberList, pandasReference } from "./pandasReference.ts";

interface LowessCase {
  shape: string;
  x: number[];
  y: number[];
  frac: number;
  it: number;
  delta: number;
  fitted: number[];
  rounding_decides: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isLowessCase = (value: unknown): value is LowessCase =>
  isRecord(value) &&
  typeof value["shape"] === "string" &&
  isNumberList(value["x"]) &&
  isNumberList(value["y"]) &&
  isNumberList(value["fitted"]) &&
  typeof value["rounding_decides"] === "boolean" &&
  ["frac", "it", "delta"].every((key) => typeof value[key] === "number");

/** The formula over y down column A and x down column B. */
const formula = ({ x, frac, it, delta }: LowessCase): string => `=LOWESS(A1:A${x.length},B1:B${x.length},${frac},${it},${delta})`;

describeReference(
  "LOWESS against statsmodels",
  pandasReference("lowess-reference.json", isLowessCase),
  (each) => `${each.shape}, ${each.x.length} points, frac ${each.frac}, it ${each.it}, delta ${each.delta}${each.rounding_decides ? ", rounding decides" : ""}`,
  (each) => {
    const answer = spilledBeside(
      formula(each),
      each.y.map((y, index) => [y, each.x[index] ?? 0]),
    ).flat();
    assert.equal(answer.length, each.fitted.length);
    each.fitted.forEach((expected, index) => {
      const actual = answer[index];
      const agrees = typeof actual === "number" && (each.rounding_decides ? Number.isFinite(actual) : closeToPandas(actual, expected));
      assert.ok(agrees, `point ${index}: ${String(actual)} vs ${expected}`);
    });
  },
);
