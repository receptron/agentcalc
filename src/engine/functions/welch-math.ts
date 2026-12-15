/**
 * WELCH, CSD and COHERENCE: scipy.signal's averaged spectra over overlapping segments, as 1.18.1 cuts
 * them (every segment wholly inside the series, one starting every nperseg − noverlap points), each
 * detrended, windowed and transformed, the one-sided cross spectrum conj(X)·Y averaged by the mean. Pure.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fourierTransform, type ComplexSeries } from "./fft-math";
import { detrended, type Detrend, type Scaling } from "./periodogram-math";

// Points of all segments together (segments × nperseg) past which one formula would transform too much.
export const MAX_SEGMENT_POINTS = 10_000_000;

export interface SegmentPlan {
  length: number;
  overlap: number;
  window: readonly number[];
  detrend: Detrend;
  fs: number;
  scaling: Scaling;
}

/** One-sided frequencies with the cross spectrum at each: real and imaginary parts. */
export interface Spectrum extends ComplexSeries {
  frequencies: number[];
}

/** Where each segment starts: (n − noverlap) // step of them, every step points. */
export function segmentStarts(count: number, { length, overlap }: SegmentPlan): number[] {
  const step = length - overlap;
  return Array.from({ length: Math.floor((count - overlap) / step) }, (_, index) => index * step);
}

/** A segment detrended, then multiplied by the window. */
export const windowedSegment = (values: readonly number[], start: number, plan: SegmentPlan): number[] =>
  detrended(values.slice(start, start + plan.length), plan.detrend).map((value, index) => value * (plan.window[index] ?? 0));

/** A segment's transform: detrended, then multiplied by the window. */
export function segmentTransform(values: readonly number[], start: number, plan: SegmentPlan): ComplexSeries {
  const piece = windowedSegment(values, start, plan);
  return fourierTransform({ re: piece, im: piece.map(() => 0) }, false);
}

/** The scale of each bin: density 1/(fs·Σw²), spectrum 1/(Σw)², doubled where the bin stands for its negative too. */
export function binScale(plan: SegmentPlan, bin: number): number {
  const scale = windowScale(plan);
  return isEdgeBin(plan, bin) ? scale : 2 * scale;
}

/** The window's normalisation, before the one-sided doubling: 1/(fs·Σw²) for density, 1/(Σw)² for spectrum. */
export function windowScale(plan: SegmentPlan): number {
  const sum = plan.window.reduce((total, value) => total + (plan.scaling === "density" ? value * value : value), 0);
  return plan.scaling === "density" ? 1 / (plan.fs * sum) : 1 / (sum * sum);
}

/** Whether a one-sided bin is DC or Nyquist, the two that are not doubled. */
export function isEdgeBin(plan: SegmentPlan, bin: number): boolean {
  return bin === 0 || (plan.length % 2 === 0 && bin * 2 === plan.length);
}

/** Adds conj(X)·Y of one segment into the running sums of the first `bins` bins. */
function accumulate(sums: ComplexSeries, x: ComplexSeries, y: ComplexSeries): ComplexSeries {
  return {
    re: sums.re.map((sum, k) => sum + (x.re[k] ?? 0) * (y.re[k] ?? 0) + (x.im[k] ?? 0) * (y.im[k] ?? 0)),
    im: sums.im.map((sum, k) => sum + (x.re[k] ?? 0) * (y.im[k] ?? 0) - (x.im[k] ?? 0) * (y.re[k] ?? 0)),
  };
}

/** CSD (WELCH when y is x): the averaged one-sided cross spectral density of x and y, of one length at or
 *  above plan.length; #NUM! past MAX_SEGMENT_POINTS or for a value past the largest number. */
export function crossSpectrum(x: readonly number[], y: readonly number[], plan: SegmentPlan): Spectrum | SpreadsheetError {
  const starts = segmentStarts(x.length, plan);
  if (starts.length * plan.length > MAX_SEGMENT_POINTS) return NUM_ERROR;
  const bins = Math.floor(plan.length / 2) + 1;
  const zero = { re: Array.from({ length: bins }, () => 0), im: Array.from({ length: bins }, () => 0) };
  const sums = starts.reduce((total, start) => {
    const xs = segmentTransform(x, start, plan);
    return accumulate(total, xs, x === y ? xs : segmentTransform(y, start, plan));
  }, zero);
  const scaled = (sum: number, bin: number): number => (sum / starts.length) * binScale(plan, bin);
  const spectrum = { frequencies: sums.re.map((_, bin) => (bin * plan.fs) / plan.length), re: sums.re.map(scaled), im: sums.im.map(scaled) };
  return [...spectrum.re, ...spectrum.im].every(Number.isFinite) ? spectrum : NUM_ERROR;
}

/** |Pxy|² / Pxx / Pyy at one bin, #DIV/0! where Pxx or Pyy is 0. */
const binCoherence = (pxy: Spectrum, pxx: Spectrum, pyy: Spectrum, bin: number): CellValue => {
  const [power, other] = [pxx.re[bin] ?? 0, pyy.re[bin] ?? 0];
  if (power === 0 || other === 0) return DIV_ZERO_ERROR;
  return Math.hypot(pxy.re[bin] ?? 0, pxy.im[bin] ?? 0) ** 2 / power / other;
};

/** COHERENCE: rows of [frequency, |Pxy|² / Pxx / Pyy], as scipy.signal.coherence. */
export function coherence(x: readonly number[], y: readonly number[], plan: SegmentPlan): CellValue[][] | SpreadsheetError {
  const pxx = crossSpectrum(x, x, plan);
  if (isSpreadsheetErrorValue(pxx)) return pxx;
  const pyy = crossSpectrum(y, y, plan);
  if (isSpreadsheetErrorValue(pyy)) return pyy;
  const pxy = crossSpectrum(x, y, plan);
  if (isSpreadsheetErrorValue(pxy)) return pxy;
  return pxy.frequencies.map((frequency, bin) => [frequency, binCoherence(pxy, pxx, pyy, bin)]);
}
