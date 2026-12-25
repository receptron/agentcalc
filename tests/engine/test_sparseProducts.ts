// SUMPRODUCT and the pairing sums over sparse reads: a place no read keeps is blank, so visiting only the
// kept places gives the answer of the tables read whole — the same products, added in the same order.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { firstErrorOf, gridOfTable, keptPairs, sumOfSparseProducts } from "../../src/engine/sparseProducts.ts";
import { denseCells, type SparseCells, type SparseGrid } from "../../src/engine/sparseCells.ts";
import { sumOfProducts } from "../../src/engine/functions/matrix-math.ts";
import { numericPairs, storedNumericPairs } from "../../src/engine/functions/analysis-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { grid } from "./sparseGridCases.ts";

describe("gridOfTable", () => {
  it("keeps every place of a table, row by row", () => {
    assert.deepEqual(
      gridOfTable([
        [1, ""],
        ["a", 2],
      ]),
      { size: 4, columns: 2, places: [0, 1, 2, 3], values: [1, "", "a", 2] },
    );
  });
  it("has no grid for rows of different lengths, and an empty one for no rows", () => {
    assert.equal(gridOfTable([[1, 2], [3]]), null);
    assert.deepEqual(gridOfTable([]), { size: 0, columns: 0, places: [], values: [] });
  });
});

describe("sumOfSparseProducts", () => {
  it("adds the products at the places the reads keep; a place kept by one read only is 0", () => {
    const first = grid(2, 1000, [
      [0, 2],
      [3, 4],
      [1999, 5],
    ]);
    const second = grid(2, 1000, [
      [0, 3],
      [3, "x"],
      [1999, 2],
      [7, 9],
    ]);
    assert.equal(sumOfSparseProducts([first, second]), 16);
    assert.equal(sumOfSparseProducts([first]), 11);
  });
  it("answers #VALUE! for different sizes or widths, before an error cell", () => {
    const withError = grid(2, 3, [[1, DIV_ZERO_ERROR]]);
    assert.equal(sumOfSparseProducts([withError, grid(3, 2, [])]), VALUE_ERROR);
    assert.equal(sumOfSparseProducts([withError, grid(2, 4, [])]), VALUE_ERROR);
    assert.equal(sumOfSparseProducts([withError, grid(2, 3, [])]), DIV_ZERO_ERROR);
  });
  it("answers the first error in argument order", () => {
    assert.equal(sumOfSparseProducts([grid(1, 3, [[2, NA_ERROR]]), grid(1, 3, [[0, DIV_ZERO_ERROR]])]), NA_ERROR);
  });
  it("is 0 when nothing is kept", () => assert.equal(sumOfSparseProducts([grid(4, 4, []), grid(4, 4, [])]), 0));
});

// One more kept cell than V8's Map holds, in a read of more places than any sheet.
const PAST_MAP_LIMIT = 2 ** 24 + 1;
const HUGE_SIZE = 2 ** 32;

describe("keptPairs and firstErrorOf", () => {
  it("pairs the first read's kept cells with the second's at the same places", () => {
    assert.deepEqual(
      keptPairs(
        grid(1, 9, [
          [1, 2],
          [5, "a"],
        ]),
        grid(3, 3, [
          [1, 7],
          [8, 1],
        ]),
      ),
      [
        [2, "a"],
        [7, ""],
      ],
    );
    assert.deepEqual(keptPairs(grid(1, 9, []), grid(1, 9, [[0, 1]])), [[], []]);
  });
  it("pairs against a read keeping more cells than V8's Map size limit", () => {
    const kept = Array.from({ length: PAST_MAP_LIMIT }, (_, place) => place);
    const second = { size: HUGE_SIZE, places: kept, values: kept.map((place) => (place === 1 ? 2 : 1)) };
    assert.deepEqual(keptPairs({ size: HUGE_SIZE, places: [0, 1], values: [1, 2] }, second), [
      [1, 2],
      [1, 2],
    ]);
  });
  it("finds the first error of the reads in order, or none", () => {
    assert.equal(firstErrorOf([grid(1, 2, [[1, 1]]), grid(1, 2, [[0, NA_ERROR]])]), NA_ERROR);
    assert.equal(firstErrorOf([grid(1, 2, [[1, 1]])]), undefined);
  });
});

const CELLS: CellValue[] = [1, 2, -3, 0.1, 2.5, 1e200, -1e200, 0, "", "", "", "", "a", true, false, NA_ERROR, DIV_ZERO_ERROR];
const ERROR_SHARE = 0.3;
const SHAPE_CHANGE_SHARE = 0.15;
const KEPT_BLANK_SHARE = 0.2;
const MAX_SIDE = 5;
const SEEDS = 2000;
const DENSE_READ_SHARE = 0.4;

const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));
const errorFree = (random: Random) => (random() < ERROR_SHARE ? CELLS : CELLS.filter((cell) => typeof cell !== "object"));

function table(random: Random, rows: number, columns: number): CellValue[][] {
  const cells = errorFree(random);
  return Array.from({ length: rows }, () => Array.from({ length: columns }, () => pick(random, cells)));
}

/** The table as a sparse read: its blank cells mostly left out, as the places past the sheet are. */
function sparseOf(random: Random, rows: CellValue[][]): SparseGrid {
  const columns = rows[0]?.length ?? 0;
  const kept = rows.flat().flatMap((value, place): [number, CellValue][] => (value !== "" || random() < KEPT_BLANK_SHARE ? [[place, value]] : []));
  return grid(columns, rows.length, kept);
}

function generatedTables(random: Random): CellValue[][][] {
  const [rows, columns] = [between(random, 1, MAX_SIDE), between(random, 1, MAX_SIDE)];
  return Array.from({ length: between(random, 1, 3) }, () =>
    random() < SHAPE_CHANGE_SHARE ? table(random, between(random, 1, MAX_SIDE), between(random, 1, MAX_SIDE)) : table(random, rows, columns),
  );
}

/** The pairing reading of two arrays read whole: the first error in either, else their numeric pairs. */
const densePairs = (first: CellValue[], second: CellValue[]) => [...first, ...second].find((cell) => typeof cell === "object") ?? numericPairs(first, second);

describe("generated tables read sparsely", () => {
  it(`SUMPRODUCT answers as over the tables read whole (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const random = seededRandom(seed);
      const tables = generatedTables(random);
      const reads = tables.map((rows) => (random() < 0.5 ? sparseOf(random, rows) : (gridOfTable(rows) ?? grid(0, 0, []))));
      assert.deepEqual(sumOfSparseProducts(reads), sumOfProducts(tables), `seed ${seed}`);
    });
  });
  it(`storedNumericPairs pairs as the arrays read whole (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const random = seededRandom(seed);
      const [first = [], second = []] = generatedTables(random).concat(generatedTables(random));
      const readOf = (rows: CellValue[][]): SparseCells => (random() < DENSE_READ_SHARE ? denseCells(rows.flat()) : sparseOf(random, rows));
      const [firstRead, secondRead] = [readOf(first), readOf(second)];
      assert.deepEqual(storedNumericPairs(firstRead, secondRead), densePairs(first.flat(), second.flat()), `seed ${seed}`);
    });
  });
});
