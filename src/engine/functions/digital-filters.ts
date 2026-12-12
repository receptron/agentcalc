/**
 * BUTTER, CHEBY1, FIRWIN, LFILTER, FILTFILT, MEDFILT and DETREND: not Excel functions; scipy.signal's
 * filter design and filtering over series read as the time series functions read them. A filter is
 * second-order sections (BUTTER's and CHEBY1's six columns) or b and a, as scipy takes it. The rules
 * live in iir-design-math.ts, sos-pairing-math.ts, fir-design-math.ts, filter-run-math.ts,
 * median-filter-math.ts and periodogram-math.ts.
 */

import { flagArgument, functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { filterForwardBackward, runFilter, type DigitalFilter } from "./filter-run-math";
import { FIR_BANDS, firwin, type PassZero } from "./fir-design-math";
import { BAND_SPELLINGS, designIir, type BandType, type Prototype } from "./iir-design-math";
import { matrixArg } from "./matrix";
import { medianFiltered } from "./median-filter-math";
import { detrended } from "./periodogram-math";
import { isLeftOut, numberArg, optionalNumberArg, type Read } from "./table-args";
import { alongSeries, seriesArg, type Series } from "./time-series";
import { WINDOW_NAMES, type WindowChoice } from "./window-math";
import { wordArg } from "./wordArg";

const DEFAULT_MEDFILT_KERNEL = 3;
const DETREND_TYPES = ["linear", "constant"] as const;
const SOS_FORM_ARGS = 2;

/** A cell's value read from an optional argument: undefined when left out. */
const optionalValue = (args: string[], context: FunctionContext, at: number): FormulaValue | undefined =>
  isLeftOut(args, at) ? undefined : context.evaluateFormula(requiredArg(context, args, at));

/** btype in any of scipy's spellings and any case; lowpass when left out, #VALUE! for another word. */
function bandArg(args: string[], context: FunctionContext, at: number): Read<BandType> {
  const value = optionalValue(args, context, at);
  if (value === undefined) return "lowpass";
  if (isSpreadsheetErrorValue(value)) return value;
  return (typeof value === "string" ? BAND_SPELLINGS[value.toLowerCase()] : undefined) ?? VALUE_ERROR;
}

/** Critical frequencies normalised to the Nyquist frequency: divided by fs/2 when fs is given (positive). */
function normalisedFrequencies(args: string[], context: FunctionContext, at: number, fsAt: number): Read<number[]> {
  const series = seriesArg(args, context, at);
  if (isSpreadsheetErrorValue(series)) return series;
  if (isLeftOut(args, fsAt)) return series.values;
  const fs = numberArg(args, context, fsAt);
  if (isSpreadsheetErrorValue(fs)) return fs;
  return fs > 0 && Number.isFinite(fs) ? series.values.map((value) => value / (fs / 2)) : NUM_ERROR;
}

/** BUTTER or CHEBY1: the prototype read from the arguments before Wn, which sits at `wnAt`. */
const iirHandler =
  (prototypeOf: (args: string[], context: FunctionContext) => Read<Prototype>, wnAt: number): FunctionHandler =>
  (args, context) => {
    const order = numberArg(args, context, 0);
    if (isSpreadsheetErrorValue(order)) return order;
    const prototype = prototypeOf(args, context);
    if (isSpreadsheetErrorValue(prototype)) return prototype;
    const wn = normalisedFrequencies(args, context, wnAt, wnAt + 2);
    if (isSpreadsheetErrorValue(wn)) return wn;
    const band = bandArg(args, context, wnAt + 1);
    return isSpreadsheetErrorValue(band) ? band : designIir(order, wn, band, prototype);
  };

function chebyshevPrototype(args: string[], context: FunctionContext): Read<Prototype> {
  const ripple = numberArg(args, context, 1);
  return isSpreadsheetErrorValue(ripple) ? ripple : { kind: "cheby1", ripple };
}

/** FIRWIN's window: a name in any case, or a number read as Kaiser's β; hamming when left out. */
function windowArg(args: string[], context: FunctionContext, at: number): Read<WindowChoice> {
  const value = optionalValue(args, context, at);
  if (value === undefined) return "hamming";
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "number") return Number.isFinite(value) ? { kaiser: value } : NUM_ERROR;
  return (typeof value === "string" ? WINDOW_NAMES.find((name) => name === value.toLowerCase()) : undefined) ?? VALUE_ERROR;
}

/** pass_zero: a flag, or one of the band names; TRUE when left out. */
function passZeroArg(args: string[], context: FunctionContext, at: number): Read<PassZero> {
  const value = optionalValue(args, context, at);
  if (value === undefined) return true;
  if (typeof value !== "string") return flagArgument(requiredArg(context, args, at), context);
  return FIR_BANDS.find((band) => band === value.toLowerCase()) ?? VALUE_ERROR;
}

const firwinHandler: FunctionHandler = (args, context) => {
  const taps = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(taps)) return taps;
  const cutoff = normalisedFrequencies(args, context, 1, 4);
  if (isSpreadsheetErrorValue(cutoff)) return cutoff;
  const window = windowArg(args, context, 2);
  if (isSpreadsheetErrorValue(window)) return window;
  const passZero = passZeroArg(args, context, 3);
  if (isSpreadsheetErrorValue(passZero)) return passZero;
  const taper = firwin(taps, cutoff, window, passZero);
  return isSpreadsheetErrorValue(taper) ? taper : taper.map((value) => [value]);
};

/** The filter and the series: (sos, x) or (b, a, x). */
function filterAndSeries(args: string[], context: FunctionContext): Read<{ filter: DigitalFilter; series: Series }> {
  const series = seriesArg(args, context, args.length - 1);
  if (isSpreadsheetErrorValue(series)) return series;
  if (args.length === SOS_FORM_ARGS) {
    const sections = matrixArg(args, context, 0);
    return isSpreadsheetErrorValue(sections) ? sections : { filter: { sections }, series };
  }
  const b = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(b)) return b;
  const a = seriesArg(args, context, 1);
  return isSpreadsheetErrorValue(a) ? a : { filter: { b: b.values, a: a.values }, series };
}

const filteringHandler =
  (run: (filter: DigitalFilter, x: readonly number[]) => number[] | SpreadsheetError): FunctionHandler =>
  (args, context) => {
    const read = filterAndSeries(args, context);
    if (isSpreadsheetErrorValue(read)) return read;
    const filtered = run(read.filter, read.series.values);
    return isSpreadsheetErrorValue(filtered) ? filtered : alongSeries(read.series, filtered);
  };

const medfiltHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const kernel = optionalNumberArg(args, context, 1, DEFAULT_MEDFILT_KERNEL);
  if (isSpreadsheetErrorValue(kernel)) return kernel;
  const filtered = medianFiltered(series.values, kernel);
  return isSpreadsheetErrorValue(filtered) ? filtered : alongSeries(series, filtered);
};

const detrendHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const type = wordArg(args, context, 1, DETREND_TYPES, "linear");
  return isSpreadsheetErrorValue(type) ? type : alongSeries(series, detrended(series.values, type));
};

[
  {
    name: "BUTTER",
    handler: iirHandler(() => ({ kind: "butter" }), 1),
    minArgs: 2,
    maxArgs: 4,
    description:
      'A digital Butterworth filter of order N as scipy.signal.butter(N, Wn, btype, fs=fs, output="sos"): one row of b0, b1, b2, a0, a1, a2 per second-order section, for LFILTER and FILTFILT; Wn the cutoff (two for "bandpass" and "bandstop") as a share of the Nyquist frequency, or in the units of fs when fs is given (not an Excel function)',
    examples: ["FILTFILT(BUTTER(4, 0.1), B2:B2000)", 'BUTTER(2, {5, 15}, "bandpass", 100)'],
  },
  {
    name: "CHEBY1",
    handler: iirHandler(chebyshevPrototype, 2),
    minArgs: 3,
    maxArgs: 5,
    description:
      'A digital Chebyshev type I filter of order N with rp dB of passband ripple as scipy.signal.cheby1(N, rp, Wn, btype, fs=fs, output="sos"): second-order sections, as BUTTER returns them (not an Excel function)',
    examples: ["CHEBY1(4, 1, 0.2)", 'LFILTER(CHEBY1(3, 0.5, 20, "highpass", 200), B2:B500)'],
  },
  {
    name: "FIRWIN",
    handler: firwinHandler,
    minArgs: 2,
    maxArgs: 5,
    description:
      'The taps of a linear-phase FIR filter by the window method, as scipy.signal.firwin(numtaps, cutoff, window=, pass_zero=, fs=): window "hamming" (the default), "hann", "blackman", … or a number for Kaiser\'s beta; pass_zero TRUE (low-pass, the default), FALSE, or "lowpass", "highpass", "bandpass", "bandstop"; spills a column (not an Excel function)',
    examples: ["LFILTER(FIRWIN(31, 0.2), 1, B2:B500)", 'FIRWIN(51, {0.2, 0.4}, "blackman", FALSE)'],
  },
  {
    name: "LFILTER",
    handler: filteringHandler(runFilter),
    minArgs: 2,
    maxArgs: 3,
    description:
      "A series filtered from rest, as scipy.signal.sosfilt(sos, x) given second-order sections or lfilter(b, a, x) given b and a; spills along the series (not an Excel function)",
    examples: ["LFILTER(BUTTER(2, 0.2), B2:B500)", "LFILTER({0.25;0.5;0.25}, 1, B2:B500)"],
  },
  {
    name: "FILTFILT",
    handler: filteringHandler(filterForwardBackward),
    minArgs: 2,
    maxArgs: 3,
    description:
      "A series filtered forward and backward for zero phase shift, as scipy.signal.sosfiltfilt(sos, x) or filtfilt(b, a, x) with their defaults (odd padding); a series no longer than the padding is #N/A; spills along the series (not an Excel function)",
    examples: ["FILTFILT(BUTTER(4, 0.1), B2:B2000)", "FILTFILT({0.5;0.5}, 1, B2:B100)"],
  },
  {
    name: "MEDFILT",
    handler: medfiltHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Each point replaced by the median of the kernel_size points around it (3 by default, odd), zeros beyond the ends, as scipy.signal.medfilt; removes spikes; spills along the series (not an Excel function)",
    examples: ["MEDFILT(B2:B500, 5)"],
  },
  {
    name: "DETREND",
    handler: detrendHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      'A series less its least-squares line ("linear", the default) or its mean ("constant"), as scipy.signal.detrend; spills along the series (not an Excel function)',
    examples: ["DETREND(B2:B500)", 'DETREND(B2:B500, "constant")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Engineering", spills: true }));
