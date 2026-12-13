// SPLINE and INTERP on known points far from 1, against the exact answer for their doubles, from the fixture
// tests/tools/generate_spline_scale_reference.py writes, which also records scipy's answer on the points as
// written. Each answer within its case's tolerance; #NUM! exactly where the answer is past the largest number.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { interpolatedAt, splineAt, type SplineBoundary } from "../../src/engine/functions/interpolation-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

interface ScaleCase {
  function: "SPLINE" | "INTERP";
  label: string;
  boundary?: SplineBoundary;
  knownX: number[];
  knownY: number[];
  x: number;
  expected: number | string;
  tolerance: number;
  scipy: number | string;
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");
const isBoundary = (value: unknown): boolean => value === undefined || value === "not-a-knot" || value === "natural";

const isScaleCase = (value: unknown): value is ScaleCase =>
  typeof value === "object" &&
  value !== null &&
  ["SPLINE", "INTERP"].includes(String(Reflect.get(value, "function"))) &&
  isBoundary(Reflect.get(value, "boundary")) &&
  isNumberList(Reflect.get(value, "knownX")) &&
  isNumberList(Reflect.get(value, "knownY")) &&
  typeof Reflect.get(value, "x") === "number" &&
  typeof Reflect.get(value, "tolerance") === "number";

function answerOf(each: ScaleCase): number | string {
  const points = { xs: each.knownX, ys: each.knownY };
  const answer = each.function === "INTERP" ? interpolatedAt(points, each.x) : splineAt(points, each.x, each.boundary ?? "not-a-knot");
  return isSpreadsheetErrorValue(answer) ? answer.code : answer;
}

function assertAgrees(each: ScaleCase): void {
  const where = `${each.function} (${each.label}) at ${each.x} over ${JSON.stringify(each.knownX)}, ${JSON.stringify(each.knownY)}`;
  const actual = answerOf(each);
  if (typeof each.expected === "string" || typeof actual === "string") return assert.equal(actual, each.expected, where);
  assert.ok(Math.abs(actual - each.expected) <= each.tolerance, `${where}: ${actual}, expected ${each.expected} within ${each.tolerance}`);
}

const scipyAgrees = (each: ScaleCase): boolean =>
  typeof each.scipy === "number" && typeof each.expected === "number" && Math.abs(each.scipy - each.expected) <= each.tolerance;

describe("SPLINE and INTERP far from 1, against exact arithmetic", () => {
  const cases = referenceCases("spline-scale-reference.json", isScaleCase);

  ["SPLINE", "INTERP"].forEach((name) => {
    it(`${name} answers every case`, () => {
      const own = cases.filter((each) => each.function === name);
      assert.ok(own.length > 0);
      own.forEach(assertAgrees);
    });
  });

  it("includes cases scipy gets wrong on the points as written", () => {
    assert.ok(cases.some((each) => !scipyAgrees(each)));
  });
});
