// WHITTAKER: worked examples and refusals. Reference values are in test_whittakerReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectAll, spilledBeside } from "./formulaAnswers.ts";
import { differenceWeights, fitsWorkLimit } from "../../src/engine/functions/whittaker-math.ts";

// A large λ only approaches its limit, and its band system loses digits on the way.
const LIMIT_AGREEMENT = 1e-3;
// Exact answers rounded through a few solver steps.
const SOLVE_AGREEMENT = 1e-12;
const near = (actual: unknown, expected: number): void => assert.ok(Math.abs(Number(actual) - expected) < LIMIT_AGREEMENT, `${String(actual)} vs ${expected}`);
const relativelyNear = (actual: unknown, expected: number): void =>
  assert.ok(Math.abs(Number(actual) - expected) <= SOLVE_AGREEMENT * Math.abs(expected), `${String(actual)} vs ${expected}`);
const column = (formula: string): unknown[] => spilledBeside(formula, [[0]]).map((row) => row[0]);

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

  it("keeps a quadratic at order 3, and answers the polynomial limit where the band loses its pivots", () => {
    column("=WHITTAKER({1;4;9;16}, 1, 3)").forEach((value, i) => relativelyNear(value, (i + 1) ** 2));
    column("=WHITTAKER(SEQUENCE(40, 1, 1, 0), 1, 28)").forEach((value) => relativelyNear(value, 1));
    column("=WHITTAKER({1;1;1;1}, 1E16)").forEach((value) => relativelyNear(value, 1));
  });

  it("keeps values at both ends of the number range", () => {
    assert.deepEqual(column("=WHITTAKER({1.5E308;1.5E308}, 1, 1)"), [1.5e308, 1.5e308]);
    assert.deepEqual(column("=WHITTAKER({5E-324;5E-324}, 1, 1)"), [5e-324, 5e-324]);
    assert.deepEqual(
      column("=WHITTAKER(SEQUENCE(4, 1, 1.7976931348623157E308, 0), 2)"),
      Array.from({ length: 4 }, () => Number.MAX_VALUE),
    );
    relativelyNear(column("=WHITTAKER({1E308;0;0}, 1E-200, 1)")[2], 1e-92);
    const [first, second] = column("=WHITTAKER({1E308;-1E308}, 1, 1)");
    relativelyNear(first, 1e308 / 3);
    relativelyNear(second, -1e308 / 3);
  });

  it("answers λ 0 at any order, and refuses work past its limit", () => {
    assert.equal(fitsWorkLimit(400, 99), true);
    assert.equal(fitsWorkLimit(401, 99), false);
    assert.deepEqual(
      column("=WHITTAKER(SEQUENCE(601), 0, 600)"),
      Array.from({ length: 601 }, (_, at) => at + 1),
    );
    expectAll([["=WHITTAKER(SEQUENCE(1001), 1E-300, 99)", "#NUM!"]]);
  });

  it("reads its arguments in order", () => {
    expectAll([
      ["=WHITTAKER({1,2;3,4}, 1)", "#VALUE!"],
      ["=WHITTAKER(NA(), 1/0, -1)", "#N/A"],
      ["=WHITTAKER({1;2;3}, 1/0, NA())", "#DIV/0!"],
      ["=WHITTAKER({1;2;3}, -1, NA())", "#N/A"],
    ]);
    assert.deepEqual(spilledBeside("=WHITTAKER(A1:A3, 1)", [[1], [""], [3]]), [["#VALUE!"]]);
    assert.deepEqual(column("=WHITTAKER({1;2;3}, , 1)"), [1, 2, 3]);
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
