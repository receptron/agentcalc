/**
 * INTERP and SPLINE: not Excel functions; y at a new x from known (x, y) points, as numpy's `interp`
 * and scipy's `CubicSpline` answer it. x is one value, read as FORECAST reads its x, so an array or
 * range of x answers element by element; known x and y are series, read as the time series functions
 * read theirs. The rules live in interpolation-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { interpolatedAt, splineAt, type SplineBoundary } from "./interpolation-math";
import type { KnownPoints } from "./knownPoints";
import { numberArg, isLeftOut } from "./table-args";
import { seriesArg } from "./time-series";

const BOUNDARIES: readonly SplineBoundary[] = ["not-a-knot", "natural"];
const BOUNDARY_PLACE = 3;

/** known_x and known_y, the second and third arguments. */
function knownPointsArg(args: string[], context: FunctionContext): KnownPoints | SpreadsheetError {
  const xs = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(xs)) return xs;
  const ys = seriesArg(args, context, 2);
  return isSpreadsheetErrorValue(ys) ? ys : { xs: xs.values, ys: ys.values };
}

/** SPLINE's boundary: "not-a-knot" when left out, or a name of BOUNDARIES in any case; anything else #VALUE!. */
function boundaryArg(args: string[], context: FunctionContext): SplineBoundary | SpreadsheetError {
  if (isLeftOut(args, BOUNDARY_PLACE)) return "not-a-knot";
  const value = context.evaluateFormula(args[BOUNDARY_PLACE] ?? "");
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return BOUNDARIES.find((boundary) => boundary === name) ?? VALUE_ERROR;
}

// INTERP(x, known_x, known_y)
const interpHandler: FunctionHandler = (args, context) => {
  const x = numberArg(args, context, 0);
  if (typeof x !== "number") return x;
  const points = knownPointsArg(args, context);
  return isSpreadsheetErrorValue(points) ? points : interpolatedAt(points, x);
};

// SPLINE(x, known_x, known_y, [boundary])
const splineHandler: FunctionHandler = (args, context) => {
  const x = numberArg(args, context, 0);
  if (typeof x !== "number") return x;
  const points = knownPointsArg(args, context);
  if (isSpreadsheetErrorValue(points)) return points;
  const boundary = boundaryArg(args, context);
  return isSpreadsheetErrorValue(boundary) ? boundary : splineAt(points, x, boundary);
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
      'Returns y at x on the cubic spline through the known points, as scipy\'s CubicSpline, with "not-a-knot" (the default) or "natural" ends, extended past the end points; known_x must rise strictly; an array of x answers each (not an Excel function)',
    examples: ["SPLINE(1.5, A2:A20, B2:B20)", 'SPLINE(D2:D10, A2:A20, B2:B20, "natural")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
