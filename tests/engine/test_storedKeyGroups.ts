// storedKeysByRow and storedKeyGroups against keysPerPoint and groupedPoints on the same cells laid out: the rule is
// that stored keys take the same shape decision and make the same groups in the same order, so it is checked over
// generated rectangles rather than listed case by case.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { groupedPoints, keysPerPoint } from "../../src/engine/functions/series-groups-math.ts";
import { storedKeyGroups, storedKeysByRow } from "../../src/engine/functions/storedKeyGroups.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, runSeededChecks, type Random } from "./seededRandom.ts";

// Cells that tell apart number and text, case, false and zero and blank; null is a place with no stored cell. Half the
// rectangles hold no error, so their groups are compared; the other half hold many, so the first error's order is.
const CELLS: readonly (CellValue | null)[] = [null, null, null, "", 0, false, true, 1, "1", "x", "X"];
const ERRORS: readonly CellValue[] = [DIV_ZERO_ERROR, NA_ERROR];
const ERROR_ODDS: readonly number[] = [0, 0.3];
const ROW_ODDS = 0.5;
const MAX_SIDE = 4;
const BASE_SEED = 722;
const SEEDS = 400;
const SHEET_COLUMNS = 16384;
const WIDE_PLACE = 2 ** 32;

const cell = (random: Random, errorOdds: number): CellValue | null => (random() < errorOdds ? pick(random, ERRORS) : pick(random, CELLS));
const side = (random: Random): number => 1 + Math.floor(random() * MAX_SIDE);

/** The stored form of a rectangle: the places holding a cell, in row-major order. */
function stored(cells: readonly (readonly (CellValue | null)[])[], columns: number): SparseGrid {
  const kept = cells.flat().flatMap((value, place) => (value === null ? [] : [{ place, value }]));
  return { size: cells.length * columns, columns, places: kept.map(({ place }) => place), values: kept.map(({ value }) => value) };
}

/** A rectangle's shape decision and groups, stored against laid out, for a point count matching either side or none. */
function sameAsLaidOut(random: Random, where: string): void {
  const [rows, columns] = [side(random), side(random)];
  const errorOdds = pick(random, ERROR_ODDS);
  const cells = Array.from({ length: rows }, () => Array.from({ length: columns }, () => cell(random, errorOdds)));
  const count = pick(random, [rows, columns, 1, rows + columns]);
  const isRow = random() < ROW_ODDS;
  const keys = keysPerPoint(
    cells.map((row) => row.map((value) => value ?? "")),
    count,
    isRow,
  );
  const byRow = storedKeysByRow(stored(cells, columns), count, isRow);
  if (isSpreadsheetErrorValue(keys) || isSpreadsheetErrorValue(byRow)) {
    assert.deepEqual(byRow, keys, `${where} shape`);
    return;
  }
  assert.deepEqual(storedKeyGroups(stored(cells, columns), byRow), groupedPoints(keys), `${where} groups`);
}

describe("stored key groups against the same cells laid out (#722)", () => {
  it("take the same shape decision and make the same groups in the same order", () => {
    runSeededChecks(BASE_SEED, SEEDS, [sameAsLaidOut]);
  });

  it("keep keys apart whose places lie past what 32 bits hold", () => {
    const rows = WIDE_PLACE / SHEET_COLUMNS + 2;
    const grid: SparseGrid = { size: rows * SHEET_COLUMNS, columns: SHEET_COLUMNS, places: [0, WIDE_PLACE + 1], values: ["x", "x"] };
    const groups = storedKeyGroups(grid, true);
    assert.ok(!isSpreadsheetErrorValue(groups));
    // Sizes, not the groups themselves: a failing comparison would print every blank row's point.
    assert.equal(groups[0]?.length, 1);
    assert.equal(groups.find((group) => group.includes(rows - 2))?.length, 1);
  });
});
