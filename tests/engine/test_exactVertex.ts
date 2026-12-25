// Whether a row passes exactly through the point other rows define (exact-vertex-math.ts), read bit for bit.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exactRank, meetsHeldVertex } from "../../src/engine/functions/exact-vertex-math.ts";

const row = (normal: number[], rhs: number): { normal: number[]; rhs: number } => ({ normal, rhs });
const AXES = [row([1, 0], 1), row([0, 1], 2)];
const AT = [1, 2];
const AWAY = [2, 3];

describe("exactRank", () => {
  it("counts independent rows, skipping a column with no pivot", () => {
    assert.equal(exactRank([]), 0);
    assert.equal(exactRank([[0n, 0n]]), 0);
    assert.equal(
      exactRank([
        [1n, 2n],
        [2n, 4n],
      ]),
      1,
    );
    assert.equal(
      exactRank([
        [0n, 1n, 2n],
        [0n, 2n, 5n],
        [0n, 0n, 0n],
      ]),
      2,
    );
    assert.equal(
      exactRank([
        [2n, 1n],
        [1n, 3n],
        [5n, 5n],
      ]),
      2,
    );
  });
});

describe("meetsHeldVertex", () => {
  it("is true for a row through the point, also among more held rows than variables", () => {
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), AT, AWAY), true);
    assert.equal(meetsHeldVertex([...AXES, row([2, -1], 0)], row([-5, 2], -1), AT, AWAY), true);
    assert.equal(meetsHeldVertex(AXES, row([2 ** -45, 1], 2 + 2 ** -45), AT, AWAY), true);
  });

  it("is false for a row that misses the point by any amount, however small", () => {
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3 + 2 ** -51), AT, AWAY), false);
    assert.equal(meetsHeldVertex(AXES, row([2 ** -45, 1], 2 + 2 ** -46), AT, AWAY), false);
  });

  it("is true for x a few ulps from the point, and false for x a real move away", () => {
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), [1, 2 + 2 ** -50], [1, 2 + 2 ** -50]), true);
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), [1 - 2 ** -52, 2], [1 - 2 ** -52, 2]), true);
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), [1, 2 + 2 ** -33], [1, 2 + 2 ** -33]), false);
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), [1, 1], [1, 1]), false);
    assert.equal(meetsHeldVertex([row([1, 0], 0), row([0, 1], 0)], row([1, 1], 0), [0, Number.MIN_VALUE], [0, Number.MIN_VALUE]), false);
  });

  it("is false where the step starts toward the point, however little, even if it ends farther", () => {
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), [1, 2 + 2 ** -50], [1, 2]), false);
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), [1, 2 + 2 ** -50], [1, 2 + 2 ** -51]), false);
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), [1, 2 + 2 ** -50], [1, 2 - 2 ** -48]), false);
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), [1, 2 + 2 ** -50], [1 + 2 ** -52, 2]), false);
  });

  it("is false where the step moves one coordinate toward the point while the whole moves away", () => {
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), [1 + 2 ** -52, 2 + 2 ** -50], [1, 2 + 2 ** -48]), false);
  });

  it("is true where the step moves no coordinate toward the point, or x is on it", () => {
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), [1, 2 + 2 ** -50], [1, 2 + 2 ** -49]), true);
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), [1, 2 + 2 ** -50], [1 + 2 ** -50, 2 + 2 ** -50]), true);
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), AT, AT), true);
    assert.equal(meetsHeldVertex(AXES, row([1, 1], 3), AT, [1, Number.NaN]), false);
  });

  it("is false where the held rows define no single point or disagree", () => {
    assert.equal(meetsHeldVertex([row([1, 0], 1)], row([1, 0], 1), AT, AWAY), false);
    assert.equal(meetsHeldVertex([row([1, 1], 1), row([2, 2], 2)], row([1, 1], 1), AT, AWAY), false);
    assert.equal(meetsHeldVertex([...AXES, row([1, 1], 4)], row([1, 0], 1), AT, AWAY), false);
  });

  it("is false for a non-finite entry", () => {
    assert.equal(meetsHeldVertex(AXES, row([1, 1], Infinity), AT, AWAY), false);
    assert.equal(meetsHeldVertex([row([1, Number.NaN], 1), row([0, 1], 2)], row([1, 1], 3), AT, AWAY), false);
  });
});
