/**
 * LOWESS: not an Excel function; statsmodels' `nonparametric.lowess(y, x, frac, it, delta)` fitted at
 * each point, over series read as INTERP reads them. The rules live in lowess-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { NA_ERROR, NUM_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { lowess, type LowessOptions } from "./lowess-math";
import { isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { alongSeries, seriesArg } from "./time-series";

const X_AT = 1;
const FRAC_AT = 2;
const ITERATIONS_AT = 3;
const DELTA_AT = 4;
const DEFAULT_FRAC = 2 / 3;
const DEFAULT_ITERATIONS = 3;
/** Each iteration is a whole fit again; statsmodels has no cap, but a cell must end. */
const MOST_LOWESS_ITERATIONS = 100;

/** known_x: 1, 2, 3, … when left out; a series of known_y's length otherwise (#N/A). */
function knownXArg(args: string[], context: FunctionContext, count: number): Read<number[]> {
  if (isLeftOut(args, X_AT)) return Array.from({ length: count }, (_, index) => index + 1);
  const xs = seriesArg(args, context, X_AT);
  if (isSpreadsheetErrorValue(xs)) return xs;
  return xs.values.length === count ? xs.values : NA_ERROR;
}

/** frac in [0, 1], iterations truncated in [0, MOST_LOWESS_ITERATIONS], delta not negative; #NUM! otherwise. */
function optionsArg(args: string[], context: FunctionContext): Read<LowessOptions> {
  const frac = optionalNumberArg(args, context, FRAC_AT, DEFAULT_FRAC);
  if (isSpreadsheetErrorValue(frac)) return frac;
  const iterations = optionalNumberArg(args, context, ITERATIONS_AT, DEFAULT_ITERATIONS);
  if (isSpreadsheetErrorValue(iterations)) return iterations;
  const delta = optionalNumberArg(args, context, DELTA_AT, 0);
  if (isSpreadsheetErrorValue(delta)) return delta;
  const fits = frac >= 0 && frac <= 1 && iterations >= 0 && iterations < MOST_LOWESS_ITERATIONS + 1 && delta >= 0;
  return fits ? { frac, iterations: Math.trunc(iterations), delta } : NUM_ERROR;
}

// LOWESS(known_y, [known_x], [frac], [iterations], [delta])
const lowessHandler: FunctionHandler = (args, context) => {
  const ys = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(ys)) return ys;
  const xs = knownXArg(args, context, ys.values.length);
  if (isSpreadsheetErrorValue(xs)) return xs;
  const options = optionsArg(args, context);
  if (isSpreadsheetErrorValue(options)) return options;
  return alongSeries(ys, lowess(xs, ys.values, options));
};

functionRegistry.register({
  name: "LOWESS",
  handler: lowessHandler,
  minArgs: 1,
  maxArgs: 5,
  category: "Statistical",
  spills: true,
  description:
    "The LOWESS smooth of known_y against known_x (1, 2, 3, … when left out), as statsmodels' lowess: at each point a weighted line through the nearest frac of the points (2/3 by default), refitted iterations times (3 by default) with outliers weighted down, points within delta of the last fit interpolated; spills the fitted y in known_y's order (not an Excel function)",
  examples: ["LOWESS(B2:B200, A2:A200)", "LOWESS(B2:B200, A2:A200, 0.3)", "LOWESS(B2:B200, , 0.5, 0)"],
});
