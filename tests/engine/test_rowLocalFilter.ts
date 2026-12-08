// FILTER over row-by-row reads (kept rows, then a filler row standing for every row below) must answer
// as FILTER over the tables written out whole whenever it answers, and decline (undefined) when the
// include filler keeps rows, the shapes differ, or include is wider than one column.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { filterRowLocal } from "../../src/engine/functions/rowLocalFilter.ts";
import { filterTable } from "../../src/engine/functions/array-functions-math.ts";
import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import { DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

/** A read of `rows` rows: the first rows kept, the filler row standing for the rest. */
const read = (rows: number, kept: CellValue[][], fillers: CellValue[]): SparseGrid => {
  const values = kept.flat();
  return { size: rows * fillers.length, columns: fillers.length, places: values.map((_, place) => place), values, fillers };
};

const whole = ({ size, columns, values, fillers }: SparseGrid): CellValue[][] =>
  Array.from({ length: size / columns }, (_, row) => (row * columns < values.length ? values.slice(row * columns, (row + 1) * columns) : [...(fillers ?? [])]));

describe("filterRowLocal", () => {
  it("keeps the kept rows the include keeps, and nothing when it keeps none", () => {
    assert.deepEqual(filterRowLocal(read(1000, [[1], [2], [3]], [""]), read(1000, [[true], [false], [true]], [false])), [[1], [3]]);
    assert.equal(filterRowLocal(read(1000, [[1]], [""]), read(1000, [[0]], [0])), null);
  });
  it("answers the first error of include, the filler's coming after every kept row", () => {
    assert.equal(filterRowLocal(read(10, [[1], [2]], [""]), read(10, [[true], [DIV_ZERO_ERROR]], [NA_ERROR])), DIV_ZERO_ERROR);
    assert.equal(filterRowLocal(read(10, [[1], [2]], [""]), read(10, [[true], [false]], [NA_ERROR])), NA_ERROR);
    assert.equal(filterRowLocal(read(10, [[1]], [""]), read(10, [[true]], ["x"])), VALUE_ERROR);
  });
  it("declines a filler that keeps rows, reads of different heights, and an include wider than one column", () => {
    assert.equal(filterRowLocal(read(10, [[1]], [""]), read(10, [[true]], [true])), undefined);
    assert.equal(filterRowLocal(read(10, [[1]], [""]), read(11, [[true]], [false])), undefined);
    assert.equal(filterRowLocal(read(10, [[1, 2]], ["", ""]), read(10, [[true, true]], [false, false])), undefined);
  });
});

const CELLS: CellValue[] = [1, 0, -2, 0.5, "", "x", true, false, NA_ERROR, DIV_ZERO_ERROR];
const FLAGS: CellValue[] = [true, false, false, 0, 1, 2, "", "x", NA_ERROR];
const SEEDS = 3000;
const MAX_ROWS = 12;
const MAX_WIDTH = 3;
const TALLER_INCLUDE_SHARE = 0.1;
const MIN_ANSWERED_SHARE = 1 / 3;

const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));

function generatedReads(random: Random): [SparseGrid, SparseGrid] {
  const rows = between(random, 1, MAX_ROWS);
  const width = between(random, 1, MAX_WIDTH);
  const kept = (count: number, columns: number, cells: CellValue[]) =>
    Array.from({ length: count }, () => Array.from({ length: columns }, () => pick(random, cells)));
  const array = read(rows, kept(between(random, 0, rows), width, CELLS), kept(1, width, CELLS)[0] ?? []);
  const includeRows = random() < TALLER_INCLUDE_SHARE ? rows + 1 : rows;
  return [array, read(includeRows, kept(between(random, 0, rows), 1, FLAGS), [pick(random, FLAGS)])];
}

describe("filterRowLocal over generated reads", () => {
  it(`answers, when it answers, as FILTER over the tables written out whole (seeds 0–${SEEDS - 1})`, () => {
    const answered = Array.from({ length: SEEDS }, (_, seed) => seed).filter((seed) => {
      const [array, include] = generatedReads(seededRandom(seed));
      const answer = filterRowLocal(array, include);
      if (answer !== undefined) assert.deepEqual(answer, filterTable(whole(array), whole(include)), `seed ${seed}`);
      return answer !== undefined;
    });
    assert.ok(answered.length > SEEDS * MIN_ANSWERED_SHARE, `answered ${answered.length}`);
  });
});
