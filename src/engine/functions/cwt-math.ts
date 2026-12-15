/**
 * PyWavelets' cwt(data, scales, wavelet, sampling_period) with method "conv" and precision 12, for the real
 * wavelets "morl" and "mexh": the wavelet's running integral, stretched to each scale and convolved with the
 * series, differenced, and its middle n values kept.
 */

import { fitsInSheet } from "../cellArray";
import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { convolutionProducts, convolutionTermOrder, termsAt } from "./convolution-work-math";
import { fourierTransform } from "./fft-math";
import { orderedDot } from "./ordered-dot-math";

export const CWT_WAVELETS = ["morl", "mexh"] as const;
export type CwtWavelet = (typeof CWT_WAVELETS)[number];

/** precision 12: 2¹² samples of the wavelet over its support −8 … 8. */
const SAMPLES = 4096;
const SUPPORT_EDGE = 8;
const MORLET_CYCLES = 5;
/** Products of the convolutions together; past this one formula would hang the sheet. */
export const MAX_CWT_PRODUCTS = 100_000_000;

/** np.linspace(−8, 8, 4096): k·step − 8, the last point exactly 8. */
const GRID_STEP = (2 * SUPPORT_EDGE) / (SAMPLES - 1);
const GRID = Array.from({ length: SAMPLES }, (_, k) => (k === SAMPLES - 1 ? SUPPORT_EDGE : k * GRID_STEP - SUPPORT_EDGE));
const STEP = (GRID[1] ?? 0) - (GRID[0] ?? 0);
const DOMAIN = SUPPORT_EDGE - -SUPPORT_EDGE;

const MEXICAN_HAT_DIVISOR = Math.sqrt(3) * Math.sqrt(Math.sqrt(Math.PI));
const PSI: Record<CwtWavelet, (x: number) => number> = {
  morl: (x) => Math.cos(MORLET_CYCLES * x) * Math.exp(-(x * x) / 2),
  mexh: (x) => ((1 - x * x) * Math.exp(-(x * x) / 2) * 2) / MEXICAN_HAT_DIVISOR,
};

/** integrate_wavelet: the running sum of ψ on the grid, times the step. */
function integratedWavelet(wavelet: CwtWavelet): number[] {
  const sums: number[] = [];
  GRID.forEach((x) => sums.push((sums.at(-1) ?? 0) + PSI[wavelet](x)));
  return sums.map((sum) => sum * STEP);
}

/** central_frequency: the strongest bin of ψ's transform past 0, folded into the lower half, over the domain. */
export function centralFrequency(wavelet: CwtWavelet): number {
  const psi = GRID.map(PSI[wavelet]);
  const { re, im } = fourierTransform({ re: psi, im: psi.map(() => 0) }, false);
  const magnitudes = re.map((part, bin) => Math.hypot(part, im[bin] ?? 0)).slice(1);
  const strongest = magnitudes.reduce((best, value, at) => (value > (magnitudes[best] ?? 0) ? at : best), 0);
  const index = strongest + 2 > SAMPLES / 2 ? SAMPLES - (strongest + 2) + 2 : strongest + 2;
  return 1 / (DOMAIN / (index - 1));
}

/** The integral stretched to `scale` and reversed, as cwt indexes it: sample ⌊k/(scale·step)⌋ for k below
 *  scale·16 + 1, those past the last sample dropped. Read by position, so a large scale's long kernel is
 *  never built. */
interface Kernel {
  length: number;
  at: (position: number) => number;
}

/** How many k below scale·16 + 1 index the grid: ⌊k/(scale·step)⌋ rises with k, so they are a prefix. */
function kernelLength(scale: number): number {
  const count = Math.ceil(scale * DOMAIN + 1);
  const onGrid = (k: number): boolean => Math.trunc(k / (scale * STEP)) < SAMPLES;
  const estimate = Math.min(count, Math.ceil(SAMPLES * scale * STEP));
  const below = [estimate - 1, estimate, estimate + 1].filter((k) => k >= 0 && k < count && onGrid(k));
  return below.length === 0 ? 0 : Math.max(...below) + 1;
}

/** The first position of the full convolution cwt keeps: ⌊(kernel length − 2)/2⌋. */
const keptStart = (kernelLength: number): number => Math.floor((kernelLength - 2) / 2);

function scaledKernel(integral: readonly number[], scale: number): Kernel {
  const length = kernelLength(scale);
  return { length, at: (position) => integral[Math.trunc((length - 1 - position) / (scale * STEP))] ?? 0 };
}

/** np.convolve(x, kernel) at position k, finite wherever its true value is. */
function convolutionAt(x: readonly number[], kernel: Kernel, k: number): number {
  const first = Math.max(0, k - kernel.length + 1);
  const count = termsAt(x.length, kernel.length, k);
  const order = convolutionTermOrder(x.length, kernel.length, count);
  return orderedDot(
    count,
    (term) => x[first + order(term)] ?? 0,
    (term) => kernel.at(k - first - order(term)),
  );
}

/** One scale's row of coefficients: −√scale times the convolution's differences, the middle n kept; null where
 *  the kernel is shorter than two samples (pywt: "Selected scale too small"). */
function coefficientsAt(x: readonly number[], integral: readonly number[], scale: number): number[] | null {
  const kernel = scaledKernel(integral, scale);
  if (kernel.length < 2) return null;
  const start = keptStart(kernel.length);
  const convolution = Array.from({ length: x.length + 1 }, (_, k) => convolutionAt(x, kernel, start + k));
  const root = Math.sqrt(scale);
  return x.map((_, k) => -root * ((convolution[k + 1] ?? 0) - (convolution[k] ?? 0)));
}

/** The products the convolutions take: per scale, the terms of the n + 1 positions kept. */
export const productsFor = (length: number, scales: readonly number[]): number =>
  scales.reduce((total, scale) => {
    const kernel = kernelLength(scale);
    return total + convolutionProducts(length, kernel, keptStart(kernel), length + 1);
  }, 0);

export interface WaveletTransform {
  coefficients: number[][];
  frequencies: number[];
}

/** CWT: #NUM! for a scale not above 0 or too small for the wavelet's grid, a sampling period of 0 (pywt's
 *  frequencies are then infinite; a negative one it takes as given), a grid past the sheet, or more products
 *  than MAX_CWT_PRODUCTS. */
export function cwt(x: readonly number[], scales: readonly number[], wavelet: CwtWavelet, samplingPeriod: number): WaveletTransform | SpreadsheetError {
  if (scales.some((scale) => !(scale > 0) || !Number.isFinite(scale)) || samplingPeriod === 0 || !Number.isFinite(samplingPeriod)) return NUM_ERROR;
  if (!fitsInSheet(scales.length, x.length + 1) || productsFor(x.length, scales) > MAX_CWT_PRODUCTS) return NUM_ERROR;
  const integral = integratedWavelet(wavelet);
  const rows = scales.map((scale) => coefficientsAt(x, integral, scale));
  if (rows.some((row) => row === null)) return NUM_ERROR;
  const central = centralFrequency(wavelet);
  return { coefficients: rows.filter((row): row is number[] => row !== null), frequencies: scales.map((scale) => central / scale / samplingPeriod) };
}
