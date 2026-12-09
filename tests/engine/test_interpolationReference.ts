// INTERP and SPLINE against numpy and scipy themselves, over the known points
// tests/tools/generate_interpolation_reference.py drew: each x's answer at a relative error of 1e-9.

import assert from "node:assert/strict";
import type { StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { closeToPandas, describeReference, pandasReference } from "./pandasReference.ts";

interface InterpolationCase {
  formula: "INTERP" | "SPLINE";
  boundary?: string;
  knownX: number[];
  knownY: number[];
  x: number[];
  expected: number[];
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");

const isInterpolationCase = (value: unknown): value is InterpolationCase =>
  typeof value === "object" &&
  value !== null &&
  "formula" in value &&
  (value.formula === "INTERP" || value.formula === "SPLINE") &&
  "knownX" in value &&
  isNumberList(value.knownX) &&
  "knownY" in value &&
  isNumberList(value.knownY) &&
  "x" in value &&
  isNumberList(value.x) &&
  "expected" in value &&
  isNumberList(value.expected);

const reference = pandasReference("interpolation-reference.json", isInterpolationCase);

/** The case's call over known x in column A, known y in column B and the x asked in column C. */
const formulaOf = (each: InterpolationCase): string => {
  const boundary = each.boundary === undefined ? "" : `,"${each.boundary}"`;
  return `=${each.formula}(C1:C${each.x.length},A1:A${each.knownX.length},B1:B${each.knownY.length}${boundary})`;
};

/** The three columns side by side, a shorter one padded with blank cells. */
const sheetOf = (each: InterpolationCase): StoredCellValue[][] =>
  Array.from({ length: Math.max(each.knownX.length, each.x.length) }, (_, row) => [each.knownX[row] ?? "", each.knownY[row] ?? "", each.x[row] ?? ""]);

describeReference(
  "INTERP and SPLINE against numpy and scipy",
  reference,
  (each) => `${formulaOf(each)} at ${JSON.stringify(each.x)} over ${JSON.stringify(each.knownX)}`,
  (each) => {
    const answers = spilledBeside(formulaOf(each), sheetOf(each)).map((row) => row[0]);
    assert.equal(answers.length, each.expected.length, JSON.stringify(answers));
    each.expected.forEach((expected, point) => {
      const actual = answers[point];
      assert.ok(typeof actual === "number" && closeToPandas(actual, expected), `x ${each.x[point]}: ${String(actual)} vs ${expected}`);
    });
  },
);
