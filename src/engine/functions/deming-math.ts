/**
 * Deming regression in closed form for errors in y with `ratio` times the variance of those in x, the line scipy's
 * `odr` fits, with jackknife standard errors over the fits leaving one pair out. The sums behind the co-moments are
 * exact BigInts in units of 2^−1074 (exactRational.ts), so a deleted fit subtracts its pair's terms exactly and no
 * moment overflows, cancels or squares away. Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { unitsValue } from "./exactMoments";
import { nearestOf, nearestRootOf, over, ratio as rational, UNIT_EXPONENT, unitsOf } from "./exactRational";

// The exact sums cost a few BigInt products per pair; past this many pairs the call is #NUM!, so a sheet cannot stall.
export const DEMING_MAX_PAIRS = 20_000;

interface UnitSums {
  count: bigint;
  x: bigint;
  y: bigint;
  xx: bigint;
  yy: bigint;
  xy: bigint;
}

const ZERO_SUMS: UnitSums = { count: 0n, x: 0n, y: 0n, xx: 0n, yy: 0n, xy: 0n };

const withPair = (sums: UnitSums, ux: bigint, uy: bigint, sign: bigint): UnitSums => ({
  count: sums.count + sign,
  x: sums.x + sign * ux,
  y: sums.y + sign * uy,
  xx: sums.xx + sign * ux * ux,
  yy: sums.yy + sign * uy * uy,
  xy: sums.xy + sign * ux * uy,
});

/** n² times each co-moment (n·Σuv − Σu·Σv), exact. */
const coMoments = (sums: UnitSums): [bigint, bigint, bigint] => [
  sums.count * sums.xx - sums.x * sums.x,
  sums.count * sums.yy - sums.y * sums.y,
  sums.count * sums.xy - sums.x * sums.y,
];

const UNIT_SCALE = 1n << BigInt(UNIT_EXPONENT);

/** The root of Sxy·b² − (Syy − λSxx)·b − λSxy = 0 with the sign of Sxy, from the exact co-moments and λ in units:
 *  q = (Syy − λSxx)/(2Sxy) and b = q ± √(q² + λ), taken as λ over the other root where adding would cancel. */
function slopeOf([sxx, syy, sxy]: readonly bigint[], ratioUnits: bigint): number {
  const [xx, yy, xy] = [sxx ?? 0n, syy ?? 0n, sxy ?? 1n];
  const spread = yy * UNIT_SCALE - ratioUnits * xx;
  if (xy === 0n) return spread < 0n ? 0 : Number.NaN;
  if (xx * yy === xy * xy) return nearestOf(over(rational(xy, 1n), rational(xx, 1n)), 0);
  const sign = xy > 0n ? 1 : -1;
  if (spread >= 0n) {
    const q = over(rational(spread, 1n), rational(2n * UNIT_SCALE * xy, 1n));
    return (
      nearestOf(q, 0) + sign * nearestRootOf(rational(q.numerator ** 2n * UNIT_SCALE + ratioUnits * q.denominator ** 2n, q.denominator ** 2n * UNIT_SCALE), 0)
    );
  }
  const scaled = over(rational(spread, 1n), rational(2n * ratioUnits * xy, 1n));
  const root = nearestRootOf(rational(scaled.numerator ** 2n * ratioUnits + UNIT_SCALE * scaled.denominator ** 2n, scaled.denominator ** 2n * ratioUnits), 0);
  return 1 / (sign * root - nearestOf(scaled, 0));
}

/** An intercept and slope from exact sums, the intercept ȳ − b·x̄ exact for the rounded slope b and rounded once. */
function fitOf(sums: UnitSums, ratioUnits: bigint): [number, number] {
  const slope = slopeOf(coMoments(sums), ratioUnits);
  if (!Number.isFinite(slope)) return [Number.NaN, slope];
  return [unitsValue(rational(sums.y * UNIT_SCALE - unitsOf(slope) * sums.x, sums.count * UNIT_SCALE)), slope];
}

/** √((n − 1)/n · Σ(v − v̄)²) for each coefficient, the values divided by their largest size first so no square
 *  overflows or underflows. */
function jackknifeSe(fits: readonly (readonly [number, number])[]): number[] {
  const n = fits.length;
  return [0, 1].map((at) => {
    const values = fits.map((fit) => fit[at] ?? 0);
    const size = values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);
    if (size === 0 || !Number.isFinite(size)) return size === 0 ? 0 : Number.NaN;
    const units = values.map((value) => value / size);
    const centre = units.reduce((sum, value) => sum + value, 0) / n;
    return size * Math.sqrt(((n - 1) / n) * units.reduce((sum, value) => sum + (value - centre) ** 2, 0));
  });
}

/** Deming regression's intercept and slope, each with its jackknife standard error; #DIV/0! for fewer than three
 *  pairs or x and y whose co-moment is exactly 0, #NUM! past DEMING_MAX_PAIRS. A deleted fit with no co-moment is horizontal when x spreads more
 *  than y (in ratio's units) and not finite otherwise. */
export function deming(x: readonly number[], y: readonly number[], ratio: number): [number, number][] | SpreadsheetError {
  if (x.length < 3) return DIV_ZERO_ERROR;
  if (x.length > DEMING_MAX_PAIRS) return NUM_ERROR;
  const units = x.map((value, at): [bigint, bigint] => [unitsOf(value), unitsOf(y[at] ?? 0)]);
  const sums = units.reduce((total, [ux, uy]) => withPair(total, ux, uy, 1n), ZERO_SUMS);
  if (coMoments(sums)[2] === 0n) return DIV_ZERO_ERROR;
  const ratioUnits = unitsOf(ratio);
  const [intercept, slope] = fitOf(sums, ratioUnits);
  const [interceptSe = 0, slopeSe = 0] = jackknifeSe(units.map(([ux, uy]) => fitOf(withPair(sums, ux, uy, -1n), ratioUnits)));
  return [
    [intercept, interceptSe],
    [slope, slopeSe],
  ];
}
