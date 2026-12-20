import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isExactKktVertex, type ExactRow } from "../../src/engine/functions/exact-kkt-math.ts";
import { scalesLosslessly } from "../../src/engine/functions/quadratic-feasibility-math.ts";

const IDENTITY_2 = [
  [1, 0],
  [0, 1],
];
const row = (normal: number[], rhs: number, equality = false): ExactRow => ({ normal, rhs, equality });
// x ≤ 0 and y ≤ 0, plus a slack row x + y ≤ 1.
const CORNER = [row([1, 0], 0), row([0, 1], 0), row([1, 1], 1)];

describe("isExactKktVertex: points it certifies", () => {
  it("holds at a corner whose multipliers are positive or exactly 0", () => {
    assert.equal(isExactKktVertex(CORNER, [0, 1], IDENTITY_2, [-1, 0], [0, 0]), true);
    assert.equal(isExactKktVertex(CORNER, [0, 1], IDENTITY_2, [-1, -2], [0, 0]), true);
  });

  it("holds with an equality whose multiplier is negative", () => {
    assert.equal(isExactKktVertex([row([1, 0], 0, true), row([0, 1], 0)], [0, 1], IDENTITY_2, [5, -1], [0, 0]), true);
  });
});

describe("isExactKktVertex: points it refuses", () => {
  it("refuses a multiplier that is negative however small", () => {
    assert.equal(isExactKktVertex(CORNER, [0, 1], IDENTITY_2, [2 ** -1000, 0], [0, 0]), false);
  });

  it("refuses a point off a working row or past another row, however slightly", () => {
    assert.equal(isExactKktVertex(CORNER, [0, 1], IDENTITY_2, [-1, 0], [-(2 ** -1074), 0]), false);
    assert.equal(isExactKktVertex([...CORNER, row([1, 1], -(2 ** -1074))], [0, 1], IDENTITY_2, [-1, 0], [0, 0]), false);
    assert.equal(isExactKktVertex([...CORNER, row([1, 0], 0, true), row([0, 1], 2 ** -1074, true)], [0, 1], IDENTITY_2, [-1, 0], [0, 0]), false);
  });

  it("refuses a working set that is not n independent rows", () => {
    assert.equal(isExactKktVertex(CORNER, [0], IDENTITY_2, [-1, 0], [0, 0]), false);
    assert.equal(isExactKktVertex([row([1, 0], 0), row([2, 0], 0)], [0, 1], IDENTITY_2, [-1, 0], [0, 0]), false);
    assert.equal(isExactKktVertex([row([1, 0], 0, true), row([2, 0], 0, true)], [0, 1], IDENTITY_2, [0, 0], [0, 0]), false);
    assert.equal(isExactKktVertex(CORNER, [], IDENTITY_2, [0, 0], [0, 0]), false);
  });
});

describe("scalesLosslessly", () => {
  it("holds where every entry survives the shift to a unit row and back", () => {
    assert.equal(scalesLosslessly({ normal: [3, -1e-300, 0], rhs: 7, equality: false }), true);
    assert.equal(scalesLosslessly({ normal: [0, 0], rhs: 0, equality: true }), true);
  });

  it("fails where a small entry underflows beside a large one", () => {
    assert.equal(scalesLosslessly({ normal: [1e200, -1e-130], rhs: 0, equality: true }), false);
    assert.equal(scalesLosslessly({ normal: [1e300], rhs: 2 ** -1074, equality: false }), false);
  });
});
