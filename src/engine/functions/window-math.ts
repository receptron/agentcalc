/**
 * scipy.signal.windows' tapers, as get_window builds them: symmetric (for filter design) or periodic
 * (for spectral analysis, one point longer with the last dropped). Pure.
 */

import { besselI } from "./bessel-math";

export const WINDOW_NAMES = [
  "boxcar",
  "triang",
  "bartlett",
  "hann",
  "hamming",
  "blackman",
  "blackmanharris",
  "nuttall",
  "flattop",
  "cosine",
  "bohman",
  "parzen",
] as const;
type WindowName = (typeof WINDOW_NAMES)[number];

/** A named window, Kaiser's with its β (get_window reads a number as that β), or Tukey's with its α
 *  (only SPECTROGRAM's default, scipy's ("tukey_periodic", 0.25)). */
export type WindowChoice = WindowName | { kaiser: number } | { tukey: number };

/** numpy's linspace(start, stop, count): evenly spaced, the last point exactly stop. */
function linspace(start: number, stop: number, count: number): number[] {
  const step = (stop - start) / (count - 1);
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? stop : start + i * step));
}

/** Σ aₖ cos(k·φ) over φ from −π to π, as scipy's general_cosine. */
const cosineSum = (count: number, coefficients: readonly number[]): number[] =>
  linspace(-Math.PI, Math.PI, count).map((phi) => coefficients.reduce((sum, a, k) => sum + a * Math.cos(k * phi), 0));

function triangle(count: number): number[] {
  const half = Array.from({ length: Math.floor((count + 1) / 2) }, (_, i) => i + 1);
  if (count % 2 === 0) {
    const rising = half.map((n) => (2 * n - 1) / count);
    return [...rising, ...rising.toReversed()];
  }
  const rising = half.map((n) => (2 * n) / (count + 1));
  return [...rising, ...rising.slice(0, -1).toReversed()];
}

const bartlett = (count: number): number[] =>
  Array.from({ length: count }, (_, n) => (n <= (count - 1) / 2 ? (2 * n) / (count - 1) : 2 - (2 * n) / (count - 1)));

const cosine = (count: number): number[] => Array.from({ length: count }, (_, n) => Math.sin((Math.PI / count) * (n + 0.5)));

/** Positions about the centre, −(M−1)/2 … (M−1)/2, as bohman and parzen take them. */
const centred = (count: number): number[] => Array.from({ length: count }, (_, n) => Math.abs(n - (count - 1) / 2));

function bohman(count: number): number[] {
  const inner = linspace(-1, 1, count)
    .slice(1, -1)
    .map(Math.abs)
    .map((f) => (1 - f) * Math.cos(Math.PI * f) + Math.sin(Math.PI * f) / Math.PI);
  return [0, ...inner, 0];
}

const parzen = (count: number): number[] =>
  centred(count).map((n) => {
    const r = n / (count / 2);
    return n <= (count - 1) / 4 ? 1 - 6 * r ** 2 + 6 * r ** 3 : 2 * (1 - r) ** 3;
  });

/** Kaiser's window: I₀(β√(1 − ((n − α)/α)²)) / I₀(β), α = (M − 1)/2; null where I₀ fails. */
function kaiser(count: number, beta: number): number[] | null {
  const alpha = (count - 1) / 2;
  const level = besselI(beta, 0);
  const values = Array.from({ length: count }, (_, n) => besselI(beta * Math.sqrt(Math.max(0, 1 - ((n - alpha) / alpha) ** 2)), 0));
  if (level === null || values.some((value) => value === null)) return null;
  return values.map((value) => (value ?? 0) / level);
}

// The cosine sums scipy builds hann, hamming and the Blackman family from, a₀ first.
const WINDOWS: Record<WindowName, (count: number) => number[]> = {
  boxcar: (count) => Array.from({ length: count }, () => 1),
  triang: triangle,
  bartlett,
  hann: (count) => cosineSum(count, [0.5, 0.5]),
  hamming: (count) => cosineSum(count, [0.54, 0.46]),
  blackman: (count) => cosineSum(count, [0.42, 0.5, 0.08]),
  blackmanharris: (count) => cosineSum(count, [0.35875, 0.48829, 0.14128, 0.01168]),
  nuttall: (count) => cosineSum(count, [0.3635819, 0.4891775, 0.1365995, 0.0106411]),
  flattop: (count) => cosineSum(count, [0.21557895, 0.41663158, 0.277263158, 0.083578947, 0.006947368]),
  cosine,
  bohman,
  parzen,
};

/** Tukey's window as scipy builds it: cosine tapers over the first and last ⌊α(M − 1)/2⌋ + 1 points, flat
 *  between; all ones for α ≤ 0, hann for α ≥ 1. */
function tukey(count: number, alpha: number): number[] {
  if (alpha <= 0) return Array.from({ length: count }, () => 1);
  if (alpha >= 1) return WINDOWS.hann(count);
  const width = Math.floor((alpha * (count - 1)) / 2);
  return Array.from({ length: count }, (_, n) => {
    if (n <= width) return 0.5 * (1 + Math.cos(Math.PI * (-1 + (2 * n) / alpha / (count - 1))));
    if (n >= count - width - 1) return 0.5 * (1 + Math.cos(Math.PI * (-2 / alpha + 1 + (2 * n) / alpha / (count - 1))));
    return 1;
  });
}

function windowOfCount(choice: WindowChoice, count: number): number[] | null {
  if (typeof choice === "string") return WINDOWS[choice](count);
  return "kaiser" in choice ? kaiser(count, choice.kaiser) : tukey(count, choice.tukey);
}

/** get_window(choice, length, fftbins=!symmetric): length ≥ 1 (one point is 1); null when Kaiser's I₀ fails. */
export function windowValues(choice: WindowChoice, length: number, symmetric: boolean): number[] | null {
  if (length <= 1) return Array.from({ length }, () => 1);
  const values = windowOfCount(choice, symmetric ? length : length + 1);
  return values === null || symmetric ? values : values.slice(0, -1);
}
