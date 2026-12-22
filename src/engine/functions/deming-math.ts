/**
 * Deming regression in closed form for errors in y with `ratio` times the variance of those in x, the line scipy's
 * `odr` fits, with jackknife standard errors over the fits leaving one pair out. The sums behind the co-moments are
 * exact BigInts in units of 2^−1074 (exactRational.ts), so a deleted fit subtracts its pair's terms exactly and no
 * moment overflows, cancels or squares away. Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { unitsValue } from "./exactMoments";
import { nearestOf, ratio as rational, unitsOf } from "./exactRational";

// The exact sums cost a few BigInt products per pair; past this many pairs the call is #NUM!, so a sheet cannot stall.
export const DEMING_MAX_PAIRS = 100_000;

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

/** The orthogonal (ratio 1) slope for co-moments a, b, c, by the root that does not cancel. */
function orthogonalSlope(a: number, b: number, c: number): number {
  const spread = a - b;
  const radius = Math.hypot(2 * c, spread);
  return spread > 0 ? (2 * c) / (radius + spread) : (radius - spread) / (2 * c);
}

/** The slope for co-moments (as doubles of one scale), scaled to ratio 1 by shrinking x's or y's side. */
function slopeOf([sxx, syy, sxy]: readonly number[], ratio: number): number {
  const [xScale, yScale] = ratio >= 1 ? [1, 1 / ratio] : [ratio, 1];
  return orthogonalSlope(xScale * (sxx ?? 0), yScale * (syy ?? 0), Math.sqrt(xScale * yScale) * (sxy ?? 0)) * Math.sqrt(ratio);
}

/** An intercept and slope from exact sums; the co-moments become doubles at a common scale 2^−scale. */
function fitOf(sums: UnitSums, ratio: number, scale: number): [number, number] {
  const slope = slopeOf(
    coMoments(sums).map((moment) => nearestOf(rational(moment, 1n), scale)),
    ratio,
  );
  const mean = (total: bigint): number => unitsValue(rational(total, sums.count));
  return [mean(sums.y) - slope * mean(sums.x), slope];
}

const bitLength = (value: bigint): number => (value < 0n ? -value : value).toString(2).length;

function jackknifeSe(fits: readonly (readonly [number, number])[]): number[] {
  const n = fits.length;
  return [0, 1].map((at) => {
    const values = fits.map((fit) => fit[at] ?? 0);
    const centre = values.reduce((sum, value) => sum + value, 0) / n;
    return Math.sqrt(((n - 1) / n) * values.reduce((sum, value) => sum + (value - centre) ** 2, 0));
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
  const [sxx, syy, sxy] = coMoments(sums);
  if (sxy === 0n) return DIV_ZERO_ERROR;
  const scale = Math.max(bitLength(sxx), bitLength(syy));
  const [intercept, slope] = fitOf(sums, ratio, scale);
  const [interceptSe = 0, slopeSe = 0] = jackknifeSe(units.map(([ux, uy]) => fitOf(withPair(sums, ux, uy, -1n), ratio, scale)));
  return [
    [intercept, interceptSe],
    [slope, slopeSe],
  ];
}
