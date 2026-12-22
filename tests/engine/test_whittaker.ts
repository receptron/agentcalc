// WHITTAKER: worked examples and refusals. Reference values are in test_whittakerReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectAll, spilledBeside } from "./formulaAnswers.ts";
import { differenceWeights } from "../../src/engine/functions/whittaker-math.ts";

// A large λ only approaches its limit, and its band system loses digits on the way.
const LIMIT_AGREEMENT = 1e-3;
const near = (actual: unknown, expected: number): void => assert.ok(Math.abs(Number(actual) - expected) < LIMIT_AGREEMENT, `${String(actual)} vs ${expected}`);

describe("WHITTAKER", () => {
  it("returns the values unchanged at λ 0 and a straight line through them as λ grows", () => {
    assert.deepEqual(spilledBeside("=WHITTAKER({1;3;2;5}, 0)", [[0]]), [[1], [3], [2], [5]]);
    spilledBeside("=WHITTAKER({1;3;2;5}, 1E12)", [[0]]).forEach((row, i) => near(row[0], 1.1 + 1.1 * i));
  });

  it("keeps a series that is already a line at order 2, along a row", () => {
    assert.deepEqual(
      spilledBeside("=WHITTAKER({2,4,6,8,10}, 50)", [[0]])[0]?.map((value) => Math.round(Number(value) * 1e9) / 1e9),
      [2, 4, 6, 8, 10],
    );
  });

  it("smooths towards the mean at order 1", () => {
    spilledBeside("=WHITTAKER({1;5;1;5}, 1E12, 1)", [[0]]).forEach((row) => near(row[0], 3));
  });

  it("refuses a negative λ, an order that is not whole or not below the count, and text", () => {
    expectAll([
      ["=WHITTAKER({1;2;3}, -1)", "#NUM!"],
      ["=WHITTAKER({1;2;3}, 1, 1.5)", "#NUM!"],
      ["=WHITTAKER({1;2;3}, 1, 0)", "#NUM!"],
      ["=WHITTAKER({1;2;3}, 1, 3)", "#NUM!"],
      ['=WHITTAKER({1;"a";3}, 1)', "#VALUE!"],
    ]);
  });
});

describe("differenceWeights", () => {
  it("answers the signed binomial coefficients", () => {
    assert.deepEqual(differenceWeights(1), [-1, 1]);
    assert.deepEqual(differenceWeights(3), [-1, 3, -3, 1]);
  });
});
