// solvedColumn, the power of two each column of MSOLVE's B is solved at: an ordinary column is solved as
// plain substitution solves it, a solution past the largest number steps the column down, and a column
// times a power of two gives the same answer moved by that power, compared exactly as integer · 2^power
// (an entry subnormal in either frame may be off by that frame's smallest number). Generated cases print their seed;
// rerun one with RIGHT_SIDE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom, type Random } from "./seededRandom.ts";
import { atMost, distance, dyadicOf, type Dyadic } from "./exactDyadic.ts";
import { entriesNearBelowNormalAt, keptBelowNormal, solvedColumn, summed, type ScaledSolution } from "../../src/engine/functions/rightSideSolve.ts";
import { equilibrated } from "../../src/engine/functions/equilibration.ts";
import { decompose, solve, type Decomposition, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";

const GENERATED_CASES = 300;
const MAX_SIDE = 6;
const SMALLEST_NORMAL = 2 ** -1022;
const SMALLEST_POWER = -1074;
// Entries span 2^±ENTRY_SPREAD; columns are shifted by up to 2^±COLUMN_SHIFT.
const ENTRY_SPREAD = 300;
const COLUMN_SHIFT = 600;

function decomposed(matrix: Matrix): Decomposition {
  const decomposition = decompose(matrix);
  if (decomposition === null) return assert.fail("singular");
  return decomposition;
}

const isNormalOrZero = (value: number): boolean => value === 0 || (Math.abs(value) >= SMALLEST_NORMAL && Number.isFinite(value));

describe("solvedColumn", () => {
  it("solves a column of zeros as plain substitution does, at no shift", () => {
    const decomposition = decomposed([
      [-2, 1],
      [1, 3],
    ]);
    assert.deepEqual(solvedColumn(decomposition, [0, 0], [0, 0]), { values: solve(decomposition, [0, 0]), exponent: 0 });
  });

  it("answers an ordinary column as plain substitution, shifted by a power of two", () => {
    const decomposition = decomposed([
      [1.5, -0.25, 0.5],
      [0.125, 1, 0.75],
      [-1, 0.5, 1.25],
    ]);
    const { values, exponent } = solvedColumn(decomposition, [3, -40, 0.5], [0, 0, 0]);
    assert.deepEqual(
      values.map((value) => timesPowerOfTwo(value, exponent)),
      solve(decomposition, [3, -40, 0.5]),
    );
  });

  it("steps the column down while the solution passes the largest number", () => {
    const decomposition = decomposed([
      [2 ** -600, 1],
      [0, 2 ** -600],
    ]);
    const { values, exponent } = solvedColumn(decomposition, [0, 1], [0, 0]);
    assert.ok(values.every(Number.isFinite));
    assert.equal(timesPowerOfTwo(values[1] ?? 0, exponent), 2 ** 600);
    assert.equal(values[0], -(2 ** (1200 - exponent)));
  });
});

describe("entriesNearBelowNormalAt", () => {
  it("keeps the nonzero entries that the shifts take within the margin above the normal range or below it", () => {
    assert.deepEqual(entriesNearBelowNormalAt([1, 2 ** -1000, 0, -(2 ** -900)], [0, 0, 0, 0], 0), [0, 2 ** -1000, 0, 0]);
    assert.deepEqual(entriesNearBelowNormalAt([2 ** -959, 2 ** -958], [0, 0], 0), [2 ** -959, 0]);
  });

  it("counts the row's and the column's shift, and keeps an entry the shift takes past the smallest number", () => {
    assert.deepEqual(entriesNearBelowNormalAt([2 ** -958, 2 ** -958], [0, 1], 0), [0, 2 ** -958]);
    assert.deepEqual(entriesNearBelowNormalAt([2 ** -958], [0], 1), [2 ** -958]);
    assert.deepEqual(entriesNearBelowNormalAt([Number.MIN_VALUE], [0], 2), [Number.MIN_VALUE]);
  });

  it("answers an empty column as empty, and keeps no infinity or NaN", () => {
    assert.deepEqual(entriesNearBelowNormalAt([], [], 0), []);
    assert.deepEqual(entriesNearBelowNormalAt([Number.POSITIVE_INFINITY, Number.NaN], [0, 0], 0), [0, 0]);
  });
});

describe("summed", () => {
  const scaled = (values: number[], exponent: number): ScaledSolution => ({ values, exponent });

  it("adds the parts entry by entry, each shifted back", () => {
    assert.deepEqual(summed(scaled([1, 2 ** -1074], 1), scaled([0.5, 2 ** -1074], 0), [0, 0]), [2.5, 3 * 2 ** -1074]);
    assert.deepEqual(summed(scaled([1], 0), scaled([1], 0), [3]), [2 ** -2]);
  });

  it("answers the other part where one is exactly 0, keeping the sign of a zero that underflowed", () => {
    assert.ok(Object.is(summed(scaled([0], 0), scaled([-(2 ** -600)], -600), [0])[0], -0));
    assert.ok(Object.is(summed(scaled([-(2 ** -600)], -600), scaled([0], 0), [0])[0], -0));
    assert.ok(Object.is(summed(scaled([-0], 0), scaled([0], 0), [0])[0], 0));
  });

  it("answers NaN where both parts are nonzero and their sum is 0, cancelled or underflowed, as its sign is unknown", () => {
    assert.ok(Number.isNaN(summed(scaled([-1], 1), scaled([2], 0), [0])[0]));
    assert.ok(Number.isNaN(summed(scaled([-(2 ** -600)], -600), scaled([2 ** -600], -500), [0])[0]));
  });

  it("answers an empty rest as empty and reads a missing entry apart as 0", () => {
    assert.deepEqual(summed(scaled([], 0), scaled([1], 0), []), []);
    assert.deepEqual(summed(scaled([3], 0), scaled([], 0), [0]), [3]);
  });
});

describe("keptBelowNormal", () => {
  it("takes the finer entry only where the answer's is below the normal range", () => {
    assert.deepEqual(keptBelowNormal([1, 2 ** -1030, 0], [3, 2 ** -1029, Number.MIN_VALUE]), [1, 2 ** -1029, Number.MIN_VALUE]);
  });

  it("keeps the answer's entry where the finer one is not finite or missing", () => {
    assert.deepEqual(keptBelowNormal([2 ** -1030, 0, Number.MIN_VALUE], [Number.POSITIVE_INFINITY, Number.NaN]), [2 ** -1030, 0, Number.MIN_VALUE]);
  });

  it("keeps a normal entry, an infinity and NaN of the answer whatever the finer one holds", () => {
    assert.deepEqual(keptBelowNormal([2 ** -1022, Number.NEGATIVE_INFINITY, Number.NaN], [1, 2, 3]), [2 ** -1022, Number.NEGATIVE_INFINITY, Number.NaN]);
    assert.deepEqual(keptBelowNormal([], [1]), []);
  });
});

const randomEntry = (random: Random): number => (random() < 0.15 ? 0 : (random() - 0.5) * 2 ** Math.floor((random() * 2 - 1) * ENTRY_SPREAD));

const randomMatrix = (random: Random, rows: number, columns: number): Matrix =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => randomEntry(random)));

const baseSeed = Number(process.env["RIGHT_SIDE_SEED"] ?? Date.now() % 1_000_000);

const isSubnormal = (value: number): boolean => value !== 0 && Math.abs(value) < SMALLEST_NORMAL;

/** Entry `row` of `solution` as the number it stands for, value · 2^exponent, exactly. */
function answered({ values, exponent }: ScaledSolution, row: number): Dyadic {
  const { integer, power } = dyadicOf(values[row] ?? 0);
  return { integer, power: power + exponent };
}

/** How far apart the two frames may put entry `row`: nothing, or the smallest number of a frame it is subnormal in. */
function allowance(left: ScaledSolution, right: ScaledSolution, row: number): Dyadic {
  const subnormalIn = [left, right].filter(({ values }) => isSubnormal(values[row] ?? 0)).map(({ exponent }) => exponent);
  return subnormalIn.length === 0 ? { integer: 0n, power: 0 } : { integer: 1n, power: SMALLEST_POWER + Math.max(...subnormalIn) };
}

/** `moved` answers what `answer` does, times 2^shift, entry by entry. */
function assertSameAnswer(answer: ScaledSolution, moved: ScaledSolution, shift: number, label: string): void {
  if (!answer.values.every(Number.isFinite)) return assert.deepEqual(moved, { ...answer, exponent: answer.exponent + shift }, label);
  const expected: ScaledSolution = { ...answer, exponent: answer.exponent + shift };
  assert.ok(moved.values.every(Number.isFinite), label);
  answer.values.forEach((_, row) => {
    assert.ok(atMost(distance(answered(moved, row), answered(expected, row)), allowance(moved, expected, row)), `${label} entry ${row}`);
  });
}

describe(`solvedColumn moves with its column (seed ${baseSeed})`, () => {
  it("answers the column times 2^m with the same answer times 2^m", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const size = 1 + Math.floor(random() * MAX_SIDE);
      const balanced = equilibrated(randomMatrix(random, size, size));
      const decomposition = decompose(balanced.matrix);
      const column = randomMatrix(random, size, 1).map((row) => row[0] ?? 0);
      const m = Math.floor((random() * 2 - 1) * COLUMN_SHIFT);
      const shifted = column.map((value) => timesPowerOfTwo(value, m));
      if (decomposition === null || !shifted.every(isNormalOrZero) || !column.every(isNormalOrZero)) return;
      const label = `seed ${baseSeed}: ${JSON.stringify({ a: balanced.matrix, column, m })}`;
      const answer = solvedColumn(decomposition, column, balanced.rowExponents);
      const moved = column.every((value) => value === 0) ? 0 : m;
      assertSameAnswer(answer, solvedColumn(decomposition, shifted, balanced.rowExponents), moved, label);
    });
  });
});
