/**
 * CWT: not an Excel function; PyWavelets' cwt over a series read as the time series functions read it. The
 * rule lives in cwt-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import { CWT_WAVELETS, cwt, type CwtWavelet } from "./cwt-math";
import { isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { seriesArg } from "./time-series";
import { wordArg } from "./wordArg";

/** The wavelet is required: a blank one is #VALUE!, as DWT reads it. */
const waveletArg = (args: string[], context: FunctionContext): Read<CwtWavelet> =>
  isLeftOut(args, 2) ? VALUE_ERROR : wordArg(args, context, 2, CWT_WAVELETS, "morl");

const cwtHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const scales = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(scales)) return scales;
  const wavelet = waveletArg(args, context);
  if (isSpreadsheetErrorValue(wavelet)) return wavelet;
  const samplingPeriod = optionalNumberArg(args, context, 3, 1);
  if (isSpreadsheetErrorValue(samplingPeriod)) return samplingPeriod;
  const transform = cwt(series.values, scales.values, wavelet, samplingPeriod);
  if (isSpreadsheetErrorValue(transform)) return transform;
  return transform.coefficients.map((row, at) => [transform.frequencies[at] ?? 0, ...row]);
};

functionRegistry.register({
  name: "CWT",
  handler: cwtHandler,
  minArgs: 3,
  maxArgs: 4,
  category: "Engineering",
  spills: true,
  description:
    'The continuous wavelet transform of a series, as pywt.cwt(x, scales, wavelet, sampling_period) with wavelet "morl" (Morlet) or "mexh" (Mexican hat): one row per scale, its frequency (the wavelet\'s central frequency over scale·sampling_period) first and then a coefficient per point (not an Excel function)',
  examples: ['CWT(B2:B513, {1,2,4,8,16}, "morl")', 'CWT(B2:B1001, SEQUENCE(30), "mexh", 0.01)'],
});
