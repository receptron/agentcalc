/** Exact phase 1: whether linear rows over x ≥ lower have a point meeting every one exactly, both ways. */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hasExactlyFeasiblePoint, type LinearRow } from "./exactFeasibility.ts";

const atMost = (normal: number[], rhs: number): LinearRow => ({ normal, rhs, isEquality: false });
const equal = (normal: number[], rhs: number): LinearRow => ({ normal, rhs, isEquality: true });

describe("exact phase 1 finds a feasible point", () => {
  it("with no rows, or rows the lower bounds already meet", () => {
    assert.equal(hasExactlyFeasiblePoint([], [0, 0]), true);
    assert.equal(hasExactlyFeasiblePoint([atMost([1, 1], 2)], [0, 0]), true);
  });

  it("only on the boundary, and through a row it must negate", () => {
    assert.equal(hasExactlyFeasiblePoint([atMost([1, 1], 0)], [0, 0]), true);
    assert.equal(hasExactlyFeasiblePoint([atMost([-1, 0], -1), atMost([1, 0], 1)], [0, 0]), true);
  });

  it("on equalities, and from negative lower bounds", () => {
    assert.equal(hasExactlyFeasiblePoint([equal([1, -1], 0), equal([1, 1], 2)], [0, 0]), true);
    assert.equal(hasExactlyFeasiblePoint([equal([1, 1], -3), atMost([1, 0], -1)], [-2, -2]), true);
  });

  it("at a degenerate vertex where several rows meet", () => {
    const rows = [atMost([1, 0], 1), atMost([0, 1], 1), atMost([1, 1], 2), atMost([-1, -1], -2)];
    assert.equal(hasExactlyFeasiblePoint(rows, [0, 0]), true);
  });
});

describe("exact phase 1 finds no feasible point", () => {
  it("below a lower bound, or between rows that cross", () => {
    assert.equal(hasExactlyFeasiblePoint([atMost([1], -1)], [0]), false);
    assert.equal(hasExactlyFeasiblePoint([atMost([1, 1], 1), atMost([-1, -1], -2)], [0, 0]), false);
  });

  it("on equalities that disagree", () => {
    assert.equal(hasExactlyFeasiblePoint([equal([1, 1], 1), equal([2, 2], 3)], [-5, -5]), false);
  });

  it("where rows miss each other only by the rounding of decimal factors", () => {
    const rows = [atMost([-50000000000], 5000000000), atMost([2e-8], -2e-9), atMost([1], 0.1)];
    assert.equal(hasExactlyFeasiblePoint(rows, [-0.1]), false);
    assert.equal(hasExactlyFeasiblePoint([atMost([1], -0.1)], [-0.1]), true);
  });
});
