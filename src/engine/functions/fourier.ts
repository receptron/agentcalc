/**
 * FFT, IFFT and PERIODOGRAM: not Excel or Google Sheets functions; they answer what numpy.fft.fft,
 * numpy.fft.ifft and scipy.signal.periodogram do. FFT's series is one row or one column of numbers or
 * complex text as the IM functions read it, and its answer is complex text as they write it (as the
 * Analysis ToolPak's Fourier tool answers), or real and imaginary parts side by side. The rules live in
 * fft-math.ts and periodogram-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { numberFromText } from "../numericCoercion";
import type { CellValue, FormulaValue } from "../types";
import { writeComplex } from "./complex-math";
import type { Complex } from "./complexNumber";
import { parseComplex } from "./complexText";
import { fourierTransform, type ComplexSeries } from "./fft-math";
import { DETRENDS, periodogram, SCALINGS } from "./periodogram-math";
import { booleanArg, isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { seriesArg } from "./time-series";
import { notALineReference } from "./lineReference";

// scipy.signal.periodogram's default sampling frequency: frequencies in cycles per sample.
const DEFAULT_FS = 1;

interface ComplexCells {
  values: Complex[];
  isRow: boolean;
}

/** A cell of FFT's series: a number, or text the IM functions read as a complex number (#NUM! for other
 *  text); a blank or a logical value is #VALUE!, as it would shift or blur the series. */
function complexCell(cell: CellValue, context: FunctionContext): Read<Complex> {
  if (isSpreadsheetErrorValue(cell)) return cell;
  if (typeof cell === "number") return { re: cell, im: 0 };
  if (typeof cell !== "string" || cell === "") return VALUE_ERROR;
  return parseComplex(cell, (text) => numberFromText(text, context))?.value ?? NUM_ERROR;
}

/** FFT's series: one row or one column, each cell by complexCell; the first failing cell answers. */
function complexSeriesArg(args: string[], context: FunctionContext): Read<ComplexCells> {
  const arg = requiredArg(context, args, 0);
  const notALine = notALineReference(arg, context);
  if (notALine) return notALine;
  const grid: CellValue[][] = context.getRangeGrid ? context.getRangeGrid(arg) : [[context.evaluateFormula(arg)]];
  // One cell is read as a column, as the ToolPak's Fourier tool lays its answer out.
  const isRow = grid.length === 1 && (grid[0]?.length ?? 0) > 1;
  if (!isRow && !grid.every((row) => row.length === 1)) return VALUE_ERROR;
  const reads = grid.flat().map((cell) => complexCell(cell, context));
  const failure = reads.find(isSpreadsheetErrorValue);
  return failure ?? { values: reads.filter((read): read is Complex => !isSpreadsheetErrorValue(read)), isRow };
}

/** The transform laid out along the series: complex text per bin, or with `split` the real and imaginary
 *  parts side by side (two columns for a column, two rows for a row). */
export function laidOut({ re, im }: ComplexSeries, isRow: boolean, split: boolean): FormulaValue {
  const bins = re.map((real, bin) => ({ re: real, im: im[bin] ?? 0 }));
  if (!bins.every((bin) => Number.isFinite(bin.re) && Number.isFinite(bin.im))) return NUM_ERROR;
  if (!split) {
    const texts = bins.map((bin) => writeComplex(bin, "i"));
    return isRow ? [texts] : texts.map((text) => [text]);
  }
  return isRow ? [re, im] : bins.map((bin) => [bin.re, bin.im]);
}

/** FFT or IFFT, the inverse flag and the split flag read from `inverseAt` and `splitAt` (undefined for IFFT's fixed inverse). */
const transformHandler =
  (inverseAt: number | undefined, splitAt: number): FunctionHandler =>
  (args, context) => {
    const series = complexSeriesArg(args, context);
    if (isSpreadsheetErrorValue(series)) return series;
    const inverse = inverseAt === undefined ? true : booleanArg(args, context, inverseAt, false);
    if (isSpreadsheetErrorValue(inverse)) return inverse;
    const split = booleanArg(args, context, splitAt, false);
    if (isSpreadsheetErrorValue(split)) return split;
    const transformed = fourierTransform({ re: series.values.map((value) => value.re), im: series.values.map((value) => value.im) }, inverse);
    return laidOut(transformed, series.isRow, split);
  };

/** One of `choices`, written as text in any case; `fallback` when left out, #VALUE! for anything else. */
function choiceArg<T extends string>(args: string[], context: FunctionContext, at: number, choices: readonly T[], fallback: T): Read<T> {
  if (isLeftOut(args, at)) return fallback;
  const value = context.evaluateFormula(requiredArg(context, args, at));
  if (isSpreadsheetErrorValue(value)) return value;
  return (typeof value === "string" ? choices.find((name) => name === value.toLowerCase()) : undefined) ?? VALUE_ERROR;
}

const periodogramHandler: FunctionHandler = (args, context): FormulaValue | SpreadsheetError => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const fs = optionalNumberArg(args, context, 1, DEFAULT_FS);
  if (isSpreadsheetErrorValue(fs)) return fs;
  const scaling = choiceArg(args, context, 2, SCALINGS, "density");
  if (isSpreadsheetErrorValue(scaling)) return scaling;
  const detrend = choiceArg(args, context, 3, DETRENDS, "constant");
  return isSpreadsheetErrorValue(detrend) ? detrend : periodogram(series.values, fs, scaling, detrend);
};

[
  {
    name: "FFT",
    handler: transformHandler(1, 2),
    minArgs: 1,
    maxArgs: 3,
    description:
      "Returns the discrete Fourier transform of a row or column of numbers or complex text, as numpy.fft.fft (inverse TRUE: numpy.fft.ifft), as complex text per bin, or real and imaginary parts side by side with split TRUE; spills",
    examples: ["FFT(B2:B65)", "FFT(B2:B65, FALSE, TRUE)"],
  },
  {
    name: "IFFT",
    handler: transformHandler(undefined, 1),
    minArgs: 1,
    maxArgs: 2,
    description: "Returns the inverse discrete Fourier transform, divided by the length, as numpy.fft.ifft; FFT(values, TRUE, split); spills",
    examples: ["IFFT(C2:C65)", "IFFT(COMPLEX(C2:C65, D2:D65))"],
  },
  {
    name: "PERIODOGRAM",
    handler: periodogramHandler,
    minArgs: 1,
    maxArgs: 4,
    description:
      'Returns the frequency and power of each bin from 0 to the Nyquist frequency, as scipy.signal.periodogram: fs (1), scaling "density" or "spectrum", detrend "constant", "linear" or "none"; spills two columns',
    examples: ["PERIODOGRAM(B2:B366)", 'PERIODOGRAM(B2:B366, 24, "spectrum")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Engineering", spills: true }));
