// diagonalSolve: which matrices are diagonal with their rows shuffled, and X for them as one division per entry.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { permutedDiagonalColumns, permutedDiagonalSolution } from "../../src/engine/functions/diagonalSolve.ts";

const SMALLEST_NORMAL = 2 ** -1022;

describe("permutedDiagonalColumns", () => {
  it("answers each row's column for a diagonal matrix and one with its rows shuffled", () => {
    assert.deepEqual(
      permutedDiagonalColumns([
        [2, 0],
        [0, -3],
      ]),
      [0, 1],
    );
    assert.deepEqual(
      permutedDiagonalColumns([
        [0, 0, 5],
        [1e-300, 0, 0],
        [0, -0.5, 0],
      ]),
      [2, 0, 1],
    );
    assert.deepEqual(permutedDiagonalColumns([[7]]), [0]);
  });

  it("reads -0 as zero", () => {
    assert.deepEqual(
      permutedDiagonalColumns([
        [-0, 4],
        [4, -0],
      ]),
      [1, 0],
    );
  });

  it("answers null for a row with two nonzero entries, a row of zeros, or a column taken twice", () => {
    [
      [
        [1, 1e-300],
        [0, 1],
      ],
      [
        [0, 0],
        [0, 1],
      ],
      [
        [1, 0],
        [2, 0],
      ],
    ].forEach((a) => assert.equal(permutedDiagonalColumns(a), null));
  });

  it("answers null for a matrix that is not square or holds an entry that is not finite", () => {
    [
      [[1, 0]],
      [[1], [0]],
      [
        [Number.POSITIVE_INFINITY, 0],
        [0, 1],
      ],
      [
        [Number.NaN, 0],
        [0, 1],
      ],
    ].forEach((a) => assert.equal(permutedDiagonalColumns(a), null));
  });
});

describe("permutedDiagonalSolution", () => {
  it("divides each row of B by its row's entry, placing it at that entry's column", () => {
    const a = [
      [0, 4],
      [0.5, 0],
    ];
    const columnOfRow = permutedDiagonalColumns(a) ?? [];
    assert.deepEqual(
      permutedDiagonalSolution(
        a,
        [
          [2, -8],
          [3, 1],
        ],
        columnOfRow,
      ),
      [
        [6, 2],
        [0.5, -2],
      ],
    );
  });

  it("rounds each quotient once, below the normal range as well, and keeps signs of zero", () => {
    const a = [
      [3, 0],
      [0, -2],
    ];
    const answer = permutedDiagonalSolution(a, [[SMALLEST_NORMAL], [0]], [0, 1]);
    assert.equal(answer[0]?.[0], SMALLEST_NORMAL / 3);
    assert.ok(Object.is(answer[1]?.[0], -0));
  });

  it("answers a quotient past the largest number as an infinity and an empty B row as empty", () => {
    const answer = permutedDiagonalSolution([[0.5]], [[Number.MAX_VALUE]], [0]);
    assert.equal(answer[0]?.[0], Number.POSITIVE_INFINITY);
    assert.deepEqual(permutedDiagonalSolution([[2]], [[]], [0]), [[]]);
  });
});
