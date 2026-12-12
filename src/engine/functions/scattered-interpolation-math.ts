/**
 * GRIDDATA's methods, as scipy's griddata(points, values, xi, method=…) answers them in two dimensions:
 * "linear" weighs the values at the corners of the Delaunay triangle holding the point by its barycentric
 * coordinates (LinearNDInterpolator), "cubic" is the Clough-Tocher interpolant on that triangle
 * (clough-tocher-math.ts), and "nearest" is the value at the nearest point (NearestNDInterpolator; of points
 * at one distance, the first). Outside the points' convex hull linear and cubic are #N/A, where scipy
 * fills NaN; nearest answers everywhere. Pure.
 */

import { NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { estimatedGradients, cloughTocherAt } from "./clough-tocher-math";
import { delaunay, locate, type Point, type Triangulation } from "./delaunay-math";

export const SCATTERED_METHODS = ["linear", "nearest", "cubic"] as const;
export type ScatteredMethod = (typeof SCATTERED_METHODS)[number];

export type Interpolant = (p: Point) => number | SpreadsheetError;

const squaredDistance = (a: Point, b: Point): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

/** The value at the nearest point, the first of several at one distance. */
function nearest(points: readonly Point[], values: readonly number[]): Interpolant {
  return (p) => {
    const best = points.reduce((closest, point, i) => (squaredDistance(point, p) < squaredDistance(points[closest] ?? point, p) ? i : closest), 0);
    return values[best] ?? NA_ERROR;
  };
}

/** The barycentric blend of the triangle's corner values. */
const linear =
  (t: Triangulation, values: readonly number[]): Interpolant =>
  (p) => {
    const found = locate(t, p);
    if (found === null) return NA_ERROR;
    const corners = t.triangles[found.triangle] ?? [0, 0, 0];
    return found.weights.reduce((sum, weight, k) => sum + weight * (values[corners[k] ?? 0] ?? 0), 0);
  };

/** The Clough-Tocher patch of the triangle holding the point. */
function cubic(t: Triangulation, values: readonly number[]): Interpolant {
  const gradients = estimatedGradients(t, values);
  return (p) => {
    const found = locate(t, p);
    return found === null ? NA_ERROR : cloughTocherAt(t, found.triangle, found.weights, values, gradients);
  };
}

/** The interpolant through the values at the points by `method`; #N/A for points and values of different counts,
 *  #NUM! for linear or cubic when the points have no triangulation (fewer than three, all on a line, or repeated). */
export function scatteredInterpolant(points: readonly Point[], values: readonly number[], method: ScatteredMethod): Interpolant | SpreadsheetError {
  if (points.length !== values.length) return NA_ERROR;
  if (points.length === 0) return NUM_ERROR;
  if (method === "nearest") return nearest(points, values);
  const triangulation = delaunay(points);
  if (triangulation === null) return NUM_ERROR;
  return method === "linear" ? linear(triangulation, values) : cubic(triangulation, values);
}
