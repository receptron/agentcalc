/**
 * GRIDDATA and RBF: not Excel functions; values at new points from values at scattered points in the
 * plane, as scipy's griddata and RBFInterpolator(kernel="thin_plate_spline") answer them. Points are two
 * columns, a row per point, read as MINVERSE reads a matrix; values a series as INTERP reads one; the
 * answer is a column, a value per row of xi. The rules live in scattered-interpolation-math.ts,
 * delaunay-math.ts, clough-tocher-math.ts and thin-plate-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, finiteOrNum, type SpreadsheetError } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import type { Point } from "./delaunay-math";
import { matrixArg } from "./matrix";
import { SCATTERED_METHODS, scatteredInterpolant, type Interpolant } from "./scattered-interpolation-math";
import { optionalNumberArg, type Read } from "./table-args";
import { thinPlate, thinPlateAt } from "./thin-plate-math";
import { seriesArg } from "./time-series";
import { wordArg } from "./wordArg";

const SETTING_PLACE = 3;
const PLANE = 2;

/** A table of two columns, a row per point; another width is #VALUE!. */
function pointsArg(args: string[], context: FunctionContext, at: number): Read<Point[]> {
  const rows = matrixArg(args, context, at);
  if (isSpreadsheetErrorValue(rows)) return rows;
  if (rows.some((row) => row.length !== PLANE)) return VALUE_ERROR;
  return rows.map((row): Point => [row[0] ?? 0, row[1] ?? 0]);
}

interface Scattered {
  points: Point[];
  values: number[];
  asked: Point[];
}

/** points, values and xi, the first three arguments; points and values of different counts #N/A. */
function scatteredArgs(args: string[], context: FunctionContext): Read<Scattered> {
  const points = pointsArg(args, context, 0);
  if (isSpreadsheetErrorValue(points)) return points;
  const values = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(values)) return values;
  if (values.values.length !== points.length) return NA_ERROR;
  const asked = pointsArg(args, context, 2);
  return isSpreadsheetErrorValue(asked) ? asked : { points, values: values.values, asked };
}

/** The interpolant at each asked point, a column (one value for one point). */
function answeredAt(asked: readonly Point[], interpolant: Interpolant): FormulaValue {
  const answers = asked.map((p) => {
    const value = interpolant(p);
    return isSpreadsheetErrorValue(value) ? value : finiteOrNum(value);
  });
  return answers.length === 1 ? (answers[0] ?? NA_ERROR) : answers.map((value) => [value]);
}

// GRIDDATA(points, values, xi, [method])
const griddataHandler: FunctionHandler = (args, context) => {
  const read = scatteredArgs(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const method = wordArg(args, context, SETTING_PLACE, SCATTERED_METHODS, "linear");
  if (isSpreadsheetErrorValue(method)) return method;
  const interpolant = scatteredInterpolant(read.points, read.values, method);
  return isSpreadsheetErrorValue(interpolant) ? interpolant : answeredAt(read.asked, interpolant);
};

// RBF(points, values, xi, [smoothing])
const rbfHandler: FunctionHandler = (args, context) => {
  const read = scatteredArgs(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const smoothing = optionalNumberArg(args, context, SETTING_PLACE, 0);
  if (isSpreadsheetErrorValue(smoothing)) return smoothing;
  const spline = thinPlate(read.points, read.values, smoothing);
  return isSpreadsheetErrorValue(spline) ? spline : answeredAt(read.asked, (p): number | SpreadsheetError => thinPlateAt(spline, p));
};

functionRegistry.register({
  name: "GRIDDATA",
  handler: griddataHandler,
  minArgs: 3,
  maxArgs: 4,
  category: "Statistical",
  spills: true,
  description:
    'Returns values at the points xi (two columns, a row each) from values at scattered points (two columns, a row each), as scipy\'s griddata: "linear" (the default) on the Delaunay triangles, "nearest", or "cubic" (Clough-Tocher); outside the points\' convex hull linear and cubic are #N/A (not an Excel function)',
  examples: ["GRIDDATA(A2:B200, C2:C200, E2:F50)", 'GRIDDATA(A2:B200, C2:C200, E2:F50, "cubic")'],
});

functionRegistry.register({
  name: "RBF",
  handler: rbfHandler,
  minArgs: 3,
  maxArgs: 4,
  category: "Statistical",
  spills: true,
  description:
    "Returns values at the points xi (two columns, a row each) on the thin-plate spline through values at scattered points (two columns, a row each), as scipy's RBFInterpolator with kernel thin_plate_spline; smoothing above 0 lets it pass near the values instead of through them; it answers outside the points too (not an Excel function)",
  examples: ["RBF(A2:B200, C2:C200, E2:F50)", "RBF(A2:B200, C2:C200, E2:F50, 0.1)"],
});
