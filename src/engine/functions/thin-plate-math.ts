/**
 * RBF, as scipy's RBFInterpolator(points, values, kernel="thin_plate_spline", smoothing=…) answers it: the
 * sum of r² log r over the distances to the points plus a plane, its weights solving
 * [K + smoothing·I, P; Pᵀ, 0] [w; c] = [values; 0]. The plane is written in the points' coordinates
 * shifted to the middle of their range and scaled by half its width, as scipy writes it, which keeps the
 * system well scaled and changes no answer. Points all on one line cannot fix the plane (#NUM!, where scipy
 * raises), and neither can a system that is singular. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { orientation, type Point } from "./delaunay-math";
import { decompose, solve, type Matrix } from "./matrix-math";

export interface ThinPlate {
  points: readonly Point[];
  weights: number[];
  /** The plane's constant, x and y coefficients, in the shifted and scaled coordinates. */
  plane: number[];
  shift: Point;
  scale: Point;
}

const HALF = 0.5;

/** r² log r, 0 at r = 0. */
const kernel = (r: number): number => (r === 0 ? 0 : r * r * Math.log(r));

const distance = (a: Point | undefined, b: Point | undefined): number => Math.hypot((a?.[0] ?? 0) - (b?.[0] ?? 0), (a?.[1] ?? 0) - (b?.[1] ?? 0));

/** The middle of each axis's range, and half its width (1 where it has none). */
function shiftAndScale(points: readonly Point[]): { shift: Point; scale: Point } {
  const axis = (k: 0 | 1): [number, number] => {
    const values = points.map((point) => point[k]);
    const [low, high] = [Math.min(...values), Math.max(...values)];
    return [(high + low) * HALF, (high - low) * HALF || 1];
  };
  const [[sx, wx], [sy, wy]] = [axis(0), axis(1)];
  return { shift: [sx, sy], scale: [wx, wy] };
}

const planeRow = (point: Point, shift: Point, scale: Point): number[] => [1, (point[0] - shift[0]) / scale[0], (point[1] - shift[1]) / scale[1]];

/** The system's matrix: the kernel between points with smoothing on its diagonal, bordered by the plane's rows. */
function systemMatrix(points: readonly Point[], smoothing: number, shift: Point, scale: Point): Matrix {
  const planes = points.map((point) => planeRow(point, shift, scale));
  const kernelRows = points.map((p, i) => points.map((q, j) => kernel(distance(p, q)) + (i === j ? smoothing : 0)).concat(planes[i] ?? []));
  const planeColumns = [0, 1, 2].map((k) => planes.map((row) => row[k] ?? 0).concat([0, 0, 0]));
  return [...kernelRows, ...planeColumns];
}

/** Whether every point lies on one line through the first and the first point apart from it. */
function collinear(points: readonly Point[]): boolean {
  const [first] = points;
  const other = points.find((point) => point[0] !== first?.[0] || point[1] !== first[1]);
  return points.every((point) => orientation(first, other, point) === 0);
}

/** The thin-plate spline through (or, with smoothing, near) the values at the points, or #NUM! when there is none. */
export function thinPlate(points: readonly Point[], values: readonly number[], smoothing: number): ThinPlate | SpreadsheetError {
  if (points.length < 3 || collinear(points) || !(smoothing >= 0)) return NUM_ERROR;
  const { shift, scale } = shiftAndScale(points);
  const decomposition = decompose(systemMatrix(points, smoothing, shift, scale));
  if (decomposition === null) return NUM_ERROR;
  const solution = solve(decomposition, [...values, 0, 0, 0]);
  if (!solution.every(Number.isFinite)) return NUM_ERROR;
  return { points, weights: solution.slice(0, points.length), plane: solution.slice(points.length), shift, scale };
}

/** The spline at p. */
export function thinPlateAt(spline: ThinPlate, p: Point): number {
  const radial = spline.points.reduce((sum, q, i) => sum + kernel(distance(p, q)) * (spline.weights[i] ?? 0), 0);
  return radial + planeRow(p, spline.shift, spline.scale).reduce((sum, value, k) => sum + value * (spline.plane[k] ?? 0), 0);
}
