/**
 * PERIODOGRAM: scipy.signal.periodogram with its defaults (boxcar window, one-sided): the frequency and
 * power of each bin from 0 to the Nyquist frequency. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { fourierTransform } from "./fft-math";
import { numpyMean } from "./numpy-sum";
import { scaleExponent, scaledBy } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";

export const SCALINGS = ["density", "spectrum"] as const;
export type Scaling = (typeof SCALINGS)[number];
export const DETRENDS = ["constant", "linear", "none"] as const;
export type Detrend = (typeof DETRENDS)[number];

// scipy fits the linear trend by least squares, not np.mean, so the line's level keeps a plain sum.
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The values less their least-squares line on the index 0, 1, …, as scipy.signal.detrend(type="linear"). */
function linearlyDetrended(values: readonly number[]): number[] {
  const centre = (values.length - 1) / 2;
  const level = mean(values);
  const spread = values.reduce((sum, _, index) => sum + (index - centre) ** 2, 0);
  const covariance = values.reduce((sum, value, index) => sum + (index - centre) * (value - level), 0);
  const slope = spread === 0 ? 0 : covariance / spread;
  return values.map((value, index) => value - level - slope * (index - centre));
}

// np.mean adds pairwise; a left-to-right sum of equal large values drifts off them, and the residual's square overflows.
const centred = (values: readonly number[]): number[] => {
  const level = numpyMean(values);
  return values.map((value) => value - level);
};

/** The values less np.mean taken on them as they are, as scipy does; null where that sum overflows. Scaling
 *  first would round values far below the largest, and the pairwise sum would cancel differently. */
function centredAsGiven(values: readonly number[]): number[] | null {
  const level = numpyMean(values);
  return Number.isFinite(level) ? values.map((value) => value - level) : null;
}

/** The values with the trend `detrend` names taken off. Where a mean or covariance of the values as given would
 *  overflow, it is worked on them brought near 1 by a power of two (exact) and shifted back. */
export function detrended(values: readonly number[], detrend: Detrend): number[] {
  if (detrend === "none") return [...values];
  const asGiven = detrend === "constant" ? centredAsGiven(values) : null;
  if (asGiven) return asGiven;
  const exponent = scaleExponent(values);
  const scaled = scaledBy(values, exponent);
  const taken = detrend === "linear" ? linearlyDetrended(scaled) : centred(scaled);
  return taken.map((value) => timesPowerOfTwo(value, exponent));
}

/** The bins of a one-sided spectrum of `length` points: every bin but 0 and (length even) the Nyquist one
 *  stands for its negative frequency too, so counts twice. */
const binWeight = (bin: number, length: number): number => (bin === 0 || bin * 2 === length ? 1 : 2);

/** A positive finite number as mantissa · 2^exponent, the mantissa in [1, 2). */
function binaryParts(value: number): { mantissa: number; exponent: number } {
  const exponent = Math.floor(Math.log2(value));
  return { mantissa: timesPowerOfTwo(value, -exponent), exponent };
}

/** How each bin's |Xₖ|² of the series scaled by 2^-seriesExponent becomes its power: divided by n and by
 *  `divisor` (fs's mantissa or n), then multiplied by 2^shift, so no step overflows or underflows on its
 *  own where the power itself is finite. */
function powerScale(scaling: Scaling, fs: number, length: number, seriesExponent: number): { divisor: number; shift: number } {
  if (scaling === "spectrum") return { divisor: length, shift: 2 * seriesExponent };
  const { mantissa, exponent } = binaryParts(fs);
  return { divisor: mantissa, shift: 2 * seriesExponent - exponent };
}

/** PERIODOGRAM: rows of [frequency, power], n//2 + 1 of them. "density" is |Xₖ|²/(fs·n) (power per unit of
 *  frequency), "spectrum" |Xₖ|²/n²; fs at or below 0, or a power past the largest number, is #NUM!. The
 *  series is worked brought near 1 by a power of two and each power shifted back. */
export function periodogram(values: readonly number[], fs: number, scaling: Scaling, detrend: Detrend): number[][] | SpreadsheetError {
  if (!(fs > 0) || !Number.isFinite(fs)) return NUM_ERROR;
  const length = values.length;
  const seriesExponent = scaleExponent(values);
  const signal = detrended(scaledBy(values, seriesExponent), detrend);
  const { re, im } = fourierTransform({ re: signal, im: signal.map(() => 0) }, false);
  const { divisor, shift } = powerScale(scaling, fs, length, seriesExponent);
  const rows = Array.from({ length: Math.floor(length / 2) + 1 }, (_, bin) => [
    (bin / length) * fs,
    timesPowerOfTwo((((re[bin] ?? 0) ** 2 + (im[bin] ?? 0) ** 2) / length / divisor) * binWeight(bin, length), shift),
  ]);
  return rows.every((row) => row.every(Number.isFinite)) ? rows : NUM_ERROR;
}
