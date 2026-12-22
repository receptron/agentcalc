// WHITTAKER against scipy.signal.whittaker_henderson. Fixture: tests/tools/generate_whittaker_reference.py.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { whittaker } from "../../src/engine/functions/whittaker-math.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";

// Relative to the largest absolute value, floored at 1: a large λ with a high order leaves the band system ill-conditioned
// for both solvers.
const AGREEMENT = 1e-9;

interface WhittakerCase {
  values: number[];
  lambda: number;
  order: number;
  smooth: number[];
}

const isWhittakerCase = (value: unknown): value is WhittakerCase => isObject(value) && Array.isArray(Reflect.get(value, "smooth"));

describe("WHITTAKER against scipy's whittaker_henderson", () => {
  referenceCases("whittaker-reference.json", isWhittakerCase).forEach((testCase, at) => {
    it(`case ${at}: ${testCase.values.length} values, λ ${testCase.lambda}, order ${testCase.order}`, () => {
      const scale = Math.max(1, ...testCase.values.map(Math.abs));
      const smooth = whittaker(testCase.values, testCase.lambda, testCase.order);
      assert.equal(smooth.length, testCase.smooth.length);
      smooth.forEach((value, i) => {
        const expected = testCase.smooth[i] ?? Number.NaN;
        assert.ok(Math.abs(value - expected) <= AGREEMENT * scale, `${i}: ${value} vs ${expected}`);
      });
    });
  });
});
