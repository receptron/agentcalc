// scipy's SLSQP equality rank test (status 6): a dgerq2 RQ diagonal of the linearised equalities below machine epsilon,
// or within the factor's rounding of it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isEqualitySingular,
  isEqualitySolveUnrepresentable,
  isInequalityReductionUnrepresentable,
} from "../../src/engine/functions/slsqp-equality-rank-math.ts";

const u = 2 ** -52;

// One row of u-sized entries: `first`, then `count` copies of `small`, then `last`, then a zero diagonal column.
const longRow = (first: number, small: number, count: number, last: number): number[] =>
  [first, ...Array<number>(count).fill(small), last, 0].map((entry) => entry * u);

// 1/√17: the row (0, −1, 0, 4) scaled to norm 1.
const ROTATION_SCALE = 0.24253562503657553;

// The band's edge for a row of two: ε + (64 + 2)·ε of the row's norm, met exactly at 66.
const EDGE_STEP = 66;

const NONSINGULAR: number[][][] = [
  [],
  // A prefix exact swaps leave, and a prefix holding exact entries no rounded reflector wrote, are as large as those.
  [
    [0, 2 ** 46, 1],
    [0, 2 ** 46, 0],
  ],
  [
    [0, 1, 3 * 2 ** 43, 4 * 2 ** 43],
    [0, 0, 3 * 2 ** 43, 4 * 2 ** 43],
  ],
  [
    [0, 1, 0, 2 ** 46],
    [0, 0.5, 1, 0],
    [0, 0, 0, 2 ** 46],
  ],
  // The span below turns by less than a hundredth: its first-order band is not amplified.
  [
    [0, 0, 2 ** 46, 1.807, 0],
    [0, 0, 1, 0, 0],
    [0, 3, 0, 4, 2 ** 40],
    [0, 0, 0, 0, 2 ** 40],
  ],
  [
    [1, 0],
    [0, 1],
  ],
  [
    [1, 1],
    [1, 1 + 1e-12],
  ],
  [[2 * Number.EPSILON, 0]],
  [[1.001 * Number.EPSILON, 0]],
  [[u * (1 + EDGE_STEP * u), 0]],
  [longRow(2, 1.05e-8, 320, 0)],
  // Rows below that no reflector moved are R exactly, so they neither turn nor carry rounding (review round n21).
  [
    [0, 1.5 * u, 0, 0],
    [0, 0, 5e-14, 1],
    [0, 0, 0, 1],
  ],
  // A group of rows sharing no column with the row above is rotated only within its own columns (review round n22).
  [
    [0, 1.5 * u, 0, 0],
    [0, 0, 1, 192 * u],
    [0, 0, 1, 0],
  ],
  // Reflectors from below that move only entries right of a row's diagonal leave that diagonal its own rounding
  // (review round n23).
  [
    [0, 1.5 * u, u, 0],
    [0, 0, 1, 192 * u],
    [0, 0, 1, 0],
  ],
  [
    [0, 1, 1, 1, 0],
    [0, 0, 1.5 * u, 0, 0],
    [0, 0, 0, 1, 192 * u],
    [0, 0, 0, 1, 0],
  ],
  // A signed swap below that moves the rows above it without rounding carries no rounding into them (review rounds
  // n24–n25).
  [
    [0, 0.5 * u, 0, 1.0000152587890625 * u],
    [0, 1, 2 ** -37, 0],
    [0, 1, 0, 0],
  ],
  [
    [0, u, 0, 1.5 * u],
    [0, 1, 192 * u, 0],
    [0, 1, 0, 0],
  ],
  // An untouched row's band is the rounding of the entries its reflector reads, at or left of its diagonal (review
  // round n27).
  [
    [0, 1, 2 ** 46],
    [0, 0, 2 ** 46],
  ],
  // A swap by exactly 1 rounds nothing (review round n27); see the swap by 49 among the singular rows.
  [
    [0, u, 0, -1.5 * u],
    [0, 1, 192 * u, 0],
    [0, 1, 0, 0],
  ],
  // Rows that do not couple keep their own bands, whatever their sizes beside each other (review round n19).
  [
    [0, 1, 0, 0],
    [0, 0, 1e-10, 0],
    [0, 0, 0, 1e5],
  ],
  [
    [0, 0, 1e-10, 0],
    [0, 1, 0, 0],
    [0, 0, 0, 1e5],
  ],
  [
    [0, 0, u, 0, 2 * u],
    [0, 0, 0.002, -1, 0],
    [0, 4, 0, 1e-4, 1],
    [0, 4, 0, 0, 1],
  ],
  [
    [0, -2 * ROTATION_SCALE * u, 0, 8 * ROTATION_SCALE * u],
    [0, 4, 1e-12, 1],
    [0, 4, 0, 1],
  ],
  // With the pivot 1e-10 the turn (θ < 0.01) moves the diagonal by less than a millionth of ε: within the documented
  // rank limit (review round n20; consults 6–7), so it is not counted (review round n26).
  [
    [0, -ROTATION_SCALE * u, 0, 4 * ROTATION_SCALE * u],
    [0, 4, 1e-10, 1],
    [0, 4, 0, 1],
  ],
  [
    [0, -3 * u * 0.200002, 0, 4 * u * 0.200002],
    [0, 4, 2 ** -35, 3],
    [0, 4, 0, 3],
  ],
  // A small pivot below magnifies rounding into the row above, but this row is past even that band.
  [
    [0, 0, u, 2 * u],
    [0, 4, 1e-4, 1],
    [0, 4, 0, 1],
  ],
  // The rounding band is each row's own: a small row beside a large one keeps its diagonal.
  [
    [1e20, 0],
    [0, 1e5],
  ],
];

const SINGULAR: number[][][] = [
  // A weight that cancels to exactly 0 here still turns the span in a BLAS that rounds it otherwise.
  [
    [0, -7 * ((976970859901198 / 2 ** 53) * 2 ** -52), 6 * ((976970859901198 / 2 ** 53) * 2 ** -52), 0, 0],
    [0, 18, 21, 9e-13, 4],
    [0, 18, 21, 0, 4],
  ],
  // An exact swap carries the rounding left by the reflector below it into the prefix.
  [
    [0, 0, 12, 1],
    [0, 1, 0, 0],
    [0, 0, 12, 1],
  ],
  // Within the factor's rounding of epsilon, where scipy's verdict depends on its BLAS's summation order (review rounds
  // n14–n16, x86_64 scipy 1.18.1 dgerqf: status 6 for the first of each pair, status 0 for the second).
  [[Number.EPSILON, 0]],
  [[u * (1 + (EDGE_STEP - 1) * u), 0]],
  // Long rows whose small squares round away in one order and not another (review round n17); the band grows with length.
  [longRow(1, 1.05e-8, 320, 0)],
  [longRow(0, 1.05e-8, 320, 1)],
  [longRow(0.75, 7.5e-9, 2048, 0.6614378277660191)],
  // The pivot 1e-4 below turns the reflectors reaching the first row by the rounding beside it (review round n18,
  // x86_64 scipy 1.18.1 dgerqf: |R₁₁|/ε 0.99999999999460 and 1.00000000000460, here the other side of each).
  [
    [0, 0, u, 1.030776406408 * u],
    [0, 4, 1e-4, 1],
    [0, 4, 0, 1],
  ],
  [
    [0, 0, u, -1.0307764064 * u],
    [0, 4, 1e-4, 1],
    [0, 4, 0, 1],
  ],
  // The row's weight on the rows below is 0, but the pivot 1e-12 lets their span turn by the rounding beside it far
  // enough (θ ≥ 0.01) to count.
  [
    [0, -ROTATION_SCALE * u, 0, 4 * ROTATION_SCALE * u],
    [0, 4, 1e-12, 1],
    [0, 4, 0, 1],
  ],
  // A swap by 49: v = 49·(1/49) is not exactly 1, so the swap rounds the rows it moves (review round n27).
  [
    [0, u, 0, -1.5 * u],
    [0, 1, 192 * u, 0],
    [0, 49, 0, 0],
  ],
  // Rounding carried through two pivots below, 0.002 and 1e-4 (review round n19, x86_64 scipy 1.18.1 dgerqf:
  // |R₁₁|/ε 0.9999999971070526, status 6).
  [
    [0, 0, u, 0, 1.030776408 * u],
    [0, 0, 0.002, -1, 0],
    [0, 4, 0, 1e-4, 1],
    [0, 4, 0, 0, 1],
  ],
  [[0.019 * u, 0.999819483706934 * u, 0]],
  [[0.002 * u, 0.999997999998 * u, 0]],
  [
    [4.601 * u, 0, 2.20075 * u],
    [4 * u, 0, 3 * u],
  ],
  [
    [2.64 * u, 0, 0.73 * u],
    [4 * u, 0, 3 * u],
  ],
  [[(2 / 43) * u, (9 / 43) * u, (42 / 43) * u, 0]],
  [[(1 / 51) * u, (10 / 51) * u, (50 / 51) * u, 0]],
  [
    [0.94 * u, 0.94 * u, 0.47 * u, u],
    [2 * u, 2 * u, u, 0],
  ],
  [
    [1.17 * u, 0, 0.208 * u],
    [5 * u, 0, 12 * u],
  ],
  [
    [1.88 * u, 0, 1.912 * u],
    [5 * u, 0, 12 * u],
  ],
  // Repeated rows of ordinary size: their diagonal is the factor's rounding, 0 or a few epsilon by summation order.
  [
    [1, 1],
    [1, 1],
  ],
  [
    [1, 1, 1],
    [1, 1, 1],
  ],
  [
    [2, 1],
    [2, 1],
  ],
  [
    [4, 1],
    [4, 1],
  ],
  [
    [3, 8, -1, 0],
    [3, 8, -1, 0],
  ],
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
  // Epsilon is absolute, not relative to the rows, as scipy judges it.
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
  it("is singular where a reflector overflows: α − β past the largest double leaves no orthogonal reflector", () => {
    assert.equal(isEqualitySingular([[0, 1e308, 1e308]]), true);
    assert.equal(isEqualitySingular([[0, 1.4e308, 1.4e308]]), true);
    assert.equal(isEqualitySingular([[0, 1e300, 1e300]]), false);
  });
});

describe("isEqualitySingular at the ends of the doubles", () => {
  it("weighs a large row over a tiny pivot below it without overflowing the weight", () => {
    assert.equal(
      isEqualitySingular([
        [0, 2 ** 990, 0],
        [0, 2 ** -40, 2 ** -40],
      ]),
      false,
    );
    assert.equal(
      isEqualitySingular([
        [0, 2 ** 980, 0],
        [0, 2 ** -40, 2 ** -40],
      ]),
      false,
    );
  });

  it("applies the rounding share before a row's own norm could overflow", () => {
    assert.equal(
      isEqualitySingular([
        [1.5 * 2 ** 1023, 0, 1.5 * 2 ** 1023],
        [-4, 3, 0],
      ]),
      false,
    );
    assert.equal(
      isEqualitySingular([
        [1.5 * 2 ** 1022, 0, 1.5 * 2 ** 1022],
        [-4, 3, 0],
      ]),
      false,
    );
  });

  it("applies the rounding share before a row's weight above could overflow, at the top of the doubles", () => {
    const rows = (power: number): number[][] => [
      [0, 2 ** power, 0, 0],
      [0, 3, 4, 64],
      [0, 0, 0, 1],
    ];
    assert.equal(isEqualitySingular(rows(1022)), false);
    assert.equal(isEqualitySingular(rows(1021)), false);
  });

  it("sizes each inverse column before back substitution, where the plain inverse of a tiny pivot below overflows", () => {
    const rows = (power: number): number[][] => [[0, 1, 0, 0, 0], [0, 3, 4, 3, 4].map((value) => value * 2 ** power), [0, 0, 0, 3 * 2 ** -40, 4 * 2 ** -40]];
    assert.equal(isEqualitySingular(rows(990)), false);
    assert.equal(isEqualitySingular(rows(970)), false);
  });
});

describe("isEqualitySingular where a reflector's update overflows", () => {
  it("is singular where a reflector's update of a row above overflows, as dgerqf's τ times the weight does", () => {
    assert.equal(
      isEqualitySingular([
        [0, 1, 0, 1e308],
        [0, 0, 1, 3],
      ]),
      true,
    );
    assert.equal(
      isEqualitySingular([
        [0, 1, 0, 1e300],
        [0, 0, 1, 3],
      ]),
      false,
    );
  });
});

describe("isInequalityReductionUnrepresentable", () => {
  it("is true where an equality's reflector carries an inequality row past the doubles, and false scaled down", () => {
    assert.equal(isInequalityReductionUnrepresentable([[0, 4, 1]], [[0, 1.2e308, 1.2e308]]), true);
    assert.equal(isInequalityReductionUnrepresentable([[0, 4, 1]], [[0, 1.2e300, 1.2e300]]), false);
  });

  it("is false with no reflector to apply, however large the row", () => {
    assert.equal(isInequalityReductionUnrepresentable([[0, 0, 1]], [[0, 1.7e308, 1.7e308]]), false);
    assert.equal(isInequalityReductionUnrepresentable([], [[1.7e308]]), false);
  });
});

describe("isEqualitySolveUnrepresentable", () => {
  it("is true where the triangular solve forms a product past the doubles, and false scaled down", () => {
    const rows = (power: number): number[][] => [
      [0, 2 ** power, 2 ** power, -(2 ** power)],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ];
    assert.equal(isEqualitySolveUnrepresentable(rows(1015), [0, -1024, -1024]), true);
    assert.equal(isEqualitySolveUnrepresentable(rows(1013), [0, -1024, -1024]), false);
  });

  it("is false with no rows, more rows than columns, or a reflector that already overflows", () => {
    assert.equal(isEqualitySolveUnrepresentable([], []), false);
    assert.equal(isEqualitySolveUnrepresentable([[1], [1]], [0, 0]), false);
    assert.equal(isEqualitySolveUnrepresentable([[0, 1.4e308, 1.4e308]], [1]), false);
  });
});

describe("isEqualitySingular on rows of ordinary size", () => {
  it("passes no rows, independent rows, and rows small but past epsilon by more than the factor's rounding", () => {
    NONSINGULAR.forEach((rows) => assert.equal(isEqualitySingular(rows), false, JSON.stringify(rows)));
  });

  it("finds a row below or near epsilon, a repeated or dependent row, more rows than variables, and a row that is not a number", () => {
    SINGULAR.forEach((rows) => assert.equal(isEqualitySingular(rows), true, JSON.stringify(rows)));
  });
});
