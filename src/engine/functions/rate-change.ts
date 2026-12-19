/**
 * RESAMPLE.POLY and DECIMATE: not Excel functions; scipy.signal's resample_poly and decimate over a series
 * read as the time series functions read it. The rules live in polyphase-resample-math.ts, decimate-math.ts
 * and upfirdn-math.ts.
 */

import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "../cellArray";
import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { DECIMATE_FILTERS, decimated } from "./decimate-math";
import { isIdentityRate, isWholeRate, resamplePoly } from "./polyphase-resample-math";
import { allRead, booleanArg, isLeftOut, numberArg, type Read } from "./table-args";
import { alongSeries, seriesArg, type Series } from "./time-series";
import { windowArg } from "./window-arg";
import { wordArg } from "./wordArg";

const DEFAULT_KAISER_BETA = 5;

const spilled = (series: Series, values: number[] | SpreadsheetError): FormulaValue => (isSpreadsheetErrorValue(values) ? values : alongSeries(series, values));

const resamplePolyHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const rates = allRead([numberArg(args, context, 1), numberArg(args, context, 2)]);
  if (isSpreadsheetErrorValue(rates)) return rates;
  const [up = 1, down = 1] = rates;
  if (!isWholeRate(up) || !isWholeRate(down)) return NUM_ERROR;
  if (isIdentityRate(up, down)) return alongSeries(series, series.values);
  const window = windowArg(args, context, 3, { kaiser: DEFAULT_KAISER_BETA });
  if (isSpreadsheetErrorValue(window)) return window;
  const limit = series.isRow ? MAX_TABLE_COLUMNS : MAX_TABLE_ROWS;
  return spilled(series, resamplePoly(series.values, up, down, window, limit));
};

const orderArg = (args: string[], context: FunctionContext): Read<number | undefined> => (isLeftOut(args, 2) ? undefined : numberArg(args, context, 2));

const decimateHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const q = numberArg(args, context, 1);
  if (isSpreadsheetErrorValue(q)) return q;
  const order = orderArg(args, context);
  if (isSpreadsheetErrorValue(order)) return order;
  const filter = wordArg(args, context, 3, DECIMATE_FILTERS, "iir");
  if (isSpreadsheetErrorValue(filter)) return filter;
  const zeroPhase = booleanArg(args, context, 4, true);
  if (isSpreadsheetErrorValue(zeroPhase)) return zeroPhase;
  return spilled(series, decimated(series.values, q, order, filter, zeroPhase));
};

[
  {
    name: "RESAMPLE.POLY",
    handler: resamplePolyHandler,
    minArgs: 3,
    maxArgs: 4,
    description:
      'A series resampled by up/down through a polyphase low-pass filter, as scipy.signal.resample_poly(x, up, down, window=) with zeros beyond the ends: ⌈n·up/down⌉ values lined up with the input; window a name ("hamming", "hann", …) or a number for Kaiser\'s β (5 by default); spills along the series (not an Excel function)',
    examples: ["RESAMPLE.POLY(B2:B1001, 3, 2)", 'RESAMPLE.POLY(B2:B1001, 1, 4, "hamming")'],
  },
  {
    name: "DECIMATE",
    handler: decimateHandler,
    minArgs: 2,
    maxArgs: 5,
    description:
      'Every q-th value of a series after an anti-aliasing low-pass filter, as scipy.signal.decimate(x, q, n, ftype, zero_phase): ftype "iir" (the default, Chebyshev type I of order n = 8) or "fir" (firwin of n + 1 taps, n = 20·q by default); zero_phase TRUE (the default) runs an IIR filter forward and back, and takes an FIR filter\'s delay of (taps − 1)÷2 off, as resample_poly does; spills along the series (not an Excel function)',
    examples: ["DECIMATE(B2:B10001, 10)", 'DECIMATE(B2:B10001, 4, , "fir", FALSE)'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Engineering", spills: true }));
