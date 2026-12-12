/**
 * SPLINE's local cubic methods, as scipy's PchipInterpolator and Akima1DInterpolator choose the slope at
 * each known point; the curve between two points is then the cubic Hermite piece SPLINE's other methods use
 * (interpolation-math.ts). "pchip" keeps monotone data monotone (Fritsch-Carlson with Moler's ends),
 * "akima" weighs the neighbouring slopes by how much they change, and "makima" adds their size to the
 * weights, so flat runs stay flat. scipy extends PCHIP's end pieces past the known x and gives NaN there
 * for Akima, which is #N/A here. Pure.
 */

import { NA_ERROR, finiteOrNum, type SpreadsheetError } from "../spreadsheet-errors";
import { FEWEST_FOR_SPLINE, hermiteAt, knownPointsError, slopes, widths } from "./interpolation-math";
import { answeredShifted } from "./interpolationScale";
import type { KnownPoints } from "./knownPoints";

export const LOCAL_SPLINE_METHODS = ["pchip", "akima", "makima"] as const;
export type LocalSplineMethod = (typeof LOCAL_SPLINE_METHODS)[number];

// Moler's end rule caps an end slope at three times the end piece's slope.
const END_CAP = 3;
// scipy's Akima1DInterpolator takes a point's weights as undefined below this share of the largest.
const BREAK_SHARE = 1e-9;
const HALF = 0.5;

const at = (values: readonly number[], index: number): number => values[index] ?? 0;

/** Moler's one-sided three-point slope at an end, zeroed or capped so it keeps the end piece's shape. */
function pchipEnd(h0: number, h1: number, m0: number, m1: number): number {
  const d = ((2 * h0 + h1) * m0 - h0 * m1) / (h0 + h1);
  if (Math.sign(d) !== Math.sign(m0)) return 0;
  return Math.sign(m0) !== Math.sign(m1) && Math.abs(d) > END_CAP * Math.abs(m0) ? END_CAP * m0 : d;
}

/** The weighted harmonic mean of the slopes either side of an inside point, 0 where they differ in sign or one is 0. */
function pchipInside(h: readonly number[], m: readonly number[], k: number): number {
  const [before, after] = [at(m, k - 1), at(m, k)];
  if (Math.sign(before) !== Math.sign(after) || before === 0 || after === 0) return 0;
  const w1 = 2 * at(h, k) + at(h, k - 1);
  const w2 = at(h, k) + 2 * at(h, k - 1);
  return 1 / ((w1 / before + w2 / after) / (w1 + w2));
}

/** PchipInterpolator's slope at each known point; two points share the line's slope. */
function pchipSlopes(points: KnownPoints): number[] {
  const [h, m] = [widths(points.xs), slopes(points)];
  if (m.length === 1) return [at(m, 0), at(m, 0)];
  const last = m.length - 1;
  const inside = m.slice(1).map((_, offset) => pchipInside(h, m, offset + 1));
  return [pchipEnd(at(h, 0), at(h, 1), at(m, 0), at(m, 1)), ...inside, pchipEnd(at(h, last), at(h, last - 1), at(m, last), at(m, last - 1))];
}

/** The piece slopes with two more made up past each end, each continuing the trend of the two before it. */
function paddedSlopes(m: readonly number[]): number[] {
  const first = 2 * at(m, 0) - at(m, 1);
  const last = 2 * at(m, m.length - 1) - at(m, m.length - 2);
  return [2 * first - at(m, 0), first, ...m, last, 2 * last - at(m, m.length - 1)];
}

/** Each point's two Akima weights: the change of the padded slopes on either side, plus half their size for makima. */
function akimaWeights(padded: readonly number[], modified: boolean): [number, number][] {
  const change = padded.slice(1).map((value, j) => Math.abs(value - at(padded, j)));
  const size = padded.slice(1).map((value, j) => (modified ? HALF * Math.abs(value + at(padded, j)) : 0));
  const weight = (j: number): number => at(change, j) + at(size, j);
  return padded.slice(3).map((_, i) => [weight(i + 2), weight(i)]);
}

/** Akima1DInterpolator's slope at each known point; where both weights vanish, the mean of the outer slopes. */
function akimaSlopes(points: KnownPoints, modified: boolean): number[] {
  const m = slopes(points);
  if (m.length === 1) return [at(m, 0), at(m, 0)];
  const padded = paddedSlopes(m);
  const weights = akimaWeights(padded, modified);
  const largest = Math.max(...weights.map(([f1, f2]) => f1 + f2));
  return weights.map(([f1, f2], i) => {
    const total = f1 + f2;
    if (!(total > BREAK_SHARE * largest)) return HALF * (at(padded, i + 3) + at(padded, i));
    return at(padded, i + 1) + (f2 / total) * (at(padded, i + 2) - at(padded, i + 1));
  });
}

const slopesFor = (points: KnownPoints, method: LocalSplineMethod): number[] =>
  method === "pchip" ? pchipSlopes(points) : akimaSlopes(points, method === "makima");

/** SPLINE by a local method at x: worked on the points shifted near 1 (interpolationScale.ts); Akima's #N/A outside the known x. */
export function localSplineAt(points: KnownPoints, x: number, method: LocalSplineMethod): number | SpreadsheetError {
  const error = knownPointsError(points, FEWEST_FOR_SPLINE);
  if (error) return error;
  const outside = x < at(points.xs, 0) || x > at(points.xs, points.xs.length - 1);
  if (method !== "pchip" && outside) return NA_ERROR;
  return finiteOrNum(answeredShifted(points, x, (shifted) => hermiteAt(shifted.points, slopesFor(shifted.points, method), shifted.x)));
}
