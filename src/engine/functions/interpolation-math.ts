/**
 * The rules of INTERP and SPLINE, as numpy's `interp` and scipy's `CubicSpline` compute them. Known x
 * must rise strictly (scipy raises otherwise, and numpy's answer is undefined), so unsorted or repeated
 * x is #NUM!; known x and y of different lengths are #N/A, as Excel's paired functions answer.
 */

import { NA_ERROR, NUM_ERROR, finiteOrNum, type SpreadsheetError } from "../spreadsheet-errors";
import { shiftedBack, shiftedNearOne, shiftedUnit, type ShiftedPoints } from "./interpolationScale";
import { solveTridiagonal, type TridiagonalSystem } from "./tridiagonal";

export interface KnownPoints {
  xs: readonly number[];
  ys: readonly number[];
}

/** SPLINE's end conditions, as scipy's `bc_type`: the third derivative continuous across the second and
 *  second-to-last knots ("not-a-knot", scipy's default), or the second derivative 0 at both ends ("natural"). */
export type SplineBoundary = "not-a-knot" | "natural";

const FEWEST_FOR_LINE = 1;
const FEWEST_FOR_SPLINE = 2;
const PARABOLA_POINTS = 3;

const at = (values: readonly number[], index: number): number => values[index] ?? 0;

/** Why known points cannot be interpolated, or null: as many x as y, at least `fewest`, x rising strictly. */
function knownPointsError({ xs, ys }: KnownPoints, fewest: number): SpreadsheetError | null {
  if (xs.length !== ys.length) return NA_ERROR;
  if (xs.length < fewest) return NUM_ERROR;
  return xs.every((x, i) => i === 0 || x > at(xs, i - 1)) ? null : NUM_ERROR;
}

/** The last index in [low, high) whose x is at or before `x`, or `low` when none is. */
function lastAtOrBefore(xs: readonly number[], x: number, low: number, high: number): number {
  if (high - low <= 1) return low;
  const middle = Math.floor((low + high) / 2);
  return at(xs, middle) <= x ? lastAtOrBefore(xs, x, middle, high) : lastAtOrBefore(xs, x, low, middle);
}

/** The piece holding x: the first for x before the known points, the last for x at or after the last one. */
const pieceAt = (xs: readonly number[], x: number): number => lastAtOrBefore(xs, x, 0, xs.length - 1);

/** The end y for x at or outside the known points, as written; null for x inside them. */
function endValue({ xs, ys }: KnownPoints, x: number): number | null {
  if (x <= at(xs, 0)) return at(ys, 0);
  return x >= at(xs, xs.length - 1) ? at(ys, ys.length - 1) : null;
}

/** The known y as written where x is the known x a piece starts at, which the piece passes through
 *  exactly (a shift near 1 could round a y far below the largest away); null elsewhere, and for a y of 0,
 *  whose sign the piece's own terms decide. */
function knotValue({ xs, ys }: KnownPoints, x: number): number | null {
  const i = pieceAt(xs, x);
  return x === at(xs, i) && at(ys, i) !== 0 ? at(ys, i) : null;
}

/** numpy `interp` for x inside the known points: on the line between its neighbours. */
function linearAt({ xs, ys }: KnownPoints, x: number): number {
  const i = pieceAt(xs, x);
  const slope = (at(ys, i + 1) - at(ys, i)) / (at(xs, i + 1) - at(xs, i));
  return slope * (x - at(xs, i)) + at(ys, i);
}

/** INTERP: y at x on the line through the known points, clamped to the end values outside them; between
 *  knots worked on the points shifted near 1 (interpolationScale.ts). */
export function interpolatedAt(points: KnownPoints, x: number): number | SpreadsheetError {
  const error = knownPointsError(points, FEWEST_FOR_LINE);
  if (error) return error;
  const known = endValue(points, x) ?? knotValue(points, x);
  if (known !== null) return known;
  const shifted = shiftedNearOne(points, x);
  return finiteOrNum(shiftedBack(linearAt(shifted.points, shifted.x), shifted));
}

/** Each piece's width and slope. */
const widths = (xs: readonly number[]): number[] => xs.slice(1).map((x, i) => x - at(xs, i));
const slopes = ({ xs, ys }: KnownPoints): number[] => ys.slice(1).map((y, i) => (y - at(ys, i)) / (at(xs, i + 1) - at(xs, i)));

/** Row i of scipy's system for a knot inside: continuity of the second derivative there. */
function insideRow(dx: readonly number[], slope: readonly number[], i: number): [number, number, number, number] {
  const [left, right] = [at(dx, i - 1), at(dx, i)];
  return [right, 2 * (left + right), left, 3 * (right * at(slope, i - 1) + left * at(slope, i))];
}

/** scipy's first row: [diagonal, upper, rhs]. */
function startRow(points: KnownPoints, dx: readonly number[], slope: readonly number[], boundary: SplineBoundary): [number, number, number] {
  if (boundary === "natural") return [2 * at(dx, 0), at(dx, 0), 3 * (at(points.ys, 1) - at(points.ys, 0))];
  const span = at(points.xs, 2) - at(points.xs, 0);
  return [at(dx, 1), span, ((at(dx, 0) + 2 * span) * at(dx, 1) * at(slope, 0) + at(dx, 0) ** 2 * at(slope, 1)) / span];
}

/** scipy's last row: [lower, diagonal, rhs]. */
function endRow(points: KnownPoints, dx: readonly number[], slope: readonly number[], boundary: SplineBoundary): [number, number, number] {
  const [last, beforeLast] = [at(dx, dx.length - 1), at(dx, dx.length - 2)];
  const n = points.ys.length;
  if (boundary === "natural") return [last, 2 * last, 3 * (at(points.ys, n - 1) - at(points.ys, n - 2))];
  const span = at(points.xs, n - 1) - at(points.xs, n - 3);
  return [span, beforeLast, (last ** 2 * at(slope, slope.length - 2) + (2 * span + last) * beforeLast * at(slope, slope.length - 1)) / span];
}

/** scipy's system for three points under not-a-knot at both ends: the parabola through them. Its end rows
 *  are scipy's times `unit`, the size of 1 in the data's x, so on shifted points pivoting picks the rows
 *  it picks on the points as written. */
function parabolaSystem(dx: readonly number[], slope: readonly number[], unit: number): TridiagonalSystem {
  const [, diagonal, upper, rhs] = insideRow(dx, slope, 1);
  return {
    lower: [0, at(dx, 1), unit],
    diagonal: [unit, diagonal, unit],
    upper: [unit, upper, 0],
    rhs: [2 * at(slope, 0) * unit, rhs, 2 * at(slope, 1) * unit],
  };
}

/** scipy's tridiagonal system for the slopes at the knots, its first and last rows the boundary's. */
function slopeSystem(points: KnownPoints, boundary: SplineBoundary, unit: number): TridiagonalSystem {
  const [dx, slope] = [widths(points.xs), slopes(points)];
  if (points.xs.length === PARABOLA_POINTS && boundary === "not-a-knot") return parabolaSystem(dx, slope, unit);
  const inside = points.xs.slice(1, -1).map((_, offset) => insideRow(dx, slope, offset + 1));
  const [startDiagonal, startUpper, startRhs] = startRow(points, dx, slope, boundary);
  const [endLower, endDiagonal, endRhs] = endRow(points, dx, slope, boundary);
  return {
    lower: [0, ...inside.map((row) => row[0]), endLower],
    diagonal: [startDiagonal, ...inside.map((row) => row[1]), endDiagonal],
    upper: [startUpper, ...inside.map((row) => row[2]), 0],
    rhs: [startRhs, ...inside.map((row) => row[3]), endRhs],
  };
}

/** The slope at each knot; two points share the line's slope, as scipy makes not-a-knot there. */
function knotSlopes({ points }: ShiftedPoints, boundary: SplineBoundary, unit: number): number[] {
  if (points.xs.length === FEWEST_FOR_SPLINE) return [...slopes(points), ...slopes(points)];
  return solveTridiagonal(slopeSystem(points, boundary, unit));
}

/** The cubic Hermite piece through the knots on either side of x, with their slopes, at x (scipy's `CubicHermiteSpline`). */
function hermiteAt({ xs, ys }: KnownPoints, knot: readonly number[], x: number): number {
  const i = pieceAt(xs, x);
  const width = at(xs, i + 1) - at(xs, i);
  const slope = (at(ys, i + 1) - at(ys, i)) / width;
  const bend = (at(knot, i) + at(knot, i + 1) - 2 * slope) / width;
  const [cubic, square] = [bend / width, (slope - at(knot, i)) / width - bend];
  const offset = x - at(xs, i);
  return at(ys, i) + offset * (at(knot, i) + offset * (square + offset * cubic));
}

/** SPLINE: the cubic spline through the known points at x, its end pieces extended outside them (scipy's
 *  extrapolate=True); worked on the points shifted near 1 (interpolationScale.ts) but at a knot a piece starts at. */
export function splineAt(points: KnownPoints, x: number, boundary: SplineBoundary): number | SpreadsheetError {
  const error = knownPointsError(points, FEWEST_FOR_SPLINE);
  if (error) return error;
  const known = knotValue(points, x);
  if (known !== null) return known;
  const shifted = shiftedNearOne(points, x);
  const knots = knotSlopes(shifted, boundary, shiftedUnit(shifted));
  return finiteOrNum(shiftedBack(hermiteAt(shifted.points, knots, shifted.x), shifted));
}
