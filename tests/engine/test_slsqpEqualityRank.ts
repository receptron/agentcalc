// scipy's SLSQP equality rank test (status 6): an RQ diagonal of the linearised equalities below machine epsilon.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isEqualitySingular } from "../../src/engine/functions/slsqp-equality-rank-math.ts";

const NONSINGULAR: number[][][] = [
  [],
  [
    [1, 0],
    [0, 1],
  ],
  [
    [1, 1],
    [1, 1 + 1e-12],
  ],
  [[2 * Number.EPSILON, 0]],
  [[Number.EPSILON, 0]],
];

const SINGULAR: number[][][] = [
  [[2 ** -78, 2 ** -78]],
  [[0, 0]],
  [
    [1, 2],
    [1, 2],
  ],
  [
    [1, 1, 0],
    [1, 0, 0],
    [0, 1, 0],
  ],
  [[1], [2]],
  // More rows than variables, though rounding leaves the third a residual past epsilon (scipy's status 2).
  [
    [0.1, 0.7],
    [0.3, 0.2],
    [0.6, 0.9],
  ],
  [[Number.NaN, 1]],
  // Absolute, not relative to the rows, as scipy judges it.
  [
    [1e-20, 0],
    [0, 1e-20],
  ],
  [
    [1e20, 0],
    [1e20, 1e-17],
  ],
];

describe("isEqualitySingular", () => {
  it("passes no rows, independent rows, and rows small but at least epsilon in their own direction", () => {
    NONSINGULAR.forEach((rows) => assert.equal(isEqualitySingular(rows), false, JSON.stringify(rows)));
  });

  it("finds a row below epsilon, a repeated or dependent row, more rows than variables, and a row that is not a number", () => {
    SINGULAR.forEach((rows) => assert.equal(isEqualitySingular(rows), true, JSON.stringify(rows)));
  });
});
