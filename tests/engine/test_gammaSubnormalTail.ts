// The upper gamma tail in the subnormal range is within one unit and a relative tolerance of its correctly
// rounded value: its exponential front and its continued fraction are combined before the product is rounded
// into the subnormals, so a tail just under half the smallest subnormal is 0 rather than rounding up twice
// (checked exactly below). The reference values are mpmath's (fixtures/gamma-subnormal-reference.json, from tests/tools/generate_gamma_subnormal_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { regularizedGammaUpper } from "../../src/engine/functions/special-functions.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";

interface SubnormalCase {
  a: number;
  x: number;
  expected: number;
}

const isSubnormalCase = (value: unknown): value is SubnormalCase =>
  isObject(value) && ["a", "x", "expected"].every((key) => typeof Reflect.get(value, key) === "number");

// The error the tail's exponent of several hundred carries, relative to the tail.
const RELATIVE_TOLERANCE = 1e-12;
const SMALLEST_SUBNORMAL = Number.MIN_VALUE;

/** How far the answer is from the reference, in units of the smallest subnormal (exact: both are multiples of it). */
const unitsApart = (answer: number, expected: number): number => Math.abs(answer - expected) / SMALLEST_SUBNORMAL;

describe("the upper gamma tail in the subnormal range", () => {
  referenceCases("gamma-subnormal-reference.json", isSubnormalCase).forEach(({ a, x, expected }) => {
    it(`Q(${a}, ${x}) is ${expected}`, () => {
      const answer = regularizedGammaUpper(a, x);
      // One unit: a true tail within the relative tolerance of a halfway point may round either way.
      assert.ok(unitsApart(answer, expected) <= 1 + (RELATIVE_TOLERANCE * expected) / SMALLEST_SUBNORMAL, `${answer}`);
    });
  });

  it("is 0 for CHISQ.DIST.RT where the tail is under half the smallest subnormal", () => {
    assert.equal(formulaValue("=CHISQ.DIST.RT(1490.2666015625,2)"), 0);
  });
});
