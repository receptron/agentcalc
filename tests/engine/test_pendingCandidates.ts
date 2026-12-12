// The spill candidates a read must consider: those at or above its row are a prefix of the list in
// reading order, and a leading run of settled ones can be skipped.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { endOfRowsUpTo, firstUnsettled } from "../../src/engine/pendingCandidates.ts";
import type { CellCoordinates } from "../../src/engine/cellCoordinates.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { between } from "./gridReadGenerator.ts";

const at = (row: number, col = 0): CellCoordinates => ({ row, col });
const SEEDS = 2000;
const MAX_LENGTH = 12;
const MAX_ROW = 6;

/** A list in reading order: rows never decrease, columns rising within a row. */
const readingOrder = (random: Random): CellCoordinates[] =>
  Array.from({ length: between(random, 0, MAX_LENGTH) }, () => at(between(random, 0, MAX_ROW), between(random, 0, MAX_ROW))).toSorted(
    (a, b) => a.row - b.row || a.col - b.col,
  );

describe("endOfRowsUpTo", () => {
  it("ends the prefix after the last candidate at or above the row", () => {
    const candidates = [at(0), at(0, 3), at(2), at(2, 1), at(5)];
    assert.deepEqual(
      [-1, 0, 1, 2, 4, 5, 9, Infinity].map((row) => endOfRowsUpTo(candidates, row)),
      [0, 2, 2, 4, 4, 5, 5, 5],
    );
  });
  it("is 0 for no candidates, and for a row above them all", () => {
    assert.equal(endOfRowsUpTo([], 3), 0);
    assert.equal(endOfRowsUpTo([at(4)], 3), 0);
    assert.equal(endOfRowsUpTo([at(4)], Number.NaN), 0);
  });
  it(`keeps exactly the candidates a plain scan keeps (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const random = seededRandom(seed);
      const candidates = readingOrder(random);
      const row = between(random, -1, MAX_ROW + 1);
      assert.deepEqual(
        candidates.slice(0, endOfRowsUpTo(candidates, row)),
        candidates.filter((candidate) => candidate.row <= row),
        `seed ${seed}`,
      );
    });
  });
});

const settledAt = (rows: number[]) => (candidate: CellCoordinates) => rows.includes(candidate.row);

describe("firstUnsettled", () => {
  it("skips the leading settled run from the start given", () => {
    const candidates = [at(0), at(1), at(2), at(3)];
    assert.equal(firstUnsettled(candidates, 0, settledAt([0, 1, 3])), 2);
    assert.equal(firstUnsettled(candidates, 3, settledAt([0, 1, 3])), 4);
    assert.equal(firstUnsettled(candidates, 1, settledAt([])), 1);
  });
  it("is the length when all are settled, there are none, or the start is past the end", () => {
    assert.equal(firstUnsettled([at(0), at(1)], 0, settledAt([0, 1])), 2);
    assert.equal(firstUnsettled([], 0, settledAt([])), 0);
    assert.equal(firstUnsettled([at(0)], 5, settledAt([])), 1);
  });
});
