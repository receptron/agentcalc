/**
 * Deming regression in closed form for errors in y with `ratio` times the variance of those in x, the line scipy's
 * `odr` fits, with jackknife standard errors over the fits leaving one pair out. The sums behind the co-moments are
 * exact BigInts in units of 2^−1074 (exactRational.ts), so a deleted fit subtracts its pair's terms exactly and no
 * moment overflows, cancels or squares away. Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { unitsValue } from "./exactMoments";
import { nearestOf, nearestRootOf, over, type Rational, ratio as rational, UNIT_EXPONENT, unitsOf } from "./exactRational";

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
// Enough to bring any denominator of a representable slope, down to 2^−1074, back inside the doubles.
const SHRINK = 64;

/** q + sign·√(q² + λ) for q = (Syy − λSxx)/(2Sxy) with Syy − λSxx ≥ 0, so q has Sxy's sign and the parts add. */
function addedRoot(spread: bigint, xy: bigint, ratioUnits: bigint): number {
  const q = over(rational(spread, 1n), rational(2n * UNIT_SCALE * xy, 1n));
  const squared = rational(q.numerator ** 2n * UNIT_SCALE + ratioUnits * q.denominator ** 2n, q.denominator ** 2n * UNIT_SCALE);
  return nearestOf(q, 0) + (xy > 0n ? 1 : -1) * nearestRootOf(squared, 0);
}

/** λ over the other root, 1/(sign·√(q′² + 1/λ) − q′) with q′ = q/λ, the denominator shrunk by 2^SHRINK where it
 *  overflows. */
function conjugateRoot(spread: bigint, xy: bigint, ratioUnits: bigint): number {
  const scaled = over(rational(spread, 1n), rational(2n * ratioUnits * xy, 1n));
  const squared = rational(scaled.numerator ** 2n * ratioUnits + UNIT_SCALE * scaled.denominator ** 2n, scaled.denominator ** 2n * ratioUnits);
  const sign = xy > 0n ? 1 : -1;
  const whole = sign * nearestRootOf(squared, 0) - nearestOf(scaled, 0);
  return Number.isFinite(whole) ? 1 / whole : 2 ** -SHRINK / (sign * nearestRootOf(squared, SHRINK) - nearestOf(scaled, SHRINK));
}

/** The root of Sxy·b² − (Syy − λSxx)·b − λSxy = 0 with the sign of Sxy, from the exact co-moments and λ in units. A
 *  fit with no co-moment is horizontal when x spreads more than y in λ's units, else NaN. */
function slopeOf([xx = 0n, yy = 0n, xy = 0n]: readonly bigint[], ratioUnits: bigint): number {
  const spread = yy * UNIT_SCALE - ratioUnits * xx;
  if (xy === 0n) return spread < 0n ? 0 : Number.NaN;
  return spread >= 0n ? addedRoot(spread, xy, ratioUnits) : conjugateRoot(spread, xy, ratioUnits);
}

type ExactFit = readonly [Rational, Rational];
const ZERO_FIT: ExactFit = [rational(0n, 1n), rational(0n, 1n)];
const minus = (a: Rational, b: Rational): Rational => rational(a.numerator * b.denominator - b.numerator * a.denominator, a.denominator * b.denominator);

/** A fit's intercept (in units) and slope as exact rationals, or its slope where that is not finite. Points on one line
 *  give Sxy/Sxx and their intercept exactly; otherwise the slope is the rounded root and ȳ − b·x̄ is exact for it. */
function exactFitOf(sums: UnitSums, ratioUnits: bigint): ExactFit | number {
  const moments = coMoments(sums);
  const [xx = 0n, yy = 0n, xy = 0n] = moments;
  if (xy !== 0n && xx * yy === xy * xy) return [rational(sums.y * xx - xy * sums.x, sums.count * xx), rational(xy, xx)];
  const slope = slopeOf(moments, ratioUnits);
  if (!Number.isFinite(slope)) return slope;
  const slopeUnits = unitsOf(slope);
  return [rational(sums.y * UNIT_SCALE - slopeUnits * sums.x, sums.count * UNIT_SCALE), rational(slopeUnits, UNIT_SCALE)];
}

/** A fit's intercept and slope, each less its exact `origin` before it is rounded, so left-out fits sharing a large
 *  offset keep their differences. */
function fitOf(sums: UnitSums, ratioUnits: bigint, [interceptOrigin, slopeOrigin]: ExactFit = ZERO_FIT): [number, number] {
  const fit = exactFitOf(sums, ratioUnits);
  if (typeof fit === "number") return [Number.NaN, fit];
  return [unitsValue(minus(fit[0], interceptOrigin)), nearestOf(minus(fit[1], slopeOrigin), 0)];
}

/** Each value less the first, from halves where a difference overflows, with the factor that undoes the halving. */
function offsets(values: readonly number[]): [number[], number] {
  const reference = values[0] ?? 0;
  const whole = values.map((value) => value - reference);
  return whole.every(Number.isFinite) ? [whole, 1] : [values.map((value) => value / 2 - reference / 2), 2];
}

/** √((n − 1)/n · Σ(v − v̄)²) for each coefficient: taken about the first value so a shared offset cancels exactly,
 *  then divided by the largest size so no square overflows or underflows. */
function jackknifeSe(columns: readonly (readonly number[])[]): number[] {
  return columns.map((values) => {
    const n = values.length;
    const [shifted, factor] = offsets(values);
    const size = shifted.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);
    if (size === 0 || !Number.isFinite(size)) return size === 0 ? 0 : Number.NaN;
    const units = shifted.map((value) => value / size);
    const centre = units.reduce((sum, value) => sum + value, 0) / n;
    const normalised = Math.sqrt(((n - 1) / n) * units.reduce((sum, value) => sum + (value - centre) ** 2, 0));
    return factor * (size * normalised);
  });
}

/** The intercepts and the slopes of the fits leaving out each pair, each coefficient less the first fit's exact one;
 *  a coefficient whose differences overflow keeps its own values. */
function leftOutFits(units: readonly (readonly [bigint, bigint])[], sums: UnitSums, ratioUnits: bigint): number[][] {
  const fitsFrom = (origin?: ExactFit): [number, number][] => units.map(([ux, uy]) => fitOf(withPair(sums, ux, uy, -1n), ratioUnits, origin));
  const [ux = 0n, uy = 0n] = units[0] ?? [];
  const first = exactFitOf(withPair(sums, ux, uy, -1n), ratioUnits);
  const shifted = fitsFrom(typeof first === "number" ? ZERO_FIT : first);
  const column = (fits: readonly (readonly number[])[], at: number): number[] => fits.map((fit) => fit[at] ?? Number.NaN);
  const finite = [0, 1].map((at) => column(shifted, at).every(Number.isFinite));
  const plain = finite.every(Boolean) ? shifted : fitsFrom();
  return [0, 1].map((at) => column(finite[at] ? shifted : plain, at));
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
  const [interceptSe = 0, slopeSe = 0] = jackknifeSe(leftOutFits(units, sums, ratioUnits));
  return [
    [intercept, interceptSe],
    [slope, slopeSe],
  ];
}
