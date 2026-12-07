// An area cut into runs: cells of a row inside the grid, and counts of places past it. Read back
// place by place, the runs are the area's cells in reading order, each told inside or past the grid
// exactly as the grid's reach tells it, and no run is listed per row past the grid.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { areaRuns, isInsideRun, type AreaRun } from "../../src/engine/areaRuns.ts";
import { areaCells, reachOf, type CellArea, type GridReach } from "../../src/engine/cellArea.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const LAST_ROW = 1_048_575;
const LAST_COL = 16_383;
const CASES = 400;
const SEED = 676;
const SPAN = 7;

const reach = (lengths: number[]): GridReach => reachOf(lengths.map((length) => Array.from({ length }, () => 0)));
const area = (firstRow: number, lastRow: number, firstCol: number, lastCol: number): CellArea => ({ firstRow, lastRow, firstCol, lastCol });

/** Each place of the runs in reading order: "in" for a cell inside the grid, "past" for one past it. */
const placesOf = (runs: readonly AreaRun[]): string[] =>
  runs.flatMap((run) =>
    isInsideRun(run)
      ? Array.from({ length: run.lastCol - run.firstCol + 1 }, (_, i) => `in ${run.row},${run.firstCol + i}`)
      : Array.from({ length: run.blanks }, () => "past"),
  );

/** The same, told cell by cell from the whole area. */
const placesByCell = (cells: CellArea, grid: GridReach): string[] =>
  areaCells(cells).map(({ row, col }) => (row >= 0 && row < grid.rows && col >= 0 && col < grid.rowLength(row) ? `in ${row},${col}` : "past"));

describe("areaRuns", () => {
  it("a column reaching past the grid: one run per row inside, then one run for every row past it", () =>
    assert.deepEqual(areaRuns(area(0, LAST_ROW, 1, 1), reach([3, 2])), [
      { row: 0, firstCol: 1, lastCol: 1 },
      { row: 1, firstCol: 1, lastCol: 1 },
      { blanks: LAST_ROW - 1 },
    ]));

  it("the sheet's every cell past a two-row grid costs a few runs", () => {
    const runs = areaRuns(area(1, LAST_ROW, 1, LAST_COL), reach([3, 2]));
    assert.deepEqual(runs, [{ row: 1, firstCol: 1, lastCol: 1 }, { blanks: LAST_ROW * LAST_COL - 1 }]);
  });

  it("a ragged grid: a short row's places past its end join the next row's places before the grid", () =>
    assert.deepEqual(areaRuns(area(0, 2, 0, 2), reach([3, 1, 2])), [
      { row: 0, firstCol: 0, lastCol: 2 },
      { row: 1, firstCol: 0, lastCol: 0 },
      { blanks: 2 },
      { row: 2, firstCol: 0, lastCol: 1 },
      { blanks: 1 },
    ]));

  it("an area wholly inside the grid has no run past it", () =>
    assert.deepEqual(areaRuns(area(0, 0, 0, 1), reach([2])), [{ row: 0, firstCol: 0, lastCol: 1 }]));

  it("an empty grid: every place is past it", () => assert.deepEqual(areaRuns(area(4, 9, 2, 3), reach([])), [{ blanks: 12 }]));

  it("an empty row inside the grid's rows is past the grid", () =>
    assert.deepEqual(areaRuns(area(0, 1, 0, 0), reach([0, 1])), [{ blanks: 1 }, { row: 1, firstCol: 0, lastCol: 0 }]));

  it("an area with a last row or column before the first has no runs", () => {
    assert.deepEqual(areaRuns(area(3, 2, 0, 0), reach([5, 5, 5, 5])), []);
    assert.deepEqual(areaRuns(area(0, 0, 3, 2), reach([5])), []);
  });

  it("rows and columns before the grid's first are past it", () =>
    assert.deepEqual(areaRuns(area(-1, 0, -1, 0), reach([1])), [{ blanks: 3 }, { row: 0, firstCol: 0, lastCol: 0 }]));
});

const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));

/** A small grid of ragged rows and an area around it, reaching past it on any side. */
function generatedCase(random: Random): { cells: CellArea; grid: GridReach } {
  const grid = reach(Array.from({ length: between(random, 0, SPAN) }, () => between(random, 0, SPAN)));
  const [firstRow, firstCol] = [between(random, -1, SPAN), between(random, -1, SPAN)];
  return { cells: area(firstRow, between(random, firstRow - 1, SPAN + 2), firstCol, between(random, firstCol - 1, SPAN + 2)), grid };
}

describe("areaRuns over generated grids", () => {
  it(`tells each place inside or past the grid as a cell-by-cell walk does (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: CASES }, () => generatedCase(random)).forEach(({ cells, grid }) =>
      assert.deepEqual(placesOf(areaRuns(cells, grid)), placesByCell(cells, grid), JSON.stringify(cells)),
    );
  });

  it("never lists two runs past the grid side by side", () => {
    const random = seededRandom(SEED + 1);
    Array.from({ length: CASES }, () => generatedCase(random)).forEach(({ cells, grid }) => {
      const runs = areaRuns(cells, grid);
      runs.slice(1).forEach((run, index) => assert.ok(isInsideRun(run) || isInsideRun(runs[index] ?? run), JSON.stringify(cells)));
    });
  });
});
