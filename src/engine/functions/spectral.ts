/**
 * WELCH, CSD, COHERENCE, WINDOW, RFFT, FFTFREQ, RFFTFREQ, HILBERT and CORRELATE: not Excel functions;
 * scipy.signal's and numpy.fft's spectral analysis over series read as the time series functions read
 * them. Complex answers are laid out as FFT lays its own. The rules live in welch-math.ts,
 * spectral-math.ts and window-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { writeComplex } from "./complex-math";
import { laidOut } from "./fourier";
import { DETRENDS, SCALINGS } from "./periodogram-math";
import { analyticSignal, binFrequencies, correlation, CORRELATION_MODES, halfSpectrum } from "./spectral-math";
import { booleanArg, isLeftOut, numberArg, optionalNumberArg, type Read } from "./table-args";
import { alongSeries, seriesArg, type Series } from "./time-series";
import { coherence, crossSpectrum, type SegmentPlan } from "./welch-math";
import { windowArg } from "./window-arg";
import { windowValues } from "./window-math";
import { wordArg } from "./wordArg";

// scipy.signal.welch's default segment length, shortened to the series when that is shorter.
const DEFAULT_NPERSEG = 256;
// An answer longer than a sheet has rows (Excel's 1,048,576) is #NUM! rather than a spill nobody can hold.
const MAX_SPILL_POINTS = 1_048_576;
const HILBERT_PARTS = ["analytic", "envelope"] as const;

/** Whether a complex answer goes along a row: one point is laid out as a column, as FFT lays it. */
const alongRow = (series: Series): boolean => series.isRow && series.values.length > 1;

const isWholeIn = (value: number, low: number, high: number): boolean => Number.isInteger(value) && value >= low && value <= high;

/** A count truncated as scipy's int() truncates, `fallback` when left out. */
function truncatedArg(args: string[], context: FunctionContext, at: number, fallback: number): Read<number> {
  const value = optionalNumberArg(args, context, at, fallback);
  if (isSpreadsheetErrorValue(value)) return value;
  return Number.isFinite(value) ? Math.trunc(value) : NUM_ERROR;
}

/** fs, nperseg and noverlap from `fsAt` on: fs above 0 (1 by default), nperseg 1 … n (min(256, n) by
 *  default), noverlap below nperseg (nperseg // 2 by default); #NUM! otherwise. */
function segmentSizes(args: string[], context: FunctionContext, fsAt: number, count: number): Read<{ fs: number; length: number; overlap: number }> {
  const fs = optionalNumberArg(args, context, fsAt, 1);
  if (isSpreadsheetErrorValue(fs)) return fs;
  const length = truncatedArg(args, context, fsAt + 1, Math.min(DEFAULT_NPERSEG, count));
  if (isSpreadsheetErrorValue(length)) return length;
  const overlap = truncatedArg(args, context, fsAt + 2, Math.floor(length / 2));
  if (isSpreadsheetErrorValue(overlap)) return overlap;
  const valid = fs > 0 && Number.isFinite(fs) && length >= 1 && length <= count && overlap < length;
  return valid ? { fs, length, overlap } : NUM_ERROR;
}

/** The segment plan read from `fsAt` on: sizes, window (hann), detrend ("constant"), scaling ("density"). */
function segmentPlan(args: string[], context: FunctionContext, fsAt: number, count: number): Read<SegmentPlan> {
  const sizes = segmentSizes(args, context, fsAt, count);
  if (isSpreadsheetErrorValue(sizes)) return sizes;
  const choice = windowArg(args, context, fsAt + 3, "hann");
  if (isSpreadsheetErrorValue(choice)) return choice;
  const detrend = wordArg(args, context, fsAt + 4, DETRENDS, "constant");
  if (isSpreadsheetErrorValue(detrend)) return detrend;
  const scaling = wordArg(args, context, fsAt + 5, SCALINGS, "density");
  if (isSpreadsheetErrorValue(scaling)) return scaling;
  const window = windowValues(choice, sizes.length, false);
  return window === null ? NUM_ERROR : { ...sizes, window, detrend, scaling };
}

/** Two series of one length (#N/A otherwise) and the plan read after them. */
function pairedPlan(args: string[], context: FunctionContext): Read<{ x: number[]; y: number[]; plan: SegmentPlan }> {
  const x = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(x)) return x;
  const y = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(y)) return y;
  if (x.values.length !== y.values.length) return NA_ERROR;
  const plan = segmentPlan(args, context, 2, x.values.length);
  return isSpreadsheetErrorValue(plan) ? plan : { x: x.values, y: y.values, plan };
}

const welchHandler: FunctionHandler = (args, context) => {
  const x = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(x)) return x;
  const plan = segmentPlan(args, context, 1, x.values.length);
  if (isSpreadsheetErrorValue(plan)) return plan;
  const spectrum = crossSpectrum(x.values, x.values, plan);
  return isSpreadsheetErrorValue(spectrum) ? spectrum : spectrum.frequencies.map((frequency, bin) => [frequency, spectrum.re[bin] ?? 0]);
};

const csdHandler: FunctionHandler = (args, context) => {
  const read = pairedPlan(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const spectrum = crossSpectrum(read.x, read.y, read.plan);
  if (isSpreadsheetErrorValue(spectrum)) return spectrum;
  return spectrum.frequencies.map((frequency, bin) => [frequency, writeComplex({ re: spectrum.re[bin] ?? 0, im: spectrum.im[bin] ?? 0 }, "i")]);
};

const coherenceHandler: FunctionHandler = (args, context) => {
  const read = pairedPlan(args, context);
  return isSpreadsheetErrorValue(read) ? read : coherence(read.x, read.y, read.plan);
};

const windowHandler: FunctionHandler = (args, context) => {
  if (isLeftOut(args, 0)) return VALUE_ERROR;
  const choice = windowArg(args, context, 0, "hann");
  if (isSpreadsheetErrorValue(choice)) return choice;
  const length = numberArg(args, context, 1);
  if (isSpreadsheetErrorValue(length)) return length;
  const periodic = booleanArg(args, context, 2, true);
  if (isSpreadsheetErrorValue(periodic)) return periodic;
  const values = isWholeIn(length, 1, MAX_SPILL_POINTS) ? windowValues(choice, length, !periodic) : null;
  return values === null ? NUM_ERROR : values.map((value) => [value]);
};

const rfftHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const split = booleanArg(args, context, 1, false);
  return isSpreadsheetErrorValue(split) ? split : laidOut(halfSpectrum(series.values), alongRow(series), split);
};

/** FFTFREQ or RFFTFREQ: n a whole number 1 … MAX_SPILL_POINTS (#NUM! otherwise), d 1 by default (0 is #DIV/0!). */
const frequenciesHandler =
  (oneSided: boolean): FunctionHandler =>
  (args, context) => {
    const count = numberArg(args, context, 0);
    if (isSpreadsheetErrorValue(count)) return count;
    const spacing = optionalNumberArg(args, context, 1, 1);
    if (isSpreadsheetErrorValue(spacing)) return spacing;
    if (!isWholeIn(count, 1, MAX_SPILL_POINTS)) return NUM_ERROR;
    if (spacing === 0) return DIV_ZERO_ERROR;
    const frequencies = binFrequencies(count, spacing, oneSided);
    return frequencies.every(Number.isFinite) ? frequencies.map((frequency) => [frequency]) : NUM_ERROR;
  };

/** The envelope |x + i·H(x)| at each point, along the series. */
const envelope = (series: Series): ReturnType<typeof alongSeries> => {
  const { re, im } = analyticSignal(series.values);
  const magnitudes = re.map((real, index) => Math.hypot(real, im[index] ?? 0));
  return magnitudes.every(Number.isFinite) ? alongSeries(series, magnitudes) : NUM_ERROR;
};

const hilbertHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const part = wordArg(args, context, 1, HILBERT_PARTS, "analytic");
  if (isSpreadsheetErrorValue(part)) return part;
  const split = booleanArg(args, context, 2, false);
  if (isSpreadsheetErrorValue(split)) return split;
  return part === "envelope" ? envelope(series) : laidOut(analyticSignal(series.values), alongRow(series), split);
};

const correlateHandler: FunctionHandler = (args, context) => {
  const a = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(a)) return a;
  const b = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(b)) return b;
  const mode = wordArg(args, context, 2, CORRELATION_MODES, "full");
  if (isSpreadsheetErrorValue(mode)) return mode;
  const rows = correlation(a.values, b.values, mode);
  return rows.every((row) => row.every(Number.isFinite)) ? rows : NUM_ERROR;
};

[
  {
    name: "WELCH",
    handler: welchHandler,
    minArgs: 1,
    maxArgs: 7,
    description:
      'Returns the frequency and power of each bin by Welch\'s method, as scipy.signal.welch: overlapping segments, each detrended and windowed, their periodograms averaged; fs (1), nperseg (min(256, n)), noverlap (nperseg/2), window ("hann", or a number as Kaiser\'s beta), detrend ("constant", "linear", "none"), scaling ("density", "spectrum"); spills two columns',
    examples: ["WELCH(B2:B4097, 100, 256)", 'WELCH(B2:B4097, 100, 512, 384, "hamming")'],
  },
  {
    name: "CSD",
    handler: csdHandler,
    minArgs: 2,
    maxArgs: 8,
    description:
      "Returns the frequency and cross power spectral density of two series of one length by Welch's method, as scipy.signal.csd (conj(X)·Y), as complex text; arguments after y as WELCH's; spills two columns",
    examples: ["CSD(B2:B4097, C2:C4097, 100, 256)"],
  },
  {
    name: "COHERENCE",
    handler: coherenceHandler,
    minArgs: 2,
    maxArgs: 7,
    description:
      "Returns the frequency and magnitude-squared coherence |Pxy|²/(Pxx·Pyy) of two series of one length, as scipy.signal.coherence; arguments after y as WELCH's; #DIV/0! at a bin where either has no power; spills two columns",
    examples: ["COHERENCE(B2:B4097, C2:C4097, 100, 256)"],
  },
  {
    name: "WINDOW",
    handler: windowHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      'Returns N points of a window as scipy.signal.get_window: "hann", "hamming", "blackman", "blackmanharris", "nuttall", "flattop", "boxcar", "triang", "bartlett", "cosine", "bohman", "parzen", or a number as Kaiser\'s beta; periodic (fftbins TRUE, the default) or symmetric (FALSE); spills a column',
    examples: ['WINDOW("hann", 64)', "WINDOW(8.6, 101, FALSE)"],
  },
  {
    name: "RFFT",
    handler: rfftHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Returns the discrete Fourier transform of a real series at bins 0 to n/2, as numpy.fft.rfft, as complex text per bin, or real and imaginary parts side by side with split TRUE; spills",
    examples: ["RFFT(B2:B1025)", "RFFT(B2:B1025, TRUE)"],
  },
  {
    name: "FFTFREQ",
    handler: frequenciesHandler(false),
    minArgs: 1,
    maxArgs: 2,
    description:
      "Returns the frequency of each of FFT's n bins for sample spacing d (1), as numpy.fft.fftfreq: 0, 1, …, then the negative frequencies; spills a column",
    examples: ["FFTFREQ(1024, 0.01)"],
  },
  {
    name: "RFFTFREQ",
    handler: frequenciesHandler(true),
    minArgs: 1,
    maxArgs: 2,
    description: "Returns the frequency of each of RFFT's n/2 + 1 bins for sample spacing d (1), as numpy.fft.rfftfreq; spills a column",
    examples: ["RFFTFREQ(1024, 0.01)"],
  },
  {
    name: "HILBERT",
    handler: hilbertHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      'Returns the analytic signal x + i·H(x) of a real series as complex text (or real and imaginary parts with split TRUE), as scipy.signal.hilbert, or with part "envelope" its magnitude; spills along the series',
    examples: ['HILBERT(B2:B2000, "envelope")', "HILBERT(B2:B2000)"],
  },
  {
    name: "CORRELATE",
    handler: correlateHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      'Returns each lag beside the cross-correlation Σ a[n+lag]·b[n] at it, as scipy.signal.correlate with signal.correlation_lags; mode "full" (default), "same" or "valid"; spills two columns',
    examples: ["CORRELATE(B2:B500, C2:C500)", 'CORRELATE(B2:B500, C2:C100, "valid")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Engineering", spills: true }));
