// GLM's Gaussian identity fit over columns spanning past the doubles' precision: each column is divided only as far as
// keeps every entry exact, where the products allow it, so the slope is the exact least-squares one rounded once.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { nearestOf, ratio, unitsOf } from "../../src/engine/functions/exactRational.ts";
import type { CellValue } from "../../src/engine/types.ts";

// #637's rows (x, y): a column spanning far past the doubles' precision, whose least-squares slope Σxy/Σx² is tiny.
const spanningRows = (first: number): number[][] => [
  [first, 0],
  [1e-280, 1e150],
  [0, -1e150],
];

// Codex's rows (x, y) at scale s: an entry whose exact shift would overflow the products with the outcomes, and an
// entry only an unfloored exact shift keeps.
const OVERFLOWING_SCALES = [1, 2, 1e12, 0.5];
const overflowingRows = (scale: number): number[][] => [
  [scale * 3 * 2 ** 224, 7 * 2 ** 900],
  [scale * 2 ** -1022, 1],
  [0, 0],
];
const FLOORED_SCALES = [1, 2];
const flooredRows = (scale: number): number[][] => [
  [scale * 2 ** 242, 0],
  [scale * 2 ** -1073, 2 ** 510],
  [0, 0],
];

/** Σxy/Σx² over the rows, exactly, rounded once. */
function leastSquaresSlope(rows: readonly number[][]): number {
  const units = rows.map(([x = 0, y = 0]) => [unitsOf(x), unitsOf(y)]);
  const crossed = units.reduce((total, [x = 0n, y = 0n]) => total + x * y, 0n);
  const squared = units.reduce((total, [x = 0n]) => total + x * x, 0n);
  return nearestOf(ratio(crossed, squared), 0);
}

describe("GLM's Gaussian identity fit over a column spanning past the doubles' precision", () => {
  const fitOf = (rows: readonly number[][]): CellValue[][] =>
    spilledBeside(
      '=GLM(A1:A3,B1:B3,"gaussian","identity",FALSE)',
      rows.map(([x, y]) => [y ?? 0, x ?? 0]),
    );

  it("keeps the column's smallest entry, so the slope is the least-squares one", () => {
    [...[1e60, 1e40].map(spanningRows), ...FLOORED_SCALES.map(flooredRows)].forEach((rows) =>
      assert.equal(fitOf(rows)[1]?.[1], leastSquaresSlope(rows), JSON.stringify(rows)),
    );
  });

  it("divides near 1 where an exact shift would overflow the products with the outcomes, in every unit", () => {
    const unitError = fitOf(overflowingRows(1))[1]?.[2];
    OVERFLOWING_SCALES.forEach((scale) => {
      const row = fitOf(overflowingRows(scale))[1];
      assert.equal(row?.[1], leastSquaresSlope(overflowingRows(scale)), `scale ${scale}`);
      assert.equal(Number(row?.[2]) * scale, unitError, `scale ${scale}`);
    });
  });
});
