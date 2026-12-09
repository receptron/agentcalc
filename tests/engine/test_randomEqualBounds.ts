// RANDARRAY's bounds: max below min is #VALUE!, equal bounds give that value everywhere. The rule both ways,
// Excel's recorded answers (tests/engine/fixtures/randarray-bounds-excel.json), and generated calls over sizes
// and bounds. Rerun one seed with RANDARRAY_BOUNDS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomTable } from "../../src/engine/functions/random-math.ts";
import { VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { assertRecordedCase, calculatedAround, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const draws = [0, 0.5, 0.999999];

describe("randomTable's bounds", () => {
  it("gives the bound everywhere when min equals max, decimal or whole", () => {
    draws.forEach((draw) => {
      assert.deepEqual(
        randomTable(2, 3, 4, 4, true, () => draw),
        [
          [4, 4, 4],
          [4, 4, 4],
        ],
        `whole, draw ${draw}`,
      );
      assert.deepEqual(
        randomTable(1, 2, -2.5, -2.5, false, () => draw),
        [[-2.5, -2.5]],
        `decimal, draw ${draw}`,
      );
    });
  });

  it("is #VALUE! for max below min, and for equal bounds that are not whole when whole numbers are asked", () => {
    assert.equal(
      randomTable(1, 1, 5, 1, true, () => 0.5),
      VALUE_ERROR,
    );
    assert.equal(
      randomTable(1, 1, 1, 0.999, false, () => 0.5),
      VALUE_ERROR,
    );
    assert.equal(
      randomTable(1, 1, 1.5, 1.5, true, () => 0.5),
      VALUE_ERROR,
    );
  });
});

describe("RANDARRAY's bounds, against Excel's recorded answers", () => {
  recordedCases("randarray-bounds-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const BOUNDS = [-3, -1.5, 0, 1, 2, 2.5, 7];
const MAX_SIZE = 3;
const CASES = 150;
const seed = Number(process.env["RANDARRAY_BOUNDS_SEED"] ?? Date.now() % 1_000_000);

function randomCall(random: Random): { formula: string; min: number; max: number; whole: boolean; rows: number; columns: number } {
  const [min, max] = [pick(random, BOUNDS), random() < 0.3 ? Number.NaN : pick(random, BOUNDS)];
  const settled = Number.isNaN(max) ? min : max;
  const whole = random() < 0.5;
  const [rows, columns] = [1 + Math.floor(random() * MAX_SIZE), 1 + Math.floor(random() * MAX_SIZE)];
  return { formula: `=RANDARRAY(${rows},${columns},${min},${settled},${String(whole).toUpperCase()})`, min, max: settled, whole, rows, columns };
}

const refused = (min: number, max: number, whole: boolean): boolean => max < min || (whole && !(Number.isInteger(min) && Number.isInteger(max)));

const within = (value: CellValue, min: number, max: number): boolean => typeof value === "number" && value >= min && value <= max;

describe("generated RANDARRAY calls", () => {
  it(`refuse max below min and fill rows × columns from min to max otherwise, equal bounds included (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: CASES }).forEach(() => {
      const call = randomCall(random);
      const grid = calculatedAround({ cell: "A1", formula: call.formula, setup: {} }, call.rows, call.columns).calculated;
      const label = `${call.formula} gave ${JSON.stringify(grid)} (seed ${seed})`;
      if (refused(call.min, call.max, call.whole)) return assert.equal(grid[0]?.[0], "#VALUE!", label);
      const cells = grid.slice(0, call.rows).flatMap((row) => row.slice(0, call.columns));
      assert.equal(cells.length, call.rows * call.columns, label);
      assert.ok(
        cells.every((cell) => within(cell, call.min, call.max)),
        label,
      );
    });
  });
});
