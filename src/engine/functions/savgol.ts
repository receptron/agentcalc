/**
 * SAVGOL and CONVOLVE: not Excel functions; scipy's `signal.savgol_filter` and numpy's `convolve` over
 * series read as INTERP reads them. The rules live in savgol-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, NUM_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { CONVOLVE_MODES, SAVGOL_MODES, convolve, savgol, type SavgolOptions } from "./savgol-math";
import { allRead, numberArg, optionalNumberArg, type Read } from "./table-args";
import { alongSeries, seriesArg } from "./time-series";
import { wordArg } from "./wordArg";

const WINDOW_AT = 1;
const ORDER_AT = 2;
const DERIV_AT = 3;
const DELTA_AT = 4;
const MODE_AT = 5;
const CONVOLVE_MODE_AT = 2;

/** scipy's limits: 1 ≤ window ≤ the points (the engine's, in every mode), 0 ≤ order < window, deriv ≥ 0 (each truncated); delta 0 divides a derivative. */
function savgolOptions(args: string[], context: FunctionContext, count: number): Read<SavgolOptions> {
  const read = allRead([
    numberArg(args, context, WINDOW_AT),
    numberArg(args, context, ORDER_AT),
    optionalNumberArg(args, context, DERIV_AT, 0),
    optionalNumberArg(args, context, DELTA_AT, 1),
  ]);
  if (isSpreadsheetErrorValue(read)) return read;
  const mode = wordArg(args, context, MODE_AT, SAVGOL_MODES, "interp");
  if (isSpreadsheetErrorValue(mode)) return mode;
  const [window, order, deriv] = read.slice(0, DELTA_AT - 1).map(Math.trunc);
  const delta = read[DELTA_AT - 1] ?? 1;
  if (window === undefined || order === undefined || deriv === undefined) return NUM_ERROR;
  if (!(window >= 1 && window <= count && order >= 0 && order < window && deriv >= 0)) return NUM_ERROR;
  return delta === 0 && deriv > 0 ? DIV_ZERO_ERROR : { window, order, deriv, delta, mode };
}

// SAVGOL(values, window_length, polyorder, [deriv], [delta], [mode])
const savgolHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const options = savgolOptions(args, context, series.values.length);
  return isSpreadsheetErrorValue(options) ? options : alongSeries(series, savgol(series.values, options));
};

// CONVOLVE(a, v, [mode])
const convolveHandler: FunctionHandler = (args, context) => {
  const a = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(a)) return a;
  const v = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(v)) return v;
  const mode = wordArg(args, context, CONVOLVE_MODE_AT, CONVOLVE_MODES, "full");
  return isSpreadsheetErrorValue(mode) ? mode : alongSeries(a, convolve(a.values, v.values, mode));
};

[
  {
    name: "SAVGOL",
    handler: savgolHandler,
    minArgs: 3,
    maxArgs: 6,
    description:
      'The Savitzky-Golay smooth of a series, as scipy\'s savgol_filter: each point from the polynomial of degree polyorder fitted by least squares to window_length points around it, or its deriv-th derivative over spacing delta; mode "interp" (the default) fits the ends to the first and last window, "mirror", "nearest", "constant" (zeros) and "wrap" extend the series instead (not an Excel function)',
    examples: ["SAVGOL(B2:B500, 11, 3)", 'SAVGOL(B2:B500, 7, 2, 1, 0.5, "nearest")'],
  },
  {
    name: "CONVOLVE",
    handler: convolveHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      'The discrete convolution of two series, as numpy\'s convolve: mode "full" (the default) every overlap, "same" the centred part as long as the longer series, "valid" only where one lies wholly over the other; spills along the first series (not an Excel function)',
    examples: ["CONVOLVE(B2:B100, {0.25;0.5;0.25})", 'CONVOLVE(B2:B100, D2:D6, "same")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
