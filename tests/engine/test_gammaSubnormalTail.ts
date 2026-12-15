// The gamma tails Q(a, x) and P(a, x) in the subnormal range. Where the exponential front is itself subnormal and
// the lift's estimated error is the smaller, the front and the continued fraction or series are combined before the product is
// rounded into the subnormals, so a tail just under half the smallest subnormal is 0; near the normal boundary the
// plain product is kept. A case whose true tail is clear of a halfway point (marked exact) must be the correctly
// rounded value; one near a halfway point may round either way, within a unit and the relative tolerance. The
// reference values are mpmath's (fixtures/gamma-subnormal-reference.json, from
// tests/tools/generate_gamma_subnormal_reference.py).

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
      const allowed = exact ? 0 : 1 + RELATIVE_TOLERANCE * (expected / SMALLEST_SUBNORMAL);
      assert.ok(unitsApart(answer, expected) <= allowed, `${answer}`);
    });
  });

  // Near the normal boundary the plain product's estimated error is the smaller, and a normal product is never recomputed:
  // these are the answers before the lift existed, correctly rounded where the product is subnormal.
  it("is the plain product near the normal boundary", () => {
    const cases: [number, number, number][] = [
      [0.98, 1.1857172076e-314, 2.270479078817483e-308],
      [0.98, 1.1236613876e-314, 2.1539655482269514e-308],
      [1.01, 2.410054885877217e-305, 2.157729991290768e-308],
      [1.1, 1.879586798799294e-280, 1.9130894009612675e-308],
    ];
    cases.forEach(([a, x, expected]) => assert.equal(regularizedGammaLower(a, x), expected, `P(${a}, ${x})`));
  });

  it("lifts a product that the plain product rounds to zero", () => {
    // mpmath: 0.550… units, so one unit; the plain product rounds the subnormal front first and gets 0.
    assert.equal(regularizedGammaUpper(2e-323, 1.29), Number.MIN_VALUE);
  });

  it("keeps a complement of P that is 1 at 0 rather than below it", () => {
    assert.equal(formulaValue("=GAMMAINC(2.38E-308,0.51,TRUE)"), 0);
  });

  it("is 0 for CHISQ.DIST.RT where the tail is under half the smallest subnormal", () => {
    assert.equal(formulaValue("=CHISQ.DIST.RT(1490.2666015625,2)"), 0);
  });
});
