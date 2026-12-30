// BAYES.ABTEST's probability where an arm's α is whole and summable, against the exact finite sum taken at more digits
// than the largest shape's magnitude (tests/tools/generate_bayes_exact_sum_reference.py), counts up to where
// ln B(αA, βA) is of order the counts themselves.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";

// The first term's logarithm is a sum of parts as large as itself, so its rounding is a few ulps of that magnitude;
// each later term adds a few roundings of a product.
const EXACT_SUM_AGREEMENT = 1e-11;
// A sum of subnormal terms is held to a few units of the smallest double, the grid it rounds on.
const SUBNORMAL_UNITS = 8;
const agreement = (reference: number): number => Math.max(EXACT_SUM_AGREEMENT * reference, SUBNORMAL_UNITS * Number.MIN_VALUE);

interface ExactSumCase {
  formula: string;
  expected: number[];
}

const isExactSumCase = (value: unknown): value is ExactSumCase => {
  if (!isObject(value)) return false;
  const expected: unknown = Reflect.get(value, "expected");
  return typeof Reflect.get(value, "formula") === "string" && Array.isArray(expected) && expected.every((entry) => typeof entry === "number");
};

describe("BAYES.ABTEST's exact sum against mpmath", () => {
  referenceCases("bayes-exact-sum-reference.json", isExactSumCase).forEach(({ formula, expected: [expected] }) => {
    it(formula, () => {
      const [found] = spilledBeside(formula, [[0]]).flat();
      const reference = expected ?? Number.NaN;
      assert.ok(typeof found === "number" && Math.abs(found - reference) <= agreement(reference), `${String(found)} vs ${reference}`);
    });
  });
});
