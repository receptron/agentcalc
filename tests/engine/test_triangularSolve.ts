// The triangular solves behind GPR's Cholesky: exact answers on small systems, the edges, and a
// generated property that L·z = b and L·Lᵀ·x = b hold to rounding.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { backSubstituted, choleskySolved, forwardSubstituted } from "../../src/engine/functions/triangular-solve-math.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const RESIDUAL_TOLERANCE = 1e-10;
const TRIALS = 200;
const MAX_SIZE = 12;
// Diagonals in [1, 4) keep the systems well conditioned; off-diagonals and right-hand sides are centred on 0.
const MIN_DIAGONAL = 1;
const DIAGONAL_RANGE = 3;
const OFF_DIAGONAL_RANGE = 2;
const RIGHT_SIDE_RANGE = 10;
const HALF = 0.5;

const centred = (random: Random, range: number): number => (random() - HALF) * range;

const lowerTimes = (lower: number[][], x: readonly number[]): number[] =>
  lower.map((row, i) => row.slice(0, i + 1).reduce((sum, value, j) => sum + value * (x[j] ?? 0), 0));
const lowerTransposeTimes = (lower: number[][], x: readonly number[]): number[] =>
  lower.map((_, i) => lower.slice(i).reduce((sum, row, k) => sum + (row[i] ?? 0) * (x[i + k] ?? 0), 0));

describe("triangular solves on small systems", () => {
  const lower = [
    [2, 0, 0],
    [1, 4, 0],
    [-3, 2, 5],
  ];

  it("solves L·z = b and Lᵀ·x = z exactly where the answers are exact", () => {
    assert.deepEqual(forwardSubstituted(lower, [2, 9, 6]), [1, 2, 1]);
    assert.deepEqual(backSubstituted(lower, [1, 10, 5]), [1, 2, 1]);
    assert.deepEqual(choleskySolved([[3]], [12]), [4 / 3]);
  });

  it("answers nothing for an empty system and ignores entries above the diagonal", () => {
    assert.deepEqual(forwardSubstituted([], []), []);
    assert.deepEqual(backSubstituted([], []), []);
    const dirty = lower.map((row, i) => row.map((value, j) => (j > i ? 99 : value)));
    assert.deepEqual(forwardSubstituted(dirty, [2, 9, 6]), [1, 2, 1]);
  });

  it("answers ±Infinity or NaN through a zero pivot, which a Cholesky factor never has", () => {
    assert.equal(forwardSubstituted([[0]], [1])[0], Number.POSITIVE_INFINITY);
    assert.ok(Number.isNaN(backSubstituted([[0]], [0])[0]));
  });
});

const baseSeed = Number(process.env["TRIANGULAR_SEED"] ?? Date.now() % 1_000_000);

const drawnLower = (random: Random, size: number): number[][] =>
  Array.from({ length: size }, (_, i) =>
    Array.from({ length: size }, (_cell, j) => (j > i ? 0 : j === i ? MIN_DIAGONAL + random() * DIAGONAL_RANGE : centred(random, OFF_DIAGONAL_RANGE))),
  );

describe(`generated systems (seed ${baseSeed}; rerun with TRIANGULAR_SEED=${baseSeed})`, () => {
  it("leaves residuals of rounding size for L·z = b, Lᵀ·x = b and L·Lᵀ·x = b", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const size = 1 + Math.floor(random() * MAX_SIZE);
      const lower = drawnLower(random, size);
      const b = Array.from({ length: size }, () => centred(random, RIGHT_SIDE_RANGE));
      const close = (actual: number[], label: string): void =>
        actual.forEach((value, i) => assert.ok(Math.abs(value - (b[i] ?? 0)) <= RESIDUAL_TOLERANCE, `${label} seed ${baseSeed} [${i}]`));
      close(lowerTimes(lower, forwardSubstituted(lower, b)), "forward");
      close(lowerTransposeTimes(lower, backSubstituted(lower, b)), "back");
      close(lowerTimes(lower, lowerTransposeTimes(lower, choleskySolved(lower, b))), "cholesky");
    });
  });
});
