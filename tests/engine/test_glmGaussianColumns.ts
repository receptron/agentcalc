// GLM's Gaussian identity fit over columns spanning past the doubles' precision: each column is divided only as far as
// keeps every entry exact, where the products allow it, so the slope is the exact least-squares one rounded once.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { nearestOf, ratio, UNIT_EXPONENT, unitsOf } from "../../src/engine/functions/exactRational.ts";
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

// Codex's rows (x, y) whose largest square and largest product with the outcomes sit on different rows.
const PAIRED_SCALES = [1, 2, 10];
const pairedRows = (scale: number): number[][] => [
  [scale * 2 ** 271, 0],
  [scale * (2 ** 48 + 1) * 2 ** -1074, 2 ** 510],
  [0, 0],
];
// Codex's rows (x, y) with a constant, whose tiny outcomes underflow the solve through an exactly shifted column.
const TINY_OUTCOME = 2 ** -774;
const TINY_SCALES = [1, 2, 4, 10];
const tinyOutcomeRows = (scale: number): number[][] => [
  [scale * 2 ** 300, 2 * TINY_OUTCOME],
  [scale * 2 ** 301, TINY_OUTCOME],
  [scale * 3 * 2 ** 300, TINY_OUTCOME],
  [scale * 2 ** -1074, 0],
];
// Codex's rows (y, x) where the exactly shifted fit's means round to the outcomes: its RSS is smaller, but its
// deviance, and with it every statistic, would be 0 or #NUM!.
const ROUNDED_ONTO_OUTCOMES = [
  [0.3333333333333333, 0],
  [0.3333333333333333, 0],
  [0.3333333333333333, 5e-324],
  [0.9047619047619047, 4],
  [1.0476190476190474, 5],
];
// Exact least squares puts the intercept at (Σy − b·Σx)/n with b far below the smallest double; as doubles the
// intercept may be one rounding either side of it.
const INTERCEPT_ULPS = 1;

/** Σxy/Σx² over the rows, exactly, rounded once. */
function leastSquaresSlope(rows: readonly number[][]): number {
  const units = rows.map(([x = 0, y = 0]) => [unitsOf(x), unitsOf(y)]);
  const crossed = units.reduce((total, [x = 0n, y = 0n]) => total + x * y, 0n);
  const squared = units.reduce((total, [x = 0n]) => total + x * x, 0n);
  return nearestOf(ratio(crossed, squared), 0);
}

/** The intercept (Σy·Σx² − Σx·Σxy)/(n·Σx² − (Σx)²) over the rows, exactly, rounded once. */
function leastSquaresIntercept(rows: readonly number[][]): number {
  const units = rows.map(([x = 0, y = 0]) => [unitsOf(x), unitsOf(y)]);
  const total = (term: (x: bigint, y: bigint) => bigint): bigint => units.reduce((sum, [x = 0n, y = 0n]) => sum + term(x, y), 0n);
  const [sx, sy, sxx, sxy] = [total((x) => x), total((_, y) => y), total((x) => x * x), total((x, y) => x * y)];
  const count = BigInt(rows.length);
  return nearestOf(ratio(sy * sxx - sx * sxy, (count * sxx - sx * sx) << BigInt(UNIT_EXPONENT)), 0);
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

  it("keeps a column's small entry where its largest square and largest product are on different rows", () => {
    PAIRED_SCALES.map(pairedRows).forEach((rows) => assert.equal(fitOf(rows)[1]?.[1], leastSquaresSlope(rows), JSON.stringify(rows)));
  });

  it("fits tiny outcomes beside a constant in every unit, the intercept within a rounding of the exact one", () => {
    TINY_SCALES.forEach((scale) => {
      const exactIntercept = leastSquaresIntercept(tinyOutcomeRows(scale));
      const table = spilledBeside(
        '=GLM(A1:A4,B1:B4,"gaussian","identity")',
        tinyOutcomeRows(scale).map(([x, y]) => [y ?? 0, x ?? 0]),
      );
      const intercept = Number(table[1]?.[1]);
      assert.ok(Math.abs(intercept - exactIntercept) <= INTERCEPT_ULPS * Number.EPSILON * exactIntercept, `scale ${scale}: ${intercept}`);
    });
  });

  it("keeps the near-1 fit where the exact one would lose a statistic it answers", () => {
    const table = spilledBeside('=GLM(A1:A5,B1:B5,"gaussian","identity",TRUE,FALSE,TRUE)', ROUNDED_ONTO_OUTCOMES);
    const numbers = table
      .slice(1)
      .flatMap((row) => row.slice(1))
      .filter((cell) => cell !== "");
    assert.ok(
      numbers.every((cell) => typeof cell === "number" && Number.isFinite(cell)),
      JSON.stringify(table),
    );
  });
});
