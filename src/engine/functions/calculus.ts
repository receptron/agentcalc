/**
 * TRAPEZOID, GRADIENT, SIMPSON and CUMTRAPZ: not Excel functions; they compute what numpy's `trapezoid`
 * and `gradient` and scipy's `simpson` and `cumulative_trapezoid` do over a series read as the time series
 * functions read theirs, with optional positions of the same length (unit spacing when left out). The
 * rules live in calculus-math.ts and sampled-integration-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { gradient, trapezoidArea } from "./calculus-math";
import { cumulativeTrapezoid, simpsonArea } from "./sampled-integration-math";
import { isLeftOut } from "./table-args";
import { alongSeries, seriesArg, type Series } from "./time-series";

/** The series of values and, unless left out, of positions. */
function samplesArg(args: string[], context: FunctionContext): { values: Series; positions?: number[] } | SpreadsheetError {
  const values = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(values)) return values;
  if (isLeftOut(args, 1)) return { values };
  const positions = seriesArg(args, context, 1);
  return isSpreadsheetErrorValue(positions) ? positions : { values, positions: positions.values };
}

const trapezoidHandler: FunctionHandler = (args, context) => {
  const samples = samplesArg(args, context);
  return isSpreadsheetErrorValue(samples) ? samples : trapezoidArea(samples.values.values, samples.positions);
};

const gradientHandler: FunctionHandler = (args, context) => {
  const samples = samplesArg(args, context);
  if (isSpreadsheetErrorValue(samples)) return samples;
  const rates = gradient(samples.values.values, samples.positions);
  return isSpreadsheetErrorValue(rates) ? rates : alongSeries(samples.values, rates);
};

const simpsonHandler: FunctionHandler = (args, context) => {
  const samples = samplesArg(args, context);
  return isSpreadsheetErrorValue(samples) ? samples : simpsonArea(samples.values.values, samples.positions);
};

const cumulativeHandler: FunctionHandler = (args, context) => {
  const samples = samplesArg(args, context);
  if (isSpreadsheetErrorValue(samples)) return samples;
  const areas = cumulativeTrapezoid(samples.values.values, samples.positions);
  return isSpreadsheetErrorValue(areas) ? areas : alongSeries(samples.values, areas);
};

functionRegistry.register({
  name: "SIMPSON",
  handler: simpsonHandler,
  minArgs: 1,
  maxArgs: 2,
  category: "Mathematical",
  description:
    "The area under sampled points by Simpson's rule over positions x (unit spacing when left out), as scipy's simpson: for an even number of points, Simpson over all but the last interval and Cartwright's correction for it (not an Excel function)",
  examples: ["SIMPSON(B2:B101)", "SIMPSON(B2:B101, A2:A101)"],
});

functionRegistry.register({
  name: "CUMTRAPZ",
  handler: cumulativeHandler,
  minArgs: 1,
  maxArgs: 2,
  category: "Mathematical",
  spills: true,
  description:
    "The running area under sampled points by the trapezoidal rule, 0 at the first point, as scipy's cumulative_trapezoid with initial=0 (distance from velocity, energy from power); spills along the series (not an Excel function)",
  examples: ["CUMTRAPZ(B2:B500, A2:A500)", "CUMTRAPZ(B2:B500)"],
});

functionRegistry.register({
  name: "TRAPEZOID",
  handler: trapezoidHandler,
  minArgs: 1,
  maxArgs: 2,
  category: "Mathematical",
  description:
    "The area under sampled points by the trapezoidal rule over positions x (unit spacing when left out), as numpy's trapezoid (not an Excel function)",
  examples: ["TRAPEZOID(B2:B100)", "TRAPEZOID(B2:B100, A2:A100)"],
});

functionRegistry.register({
  name: "GRADIENT",
  handler: gradientHandler,
  minArgs: 1,
  maxArgs: 2,
  category: "Mathematical",
  spills: true,
  description:
    "The rate of change at each sampled point over positions x (unit spacing when left out): central differences inside, one-sided at the ends, as numpy's gradient; spills (not an Excel function)",
  examples: ["GRADIENT(B2:B100)", "GRADIENT(B2:B100, A2:A100)"],
});
