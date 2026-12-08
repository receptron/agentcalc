// SUMPRODUCT over sparse reads whose unkept places hold their column's filler: when it answers, it gives
// what the tables written out whole give; it declines (null) when adding the filler products at once
// could round differently from adding them place by place.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sumOfFilledProducts } from "../../src/engine/filledProducts.ts";
import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import { sumOfProducts } from "../../src/engine/functions/matrix-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { grid } from "./sparseGridCases.ts";

const filled = (columns: number, rows: number, kept: CellValue[][], fillers: CellValue[]): SparseGrid => ({
  ...grid(
    columns,
    rows,
    kept.flat().map((value, place) => [place, value]),
  ),
  fillers,
});

/** The table a filled grid stands for: kept places as kept, every other place its column's filler. */
function tableOf({ size, columns, places, values, fillers }: SparseGrid): CellValue[][] {
  const kept = new Map(places.map((place, index) => [place, values[index] ?? ""]));
  const cellAt = (place: number): CellValue => kept.get(place) ?? fillers?.[place % columns] ?? "";
  return Array.from({ length: size / columns }, (_row, row) => Array.from({ length: columns }, (_col, col) => cellAt(row * columns + col)));
}

describe("sumOfFilledProducts", () => {
  it("adds every unkept place's filler product", () => {
    assert.equal(sumOfFilledProducts([filled(1, 1000, [[1], [2]], [1])]), 1001);
    assert.equal(sumOfFilledProducts([filled(1, 1000, [[1], [2]], [3]), filled(1, 1000, [[5], [7]], [2])]), 5 + 14 + 998 * 6);
  });
  it("sums only the kept places when every filler product is zero", () => {
    assert.equal(sumOfFilledProducts([filled(2, 500, [[0.1, 0.2]], [0, ""])]), 0.1 + 0.2);
  });
  it("declines a whole number of filler products that are not whole, or too large to add exactly", () => {
    assert.equal(sumOfFilledProducts([filled(1, 1000, [[1]], [0.1])]), null);
    assert.equal(sumOfFilledProducts([filled(1, 1000, [[0.5]], [1])]), null);
    assert.equal(sumOfFilledProducts([filled(1, 1000, [[1]], [Number.MAX_SAFE_INTEGER])]), null);
  });
  it("answers the first error in reading order, a filler's standing at its column's first unkept place", () => {
    assert.equal(sumOfFilledProducts([filled(2, 10, [[1, 2]], [NA_ERROR, 1])]), NA_ERROR);
    assert.equal(sumOfFilledProducts([filled(2, 10, [[1, DIV_ZERO_ERROR]], [NA_ERROR, 1])]), DIV_ZERO_ERROR);
    assert.equal(
      sumOfFilledProducts([
        filled(
          2,
          10,
          [
            [1, 2],
            [3, DIV_ZERO_ERROR],
          ],
          [NA_ERROR, 1],
        ),
      ]),
      DIV_ZERO_ERROR,
    );
    assert.equal(sumOfFilledProducts([filled(2, 10, [[1, 2]], [1, 1]), filled(2, 10, [[1, 2]], [DIV_ZERO_ERROR, 1])]), DIV_ZERO_ERROR);
  });
  it("answers #VALUE! for grids of different shapes, and an empty grid as nothing", () => {
    assert.equal(sumOfFilledProducts([filled(1, 10, [], [1]), filled(1, 11, [], [1])]), VALUE_ERROR);
    assert.equal(sumOfFilledProducts([filled(1, 0, [], [1])]), 0);
  });
  it("sums as sumOfSparseProducts when no grid has fillers", () => {
    assert.equal(sumOfFilledProducts([grid(1, 1000, [[3, 2]])]), 2);
  });
});

const CELLS: CellValue[] = [1, 2, -3, 0, 0, 0.1, 2.5, 1e16, "", "", "a", true, false, NA_ERROR, DIV_ZERO_ERROR];
const WHOLE_CELLS: CellValue[] = [1, 2, -3, 0, "", "a", true, false];
const SEEDS = 3000;
const MAX_SIDE = 4;
const MAX_ROWS = 40;
const ERROR_SHARE = 0.2;
const WHOLE_SHARE = 0.6;

const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));

function generatedGrid(random: Random, rows: number, columns: number, cells: CellValue[]): SparseGrid {
  const keptRows = between(random, 0, rows);
  const kept = Array.from({ length: keptRows }, () => Array.from({ length: columns }, () => pick(random, cells)));
  return filled(
    columns,
    rows,
    kept,
    Array.from({ length: columns }, () => pick(random, cells)),
  );
}

function generatedGrids(random: Random): SparseGrid[] {
  const [rows, columns] = [between(random, 0, MAX_ROWS), between(random, 1, MAX_SIDE)];
  const base = random() < WHOLE_SHARE ? WHOLE_CELLS : CELLS;
  const cells = random() < ERROR_SHARE ? base : base.filter((cell) => typeof cell !== "object");
  return Array.from({ length: between(random, 1, 3) }, () => generatedGrid(random, rows, columns, cells));
}

describe("sumOfFilledProducts over generated grids", () => {
  it(`answers, when it answers, as the tables written out whole (seeds 0–${SEEDS - 1})`, () => {
    const answered = Array.from({ length: SEEDS }, (_, seed) => seed).filter((seed) => {
      const grids = generatedGrids(seededRandom(seed));
      const answer = sumOfFilledProducts(grids);
      if (answer !== null) assert.deepEqual(answer, sumOfProducts(grids.map(tableOf)), `seed ${seed}`);
      return answer !== null;
    });
    assert.ok(answered.length > SEEDS / 2, `answered ${answered.length}`);
  });
});
