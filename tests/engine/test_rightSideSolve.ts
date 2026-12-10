// solvedColumn, the power of two each column of MSOLVE's B is solved at: an ordinary column is solved as
// plain substitution solves it, a solution past the largest number steps the column down, and a column
// times a power of two gives the same values with the exponent moved (a column of zeros has none to move). Generated cases print their seed;
// rerun one with RIGHT_SIDE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom, type Random } from "./seededRandom.ts";
import { solvedColumn } from "../../src/engine/functions/rightSideSolve.ts";
import { equilibrated } from "../../src/engine/functions/equilibration.ts";
import { decompose, solve, type Decomposition, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";

const GENERATED_CASES = 300;
const MAX_SIDE = 6;
const SMALLEST_NORMAL = 2 ** -1022;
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

const randomEntry = (random: Random): number => (random() < 0.15 ? 0 : (random() - 0.5) * 2 ** Math.floor((random() * 2 - 1) * ENTRY_SPREAD));

const randomMatrix = (random: Random, rows: number, columns: number): Matrix =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => randomEntry(random)));

const baseSeed = Number(process.env["RIGHT_SIDE_SEED"] ?? Date.now() % 1_000_000);

describe(`solvedColumn moves with its column (seed ${baseSeed})`, () => {
  it("answers the column times 2^m with the same values and the exponent moved by m", () => {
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
      assert.deepEqual(solvedColumn(decomposition, shifted, balanced.rowExponents), { ...answer, exponent: answer.exponent + moved }, label);
    });
  });
});
