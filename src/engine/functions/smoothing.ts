/**
 * SMOOTHSPLINE and ISOTONIC: not Excel functions; a smooth or a monotone curve through noisy points, as
 * scipy's make_smoothing_spline and scikit-learn's IsotonicRegression fit them. Known x and y are series,
 * read as INTERP reads them; SMOOTHSPLINE's x is read cell by cell, as INTERP2 reads its points, so the
 * spline is fitted once for all of them. The rules live in smoothing-spline-math.ts and isotonic-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { isotonicFit } from "./isotonic-math";
import type { KnownPoints } from "./knownPoints";
import { smoothingSpline, smoothingSplineAt, type SmoothingSpline } from "./smoothing-spline-math";
import { isOversizedPoints, pointsArg } from "./grid-interpolation";
import { booleanArg, isLeftOut, numberArg, type Read } from "./table-args";
import { alongSeries, seriesArg } from "./time-series";

const LAM_PLACE = 3;
const INCREASING_PLACE = 2;

/** known_x and known_y, the second and third arguments, and lam when given. */
function fittedSpline(args: string[], context: FunctionContext): Read<SmoothingSpline> {
  const xs = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(xs)) return xs;
  const ys = seriesArg(args, context, 2);
  if (isSpreadsheetErrorValue(ys)) return ys;
  const lam = isLeftOut(args, LAM_PLACE) ? undefined : numberArg(args, context, LAM_PLACE);
  if (isSpreadsheetErrorValue(lam)) return lam;
  const points: KnownPoints = { xs: xs.values, ys: ys.values };
  return smoothingSpline(points, lam);
}

/** One answer for one x, a table of answers in the x's shape otherwise. */
const shapedAnswer = (answers: CellValue[][]): FormulaValue => (answers.length === 1 && answers[0]?.length === 1 ? (answers[0][0] ?? NA_ERROR) : answers);

// SMOOTHSPLINE(x, known_x, known_y, [lam]): x too large to lay out answers #NUM!, the cap's answer, after the fit.
const smoothSplineHandler: FunctionHandler = (args, context) => {
  const xs = pointsArg(args, context, 0);
  const spline = fittedSpline(args, context);
  if (isSpreadsheetErrorValue(spline)) return spline;
  if (isOversizedPoints(xs)) return NUM_ERROR;
  return shapedAnswer(xs.map((row) => row.map((x) => (isSpreadsheetErrorValue(x) ? x : finiteOrNum(smoothingSplineAt(spline, x))))));
};

/** ISOTONIC's known x: 1, 2, 3, … when left out. */
function isotonicXs(args: string[], context: FunctionContext, count: number): number[] | SpreadsheetError {
  if (isLeftOut(args, 1)) return Array.from({ length: count }, (_, i) => i + 1);
  const xs = seriesArg(args, context, 1);
  return isSpreadsheetErrorValue(xs) ? xs : xs.values;
}

// ISOTONIC(known_y, [known_x], [increasing])
const isotonicHandler: FunctionHandler = (args, context) => {
  const ys = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(ys)) return ys;
  const xs = isotonicXs(args, context, ys.values.length);
  if (isSpreadsheetErrorValue(xs)) return xs;
  const increasing = booleanArg(args, context, INCREASING_PLACE, true);
  if (isSpreadsheetErrorValue(increasing)) return increasing;
  const fitted = isotonicFit(xs, ys.values, increasing);
  return isSpreadsheetErrorValue(fitted) ? fitted : alongSeries(ys, fitted);
};

functionRegistry.register({
  name: "SMOOTHSPLINE",
  handler: smoothSplineHandler,
  minArgs: 3,
  maxArgs: 4,
  category: "Statistical",
  spills: true,
  description:
    "Returns y at x on the cubic smoothing spline through noisy known points, as scipy's make_smoothing_spline: lam weighs smoothness against fit, chosen by generalised cross-validation when left out; known_x must rise strictly and hold five points; an array of x answers each (not an Excel function)",
  examples: ["SMOOTHSPLINE(A2:A50, A2:A50, B2:B50)", "SMOOTHSPLINE(D2:D10, A2:A50, B2:B50, 0.5)"],
});

functionRegistry.register({
  name: "ISOTONIC",
  handler: isotonicHandler,
  minArgs: 1,
  maxArgs: 3,
  category: "Statistical",
  spills: true,
  description:
    "Returns the non-decreasing fit nearest known_y in least squares, in x's order (1, 2, 3, … when left out), as scikit-learn's IsotonicRegression; increasing FALSE fits a non-increasing one; points sharing an x share their mean; spills along known_y (not an Excel function)",
  examples: ["ISOTONIC(B2:B100, A2:A100)", "ISOTONIC(B2:B100, A2:A100, FALSE)"],
});
