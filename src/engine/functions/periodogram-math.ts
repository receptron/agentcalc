/**
 * PERIODOGRAM: scipy.signal.periodogram with its defaults (boxcar window, one-sided): the frequency and
 * power of each bin from 0 to the Nyquist frequency. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { fourierTransform } from "./fft-math";
import { scaleExponent, scaledBy, timesPowerOfTwo } from "./pairScale";

export const SCALINGS = ["density", "spectrum"] as const;
export type Scaling = (typeof SCALINGS)[number];
export const DETRENDS = ["constant", "linear", "none"] as const;
export type Detrend = (typeof DETRENDS)[number];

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

const centred = (values: readonly number[]): number[] => {
  const level = mean(values);
  return values.map((value) => value - level);
};

/** The values with the trend `detrend` names taken off, worked on them brought near 1 by a power of two
 *  (exact), so a mean or covariance of values near the largest number does not overflow. */
export function detrended(values: readonly number[], detrend: Detrend): number[] {
  if (detrend === "none") return [...values];
  const exponent = scaleExponent(values);
  const scaled = scaledBy(values, exponent);
  const taken = detrend === "linear" ? linearlyDetrended(scaled) : centred(scaled);
  return taken.map((value) => timesPowerOfTwo(value, exponent));
}

/** The bins of a one-sided spectrum of `length` points: every bin but 0 and (length even) the Nyquist one
 *  stands for its negative frequency too, so counts twice. */
const binWeight = (bin: number, length: number): number => (bin === 0 || bin * 2 === length ? 1 : 2);

/** PERIODOGRAM: rows of [frequency, power], n//2 + 1 of them. "density" is |Xₖ|²/(fs·n) (power per unit of
 *  frequency), "spectrum" |Xₖ|²/n²; fs at or below 0, or a power past the largest number, is #NUM!. */
export function periodogram(values: readonly number[], fs: number, scaling: Scaling, detrend: Detrend): number[][] | SpreadsheetError {
  if (!(fs > 0) || !Number.isFinite(fs)) return NUM_ERROR;
  const length = values.length;
  const signal = detrended(values, detrend);
  const { re, im } = fourierTransform({ re: signal, im: signal.map(() => 0) }, false);
  const scale = scaling === "density" ? 1 / (fs * length) : 1 / (length * length);
  const rows = Array.from({ length: Math.floor(length / 2) + 1 }, (_, bin) => [
    (bin * fs) / length,
    ((re[bin] ?? 0) ** 2 + (im[bin] ?? 0) ** 2) * scale * binWeight(bin, length),
  ]);
  return rows.every((row) => row.every(Number.isFinite)) ? rows : NUM_ERROR;
}
