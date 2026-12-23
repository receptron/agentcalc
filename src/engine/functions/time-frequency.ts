/**
 * SPECTROGRAM, DWT, IDWT, WAVEDEC and WAVEREC: not Excel functions; scipy.signal.spectrogram and PyWavelets'
 * discrete wavelet transform over series read as the time series functions read them. The rules live in
 * spectrogram-math.ts, wavelet-math.ts and coefficient-columns-math.ts.
 */

import { MAX_TABLE_COLUMNS } from "../cellArray";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { coefficientColumns, coefficientGrid, seriesSpill } from "./coefficient-columns-math";
import { segmentPlan, type PlanDefaults } from "./segment-plan-arg";
import { SPECTROGRAM_MODES, spectrogram } from "./spectrogram-math";
import { isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { seriesArg } from "./time-series";
import { DECOMPOSITION_LOW_PASS, WAVELET_NAMES, type WaveletName } from "./wavelet-filters";
import { dwt, idwt, maxLevel, wavedec, waverec } from "./wavelet-math";
import { wordArg } from "./wordArg";

// scipy.signal.spectrogram's: its periodic Tukey window with α 0.25, an eighth of the segment overlapping.
const TUKEY_ALPHA = 0.25;
const OVERLAP_FRACTION = 8;
const SPECTROGRAM_DEFAULTS: PlanDefaults = { window: { tukey: TUKEY_ALPHA }, overlapOf: (length) => Math.floor(length / OVERLAP_FRACTION) };
// x, fs, nperseg, noverlap, window, detrend, scaling, then mode.
const MODE_AT = 7;

/** The wavelet at `at`, required: a name WAVELET_NAMES holds, in any case; #VALUE! otherwise. */
function waveletArg(args: string[], context: FunctionContext, at: number): Read<WaveletName> {
  if (isLeftOut(args, at)) return VALUE_ERROR;
  return wordArg(args, context, at, WAVELET_NAMES, "haar");
}

const filterLength = (name: WaveletName): number => DECOMPOSITION_LOW_PASS[name].length;

/** WAVEDEC's level: a whole number 0 or more (pywt's dwt_max_level by default), its columns within the sheet. */
function levelArg(args: string[], context: FunctionContext, count: number, name: WaveletName): Read<number> {
  const level = optionalNumberArg(args, context, 2, maxLevel(count, filterLength(name)));
  if (isSpreadsheetErrorValue(level)) return level;
  return Number.isInteger(level) && level >= 0 && level + 1 <= MAX_TABLE_COLUMNS ? level : NUM_ERROR;
}

const spectrogramHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const plan = segmentPlan(args, context, 1, series.values.length, SPECTROGRAM_DEFAULTS);
  if (isSpreadsheetErrorValue(plan)) return plan;
  const mode = wordArg(args, context, MODE_AT, SPECTROGRAM_MODES, "psd");
  return isSpreadsheetErrorValue(mode) ? mode : spectrogram(series.values, plan, mode);
};

/** The series and the wavelet DWT and WAVEDEC read first. */
function seriesWithWavelet(args: string[], context: FunctionContext): Read<{ values: number[]; name: WaveletName }> {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const name = waveletArg(args, context, 1);
  return isSpreadsheetErrorValue(name) ? name : { values: series.values, name };
}

const dwtHandler: FunctionHandler = (args, context) => {
  const read = seriesWithWavelet(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const { approximation, detail } = dwt(read.values, read.name);
  return coefficientGrid([approximation, detail]);
};

const idwtHandler: FunctionHandler = (args, context) => {
  const approximation = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(approximation)) return approximation;
  const detail = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(detail)) return detail;
  const name = waveletArg(args, context, 2);
  if (isSpreadsheetErrorValue(name)) return name;
  const values = idwt({ approximation: approximation.values, detail: detail.values }, name);
  if (isSpreadsheetErrorValue(values)) return values;
  return seriesSpill(values, approximation.isRow);
};

const wavedecHandler: FunctionHandler = (args, context) => {
  const read = seriesWithWavelet(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const level = levelArg(args, context, read.values.length, read.name);
  if (isSpreadsheetErrorValue(level)) return level;
  const arrays = wavedec(read.values, read.name, level);
  return coefficientGrid(arrays);
};

const waverecHandler: FunctionHandler = (args, context) => {
  const arg = requiredArg(context, args, 0);
  const grid: CellValue[][] = context.getRangeGrid ? context.getRangeGrid(arg) : [[context.evaluateFormula(arg)]];
  const columns = coefficientColumns(grid);
  if (isSpreadsheetErrorValue(columns)) return columns;
  const name = waveletArg(args, context, 1);
  if (isSpreadsheetErrorValue(name)) return name;
  const values = waverec(columns, name);
  if (isSpreadsheetErrorValue(values)) return values;
  return seriesSpill(values, false);
};

const WAVELET_WORDS = 'haar, db1 … db10, sym2 … sym10 or coif1 … coif5, mode "symmetric"';

[
  {
    name: "SPECTROGRAM",
    handler: spectrogramHandler,
    minArgs: 1,
    maxArgs: 8,
    description:
      'Returns each segment\'s power spectral density (mode "psd", the default), or its scaled short-time Fourier transform as complex text ("complex"), that transform\'s modulus ("magnitude"), its angle ("angle"), or the angle unwrapped down the frequencies ("phase"), as scipy.signal.spectrogram: arguments after x as WELCH\'s, but the window defaults to Tukey\'s with α 0.25 and noverlap to nperseg/8; spills a grid with the segment times along the first row and the frequencies down the first column',
    examples: ["SPECTROGRAM(B2:B8193, 1000, 256)", 'SPECTROGRAM(B2:B8193, 1000, 512, 384, "hann")', 'SPECTROGRAM(B2:B8193, 1000, 256, , , , , "magnitude")'],
  },
  {
    name: "DWT",
    handler: dwtHandler,
    minArgs: 2,
    maxArgs: 2,
    description: `Returns one level of the discrete wavelet transform, as pywt.dwt: the approximation and detail coefficients side by side; wavelet ${WAVELET_WORDS}; spills two columns`,
    examples: ['DWT(B2:B1025, "db4")'],
  },
  {
    name: "IDWT",
    handler: idwtHandler,
    minArgs: 3,
    maxArgs: 3,
    description: `Returns the series one level of approximation and detail coefficients of one length stand for, as pywt.idwt; wavelet ${WAVELET_WORDS}`,
    examples: ['IDWT(D2:D516, E2:E516, "db4")'],
  },
  {
    name: "WAVEDEC",
    handler: wavedecHandler,
    minArgs: 2,
    maxArgs: 3,
    description: `Returns the multilevel discrete wavelet decomposition, as pywt.wavedec: columns cA(level), cD(level) … cD1, the shorter padded with blanks; wavelet ${WAVELET_WORDS}; level as pywt.dwt_max_level by default`,
    examples: ['WAVEDEC(B2:B1025, "db4", 3)'],
  },
  {
    name: "WAVEREC",
    handler: waverecHandler,
    minArgs: 2,
    maxArgs: 2,
    description: `Returns the series the columns WAVEDEC writes stand for, as pywt.waverec; wavelet ${WAVELET_WORDS}; spills a column`,
    examples: ['WAVEREC(D2:G520, "db4")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Engineering", spills: true }));
