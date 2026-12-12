/**
 * RFFT, FFTFREQ, RFFTFREQ, HILBERT and CORRELATE: numpy.fft.rfft / fftfreq / rfftfreq, scipy.signal.hilbert
 * and scipy.signal.correlate with the lag of each value. Pure.
 */

import { fourierTransform, type ComplexSeries } from "./fft-math";

export const CORRELATION_MODES = ["full", "same", "valid"] as const;
export type CorrelationMode = (typeof CORRELATION_MODES)[number];
// Products a direct correlation may take before the transform's O(n log n) is the cheaper way.
const DIRECT_PRODUCTS = 10_000_000;

const realSeries = (values: readonly number[]): ComplexSeries => ({ re: [...values], im: values.map(() => 0) });

/** RFFT: the transform of a real series at bins 0 … n // 2. */
export function halfSpectrum(values: readonly number[]): ComplexSeries {
  const { re, im } = fourierTransform(realSeries(values), false);
  const bins = Math.floor(values.length / 2) + 1;
  return { re: re.slice(0, bins), im: im.slice(0, bins) };
}

/** FFTFREQ (one-sided: RFFTFREQ): bin k's frequency k / (n·d), the bins past n/2 negative, as numpy orders them. */
export function binFrequencies(count: number, spacing: number, oneSided: boolean): number[] {
  const step = 1 / (count * spacing);
  const bins = oneSided ? Math.floor(count / 2) + 1 : count;
  const positive = Math.floor((count - 1) / 2) + 1;
  return Array.from({ length: bins }, (_, k) => (oneSided || k < positive ? k : k - count) * step);
}

/** scipy.signal.hilbert's weights: 1 at bin 0 (and n/2 for even n), 2 for the positive bins, 0 for the negative. */
function analyticWeight(bin: number, count: number): number {
  if (bin === 0 || bin * 2 === count) return 1;
  return bin * 2 < count ? 2 : 0;
}

/** HILBERT: the analytic signal x + i·H(x), through the transform with the negative frequencies taken off. */
export function analyticSignal(values: readonly number[]): ComplexSeries {
  const { re, im } = fourierTransform(realSeries(values), false);
  const weighted = { re: re.map((value, k) => value * analyticWeight(k, values.length)), im: im.map((value, k) => value * analyticWeight(k, values.length)) };
  return fourierTransform(weighted, true);
}

/** Σₙ a[n + lag]·b[n] for every lag from −(nb − 1) to na − 1, term by term. */
function directCorrelation(a: readonly number[], b: readonly number[]): number[] {
  return Array.from({ length: a.length + b.length - 1 }, (_, index) => {
    const lag = index - (b.length - 1);
    return b.reduce((sum, value, n) => sum + (a[n + lag] ?? 0) * value, 0);
  });
}

/** The same sums through the transform: a and reversed b, zero-padded to the full length, multiplied. */
function transformCorrelation(a: readonly number[], b: readonly number[]): number[] {
  const length = a.length + b.length - 1;
  const padded = (values: readonly number[]): ComplexSeries => realSeries([...values, ...Array.from({ length: length - values.length }, () => 0)]);
  const [left, right] = [fourierTransform(padded(a), false), fourierTransform(padded(b.toReversed()), false)];
  const product = {
    re: left.re.map((re, k) => re * (right.re[k] ?? 0) - (left.im[k] ?? 0) * (right.im[k] ?? 0)),
    im: left.re.map((re, k) => re * (right.im[k] ?? 0) + (left.im[k] ?? 0) * (right.re[k] ?? 0)),
  };
  return fourierTransform(product, true).re;
}

/** The first full-correlation index `mode` keeps, and how many: numpy's centring for "same". */
function kept(mode: CorrelationMode, na: number, nb: number): { first: number; count: number } {
  if (mode === "full") return { first: 0, count: na + nb - 1 };
  if (mode === "same") return { first: Math.floor((nb - 1) / 2), count: na };
  return { first: Math.min(na, nb) - 1, count: Math.abs(na - nb) + 1 };
}

/** CORRELATE: rows of [lag, value] for scipy.signal.correlate(a, b, mode), each value beside the lag it is. */
export function correlation(a: readonly number[], b: readonly number[], mode: CorrelationMode): number[][] {
  const full = a.length * b.length <= DIRECT_PRODUCTS ? directCorrelation(a, b) : transformCorrelation(a, b);
  const { first, count } = kept(mode, a.length, b.length);
  return full.slice(first, first + count).map((value, index) => [first + index - (b.length - 1), value]);
}
