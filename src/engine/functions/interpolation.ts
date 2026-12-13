/**
 * INTERP and SPLINE: not Excel functions; y at a new x from known (x, y) points, as numpy's `interp`
 * and scipy's `CubicSpline`, `PchipInterpolator` and `Akima1DInterpolator` answer it. x is one value, read as FORECAST reads its x, so an array or
 * range of x answers element by element; known x and y are series, read as the time series functions
 * read theirs. The rules live in interpolation-math.ts and
 * monotone-spline-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { interpolatedAt, splineAt, type SplineBoundary } from "./interpolation-math";
import type { KnownPoints } from "./knownPoints";
import { LOCAL_SPLINE_METHODS, localSplineAt, type LocalSplineMethod } from "./monotone-spline-math";
import { numberArg } from "./table-args";
import { seriesArg } from "./time-series";
import { wordArg } from "./wordArg";

const BOUNDARIES: readonly SplineBoundary[] = ["not-a-knot", "natural"];
type SplineMethod = SplineBoundary | LocalSplineMethod;
const METHODS: readonly SplineMethod[] = [...BOUNDARIES, ...LOCAL_SPLINE_METHODS];
const METHOD_PLACE = 3;

/** known_x and known_y, the second and third arguments. */
function knownPointsArg(args: string[], context: FunctionContext): KnownPoints | SpreadsheetError {
  const xs = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(xs)) return xs;
  const ys = seriesArg(args, context, 2);
  return isSpreadsheetErrorValue(ys) ? ys : { xs: xs.values, ys: ys.values };
}

const isBoundary = (method: SplineMethod): method is SplineBoundary => BOUNDARIES.some((boundary) => boundary === method);

/** The spline by `method` at x: a global cubic spline for a boundary, a local one otherwise. */
const splineByMethod = (points: KnownPoints, x: number, method: SplineMethod): number | SpreadsheetError =>
  isBoundary(method) ? splineAt(points, x, method) : localSplineAt(points, x, method);

// INTERP(x, known_x, known_y)
const interpHandler: FunctionHandler = (args, context) => {
  const x = numberArg(args, context, 0);
  if (typeof x !== "number") return x;
  const points = knownPointsArg(args, context);
  return isSpreadsheetErrorValue(points) ? points : interpolatedAt(points, x);
};

// SPLINE(x, known_x, known_y, [method])
const splineHandler: FunctionHandler = (args, context) => {
  const x = numberArg(args, context, 0);
  if (typeof x !== "number") return x;
  const points = knownPointsArg(args, context);
  if (isSpreadsheetErrorValue(points)) return points;
  const method = wordArg(args, context, METHOD_PLACE, METHODS, "not-a-knot");
  return isSpreadsheetErrorValue(method) ? method : splineByMethod(points, x, method);
};

[
  {
    name: "INTERP",
    handler: interpHandler,
    minArgs: 3,
    maxArgs: 3,
    description:
      "Returns y at x on the straight line between the known points either side, as numpy's interp; the first or last known y outside them; known_x must rise strictly; an array of x answers each (not an Excel function)",
    examples: ["INTERP(2.5, A2:A20, B2:B20)", "INTERP(D2:D10, A2:A20, B2:B20)"],
  },
  {
    name: "SPLINE",
    handler: splineHandler,
    minArgs: 3,
    maxArgs: 4,
    description:
      'Returns y at x on a cubic through the known points: scipy\'s CubicSpline with "not-a-knot" (the default) or "natural" ends, or the shape-keeping "pchip" (PchipInterpolator), "akima" or "makima" (Akima1DInterpolator); extended past the end points except Akima\'s (#N/A there); known_x must rise strictly; an array of x answers each (not an Excel function)',
    examples: ["SPLINE(1.5, A2:A20, B2:B20)", 'SPLINE(D2:D10, A2:A20, B2:B20, "natural")', 'SPLINE(D2:D100, A2:A20, B2:B20, "pchip")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
