// The cells of a range a read visits: all of them in reading order, or only those inside the grid,
// without ever listing an area that covers the whole sheet. Rerun the generated part with
// CELL_AREA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { areaCells, areaCellsInGrid, areaSize, isAreaInGrid, reachOf, unitedReach, type CellArea, type GridReach } from "../../src/engine/cellArea.ts";
import { expandRangeOrCell, rangeOrCellArea } from "../../src/engine/formulaRefs.ts";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "../../src/engine/excelGrid.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["CELL_AREA_SEED"] ?? Date.now() % 100000);
const GENERATED_CASES = 2000;
const MAX_SIDE = 7;
const WHOLE_SHEET: CellArea = { firstRow: 0, lastRow: EXCEL_ROWS - 1, firstCol: 0, lastCol: EXCEL_COLUMNS - 1 };

const area = (firstRow: number, lastRow: number, firstCol: number, lastCol: number): CellArea => ({ firstRow, lastRow, firstCol, lastCol });
const grid = (lengths: number[]): GridReach => ({ rows: lengths.length, rowLength: (row) => lengths[row] ?? 0 });

describe("areaCells", () => {
  it("lists a rectangle top to bottom, left to right", () =>
    assert.deepEqual(areaCells(area(1, 2, 0, 1)), [
      { row: 1, col: 0 },
      { row: 1, col: 1 },
      { row: 2, col: 0 },
      { row: 2, col: 1 },
    ]));
  it("lists one cell, a row above the sheet included", () => assert.deepEqual(areaCells(area(-1, -1, 3, 3)), [{ row: -1, col: 3 }]));
  it("lists nothing for an inverted area", () => assert.deepEqual(areaCells(area(2, 1, 0, 0)), []));
  it("counts the cells it covers", () => {
    assert.equal(areaSize(area(1, 2, 0, 1)), 4);
    assert.equal(areaSize(WHOLE_SHEET), EXCEL_ROWS * EXCEL_COLUMNS);
  });
});

describe("areaCellsInGrid", () => {
  it("keeps only the cells inside each row's length", () =>
    assert.deepEqual(areaCellsInGrid(area(0, 3, 1, 5), grid([3, 1, 2])), [
      { row: 0, col: 1 },
      { row: 0, col: 2 },
      { row: 2, col: 1 },
    ]));
  it("visits only the grid of an area covering the whole sheet", { timeout: 10_000 }, () =>
    assert.deepEqual(areaCellsInGrid(WHOLE_SHEET, grid([2, 1])), [
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 1, col: 0 },
    ]),
  );
  it("finds nothing in an empty grid, above the sheet, or right of every row", () => {
    assert.deepEqual(areaCellsInGrid(area(0, 9, 0, 9), grid([])), []);
    assert.deepEqual(areaCellsInGrid(area(-1, -1, 0, 0), grid([5])), []);
    assert.deepEqual(areaCellsInGrid(area(0, 1, 4, 6), grid([4, 2])), []);
  });
});

describe("isAreaInGrid", () => {
  it("holds when every cell lies inside", () => assert.equal(isAreaInGrid(area(0, 1, 0, 1), grid([2, 3])), true));
  it("fails on a short row, a row past the grid, or a row above the sheet", () => {
    assert.equal(isAreaInGrid(area(0, 1, 0, 2), grid([3, 2])), false);
    assert.equal(isAreaInGrid(area(0, 2, 0, 0), grid([1, 1])), false);
    assert.equal(isAreaInGrid(area(-1, 0, 0, 0), grid([1])), false);
  });
  it("answers at once for an area covering the whole sheet", { timeout: 10_000 }, () => assert.equal(isAreaInGrid(WHOLE_SHEET, grid([2, 2])), false));
});

describe("grid reach", () => {
  it("of one grid is its rows and their lengths", () => {
    const reach = reachOf([[1, 2], undefined, [3]]);
    assert.deepEqual([reach.rows, reach.rowLength(0), reach.rowLength(1), reach.rowLength(2), reach.rowLength(3)], [3, 2, 0, 1, 0]);
  });
  it("of two grids is the longer of each", () => {
    const reach = unitedReach([[1, 2]], [[1], [1, 2, 3]]);
    assert.deepEqual([reach.rows, reach.rowLength(0), reach.rowLength(1)], [2, 2, 3]);
  });
});

describe("rangeOrCellArea", () => {
  it("reads a range in either corner order, lowercase and anchored", () => {
    assert.deepEqual(rangeOrCellArea("$b$3:a1"), area(0, 2, 0, 1));
    assert.deepEqual(rangeOrCellArea("B2:XFD1048576"), area(1, EXCEL_ROWS - 1, 1, EXCEL_COLUMNS - 1));
  });
  it("is null for a corner past the grid, a chain, or no reference", () => {
    ["A1:XFE1", "A1:A1048577", "A0:B2", "A1:B2:C3", "", "SUM", "A1:"].forEach((ref) => assert.equal(rangeOrCellArea(ref), null, ref));
  });
});

const corner = (random: Random): string =>
  `${pick(random, ["", "$"])}${indexToColumn(Math.floor(random() * MAX_SIDE))}${pick(random, ["", "$"])}${Math.floor(random() * MAX_SIDE)}`;
const reference = (random: Random): string => (random() < 0.3 ? corner(random) : `${corner(random)}:${corner(random)}`);
const lengths = (random: Random): number[] => Array.from({ length: Math.floor(random() * MAX_SIDE) }, () => Math.floor(random() * MAX_SIDE));

describe(`generated areas (seed ${SEED})`, () => {
  it("list what expandRangeOrCell lists, and inside a grid exactly its cells there", () => {
    const random = seededRandom(SEED);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [ref, rows] = [reference(random), lengths(random)];
      const listed = expandRangeOrCell(ref);
      const covered = rangeOrCellArea(ref);
      assert.deepEqual(covered ? areaCells(covered) : null, listed, ref);
      if (!covered || !listed) return;
      const inside = listed.filter(({ row, col }) => col < (rows[row] ?? 0));
      assert.deepEqual(areaCellsInGrid(covered, grid(rows)), inside, `${ref} ${JSON.stringify(rows)}`);
      assert.equal(isAreaInGrid(covered, grid(rows)), inside.length === listed.length, `${ref} ${JSON.stringify(rows)}`);
      assert.equal(areaSize(covered), listed.length, ref);
    });
  });
});
