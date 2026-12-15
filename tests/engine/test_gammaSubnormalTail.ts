// The gamma tails Q(a, x) and P(a, x) in the subnormal range: their exponential front and their continued
// fraction or series are combined before the product is rounded into the subnormals, so the answer is rounded
// once. A case whose true tail is clear of a halfway point (marked exact) must be the correctly rounded value;
// one near a halfway point may round either way, within a unit and the relative tolerance. The reference values
// are mpmath's (fixtures/gamma-subnormal-reference.json, from tests/tools/generate_gamma_subnormal_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { regularizedGammaLower, regularizedGammaUpper } from "../../src/engine/functions/special-functions.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";

interface SubnormalCase {
  tail: "upper" | "lower";
  a: number;
  x: number;
  expected: number;
  exact: boolean;
}

const isSubnormalCase = (value: unknown): value is SubnormalCase =>
  isObject(value) &&
  ["upper", "lower"].includes(String(Reflect.get(value, "tail"))) &&
  ["a", "x", "expected"].every((key) => typeof Reflect.get(value, key) === "number") &&
  typeof Reflect.get(value, "exact") === "boolean";

// The error the tail's exponent of several hundred carries, relative to the tail.
const RELATIVE_TOLERANCE = 1e-12;
const SMALLEST_SUBNORMAL = Number.MIN_VALUE;

/** How far the answer is from the reference, in units of the smallest subnormal (exact: both are multiples of it). */
const unitsApart = (answer: number, expected: number): number => Math.abs(answer - expected) / SMALLEST_SUBNORMAL;

const tailOf = ({ tail, a, x }: SubnormalCase): number => (tail === "upper" ? regularizedGammaUpper(a, x) : regularizedGammaLower(a, x));

describe("the gamma tails in the subnormal range", () => {
  referenceCases("gamma-subnormal-reference.json", isSubnormalCase).forEach((reference) => {
    const { tail, a, x, expected, exact } = reference;
    it(`${tail === "upper" ? "Q" : "P"}(${a}, ${x}) is ${exact ? "" : "about "}${expected}`, () => {
      const answer = tailOf(reference);
      const allowed = exact ? 0 : 1 + (RELATIVE_TOLERANCE * expected) / SMALLEST_SUBNORMAL;
      assert.ok(unitsApart(answer, expected) <= allowed, `${answer}`);
    });
  });

  it("is 0 for CHISQ.DIST.RT where the tail is under half the smallest subnormal", () => {
    assert.equal(formulaValue("=CHISQ.DIST.RT(1490.2666015625,2)"), 0);
  });
});
