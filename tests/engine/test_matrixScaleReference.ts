// MINVERSE, MDETERM, MSOLVE and MCHOLESKY on matrices near the largest and smallest numbers, against the
// exact answer for their doubles (MCHOLESKY: numpy.linalg.cholesky on the matrix shifted near 1), from the
// fixture tests/tools/generate_matrix_scale_reference.py writes, which also records numpy.linalg's answer
// on each matrix as written. Each entry within its case's tolerance; #NUM! exactly where the answer is past
// the largest number, A is singular or (MCHOLESKY) not positive definite.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { determinant, inverse, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { cholesky, solveSystem } from "../../src/engine/functions/linear-algebra-math.ts";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

interface ScaleCase {
  function: "MINVERSE" | "MDETERM" | "MSOLVE" | "MCHOLESKY";
  label: string;
  a: Matrix;
  b?: Matrix;
  expected: Matrix | number | string;
  tolerance: Matrix | number;
}

const FUNCTIONS = ["MINVERSE", "MDETERM", "MSOLVE", "MCHOLESKY"];

const isScaleCase = (value: unknown): value is ScaleCase =>
  typeof value === "object" &&
  value !== null &&
  FUNCTIONS.includes(String(Reflect.get(value, "function"))) &&
  typeof Reflect.get(value, "label") === "string" &&
  Array.isArray(Reflect.get(value, "a"));

function answerOf(each: ScaleCase): Matrix | number | SpreadsheetError {
  if (each.function === "MINVERSE") return inverse(each.a);
  if (each.function === "MDETERM") return determinant(each.a);
  if (each.function === "MCHOLESKY") return cholesky(each.a);
  return solveSystem(each.a, each.b ?? []);
}

const shown = (answer: Matrix | number | SpreadsheetError): Matrix | number | string => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

function assertWithin(actual: number, expected: number, tolerance: number, where: string): void {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${where}: ${actual}, expected ${expected} within ${tolerance}`);
}

function assertAgrees(each: ScaleCase): void {
  const where = `${each.function} (${each.label}) of ${JSON.stringify(each.a)}`;
  const actual = shown(answerOf(each));
  const { expected, tolerance } = each;
  if (typeof expected === "string" || typeof actual === "string") return assert.deepEqual(actual, expected, where);
  if (typeof expected === "number" || typeof actual === "number") {
    assert.ok(typeof actual === "number" && typeof expected === "number" && typeof tolerance === "number", where);
    return assertWithin(actual, expected, tolerance, where);
  }
  const allowed = (r: number, c: number): number => (typeof tolerance === "number" ? tolerance : (tolerance[r]?.[c] ?? 0));
  assert.equal(actual.length, expected.length, where);
  expected.forEach((row, r) => row.forEach((value, c) => assertWithin(actual[r]?.[c] ?? Number.NaN, value, allowed(r, c), `${where} [${r}][${c}]`)));
}

describe("near the largest and smallest numbers, against exact arithmetic", () => {
  const cases = referenceCases("matrix-scale-reference.json", isScaleCase);

  it("reads every case of the fixture", () => {
    assert.ok(cases.length > 0);
  });

  FUNCTIONS.forEach((name) => {
    it(`${name} answers every case`, () => {
      cases.filter((each) => each.function === name).forEach(assertAgrees);
    });
  });

  it("includes cases numpy.linalg gets wrong on the matrix as written", () => {
    const numpyWrong = cases.filter((each) => JSON.stringify(Reflect.get(each, "numpy")) !== JSON.stringify(each.expected));
    assert.ok(numpyWrong.length > 0);
  });
});
