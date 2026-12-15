/**
 * The discrete Fourier transform as numpy.fft.fft and numpy.fft.ifft answer it: Xₖ = Σ xⱼ·e^(−2πi·jk/n),
 * the inverse e^(+2πi·jk/n) divided by n. A power-of-two length by the iterative radix-2 transform, any
 * other by Bluestein's chirp-z method over a power of two. Pure.
 */

import { scaleExponent as largestExponent } from "./equilibration";
import { scaleExponent } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";

/** A complex series as its real and imaginary parts, of one length. */
export interface ComplexSeries {
  re: number[];
  im: number[];
}

/** The butterflies a transform has run, counted for a test that passes its own. */
export interface TransformWork {
  butterflies: number;
}

const isPowerOfTwo = (length: number): boolean => length > 0 && (length & (length - 1)) === 0;

/** The smallest power of two at or above `length`. */
const powerOfTwoAtLeast = (length: number): number => 2 ** Math.ceil(Math.log2(Math.max(length, 1)));

interface Turn {
  cos: number;
  sin: number;
}

const QUADRANTS = 4;

/** cos and sin of −2π·part/whole for whole numbers 0 ≤ part < whole, worked from the angle within its
 *  quadrant so that a quarter, a half and three quarters of a turn are exact (no 6e-17 for cos(π/2)). */
function turn(part: number, whole: number): Turn {
  const quadrant = Math.floor((QUADRANTS * part) / whole);
  const angle = ((Math.PI / 2) * (QUADRANTS * part - quadrant * whole)) / whole;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const turned: [number, number][] = [
    [cos, sin],
    [-sin, cos],
    [-cos, -sin],
    [sin, -cos],
  ];
  const [x, y] = turned[quadrant] ?? [cos, sin];
  return { cos: x + 0, sin: -y + 0 };
}

/** The index `index` with its `bits` low bits reversed. */
const reversedBits = (index: number, bits: number): number =>
  Array.from({ length: bits }).reduce<number>((reversed, _, bit) => (reversed << 1) | ((index >> bit) & 1), 0);

/** Puts each entry at its bit-reversed place, as the in-place transform expects. */
function bitReverse({ re, im }: ComplexSeries): void {
  const bits = Math.log2(re.length);
  re.forEach((_, index) => {
    const target = reversedBits(index, bits);
    if (target <= index) return;
    [re[index], re[target]] = [re[target] ?? 0, re[index] ?? 0];
    [im[index], im[target]] = [im[target] ?? 0, im[index] ?? 0];
  });
}

/** One butterfly: the pair at `top` and `top + half`, the lower one turned by the twiddle. */
function butterfly({ re, im }: ComplexSeries, top: number, half: number, twiddle: Turn): void {
  const bottom = top + half;
  const [bottomRe = 0, bottomIm = 0, topRe = 0, topIm = 0] = [re[bottom], im[bottom], re[top], im[top]];
  const turnedRe = bottomRe * twiddle.cos - bottomIm * twiddle.sin;
  const turnedIm = bottomRe * twiddle.sin + bottomIm * twiddle.cos;
  re[top] = topRe + turnedRe;
  im[top] = topIm + turnedIm;
  re[bottom] = topRe - turnedRe;
  im[bottom] = topIm - turnedIm;
}

/** The forward transform of a power-of-two length, in place; each twiddle worked out on its own, not by recurrence. */
function radix2(series: ComplexSeries, work: TransformWork): void {
  const length = series.re.length;
  bitReverse(series);
  const twiddles = Array.from({ length: length / 2 }, (_, k) => turn(k, length));
  // Each stage runs length/2 butterflies: number b is the (b mod half)-th of block ⌊b/half⌋.
  const butterflies = Array.from({ length: length / 2 }, (_, index) => index);
  Array.from({ length: Math.log2(length) }, (_, stage) => 2 << stage).forEach((size) => {
    const half = size / 2;
    const stride = length / size;
    butterflies.forEach((index) => {
      const k = index % half;
      work.butterflies += 1;
      butterfly(series, (index - k) * 2 + k, half, twiddles[k * stride] ?? { cos: 1, sin: 0 });
    });
  });
}

/** The chirp e^(−πi·k²/n) = e^(−2πi·(k² mod 2n)/2n) for k below n, so its angle stays accurate for large k. */
const chirp = (length: number): ComplexSeries => {
  const turns = Array.from({ length }, (_, k) => turn((k * k) % (2 * length), 2 * length));
  return { re: turns.map((each) => each.cos), im: turns.map((each) => each.sin) };
};

const zeros = (length: number): number[] => Array.from({ length }, () => 0);

/** The forward transform of a power-of-two length, as a new series. */
function radix2Copy(series: ComplexSeries, work: TransformWork): ComplexSeries {
  const copy = { re: [...series.re], im: [...series.im] };
  radix2(copy, work);
  return copy;
}

/** The pointwise product of two series of one length; `conjugateRight` uses the right one's conjugate. */
const times = (left: ComplexSeries, right: ComplexSeries, conjugateRight = false): ComplexSeries => {
  const sign = conjugateRight ? -1 : 1;
  return {
    re: left.re.map((value, k) => value * (right.re[k] ?? 0) - (left.im[k] ?? 0) * sign * (right.im[k] ?? 0)),
    im: left.re.map((value, k) => value * sign * (right.im[k] ?? 0) + (left.im[k] ?? 0) * (right.re[k] ?? 0)),
  };
};

/** The conjugated chirp laid out circularly over `size`, for k and −k, as Bluestein's convolution needs. */
function wrappedChirp(chirps: ComplexSeries, size: number): ComplexSeries {
  const wrapped = { re: zeros(size), im: zeros(size) };
  chirps.re.forEach((re, k) => {
    const im = -(chirps.im[k] ?? 0);
    [k, (size - k) % size].forEach((place) => {
      wrapped.re[place] = re;
      wrapped.im[place] = im;
    });
  });
  return wrapped;
}

/** The forward transform of any length by Bluestein's method: jk = (j² + k² − (k − j)²)/2 turns it into
 *  a convolution with the chirp, worked by radix-2 transforms of a power of two at or above 2n − 1. */
function bluestein(series: ComplexSeries, work: TransformWork): ComplexSeries {
  const length = series.re.length;
  const size = powerOfTwoAtLeast(2 * length - 1);
  const chirps = chirp(length);
  const weighted = times(series, chirps);
  const padded = { re: [...weighted.re, ...zeros(size - length)], im: [...weighted.im, ...zeros(size - length)] };
  const product = times(radix2Copy(padded, work), radix2Copy(wrappedChirp(chirps, size), work));
  // The inverse of a power-of-two transform: conjugate, transform, conjugate, divide by the size.
  const convolved = radix2Copy({ re: product.re, im: product.im.map((value) => -value) }, work);
  const head = { re: convolved.re.slice(0, length).map((value) => value / size), im: convolved.im.slice(0, length).map((value) => -value / size) };
  return times(head, chirps);
}

const forward = (series: ComplexSeries, work: TransformWork): ComplexSeries =>
  isPowerOfTwo(series.re.length) ? radix2Copy(series, work) : bluestein(series, work);

/** The series with each part at or below n·ε times its largest part made 0: below the transform's own
 *  rounding, so `IFFT(FFT(x))` of a real x answers real numbers rather than x ± 1e-16i. Adding 0 turns a
 *  -0 into 0. */
function withoutRounding({ re, im }: ComplexSeries): ComplexSeries {
  const largest = [...re, ...im].reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  // A part past the largest number leaves the floor at 0, so the overflow stays to be seen.
  const floor = Number.isFinite(largest) ? re.length * Number.EPSILON * largest : 0;
  const cleaned = (value: number): number => (Math.abs(value) <= floor ? 0 : value + 0);
  return { re: re.map(cleaned), im: im.map(cleaned) };
}

/** The inverse by the conjugate trick: conjugate, transform forward, conjugate and divide by n. */
function inverseOf(series: ComplexSeries, work: TransformWork): ComplexSeries {
  const length = series.re.length;
  const turned = forward({ re: series.re, im: series.im.map((value) => -value) }, work);
  return { re: turned.re.map((value) => value / length), im: turned.im.map((value) => -value / length) };
}

const shiftedSeries = ({ re, im }: ComplexSeries, exponent: number): ComplexSeries => ({
  re: re.map((value) => timesPowerOfTwo(value, exponent)),
  im: im.map((value) => timesPowerOfTwo(value, exponent)),
});

/** numpy.fft.fft, or with `inverse` numpy.fft.ifft; see withoutRounding. A series far from 1 is worked
 *  brought near it by a power of two (exact, and the transform is linear), so subnormal parts keep
 *  their digits through the chirps and twiddles. */
export const fourierTransform = (series: ComplexSeries, inverse: boolean, work: TransformWork = { butterflies: 0 }): ComplexSeries =>
  nearOne(series, (scaled) => withoutRounding(inverse ? inverseOf(scaled, work) : forward(scaled, work)));

/** numpy.fft.fft with every part as the butterflies leave it: no part below the rounding is made 0, so a
 *  small part that is exact keeps its sign and its angle. A tiny series is worked multiplied up by a power of
 *  two, exactly, so subnormal parts keep their digits through Bluestein's chirps. A bin whose sums overflow is
 *  taken from the series worked again divided down, or is NaN where it overflows there too; `reworked` marks
 *  those bins, whose sums overflow in numpy as well. */
export function unroundedFourierTransform(series: ComplexSeries, work: TransformWork = { butterflies: 0 }): ReworkedTransform {
  const lift = Math.min(0, largestExponent([...series.re, ...series.im]));
  const direct = shiftedThrough(series, lift, (scaled) => forward(scaled, work));
  const reworked = direct.re.map((re, k) => !(Number.isFinite(re) && Number.isFinite(direct.im[k])));
  if (isFiniteSeries(direct) || !isFiniteSeries(series)) return { ...direct, reworked: reworked.map(() => false) };
  const lowered = shiftedThrough(series, overflowExponent(series), (scaled) => forward(scaled, work));
  return { ...finiteBinsFrom([direct, lowered]), reworked };
}

/** A transform with, for each bin, whether it was worked again because its direct sums overflow. */
export interface ReworkedTransform extends ComplexSeries {
  reworked: boolean[];
}

const isFiniteSeries = ({ re, im }: ComplexSeries): boolean => re.every(Number.isFinite) && im.every(Number.isFinite);

/** Each bin from the first transform where both its parts are finite, else NaN. */
function finiteBinsFrom(transforms: readonly ComplexSeries[]): ComplexSeries {
  const length = transforms[0]?.re.length ?? 0;
  const bins = Array.from({ length }, (_, k) => {
    const finite = transforms.find(({ re, im }) => Number.isFinite(re[k]) && Number.isFinite(im[k]));
    return finite === undefined ? { re: Number.NaN, im: Number.NaN } : { re: finite.re[k] ?? 0, im: finite.im[k] ?? 0 };
  });
  return { re: bins.map((bin) => bin.re), im: bins.map((bin) => bin.im) };
}

const nearOne = (series: ComplexSeries, transform: (scaled: ComplexSeries) => ComplexSeries): ComplexSeries =>
  shiftedThrough(series, scaleExponent([...series.re, ...series.im]), transform);

function shiftedThrough(series: ComplexSeries, exponent: number, transform: (scaled: ComplexSeries) => ComplexSeries): ComplexSeries {
  return shiftedSeries(transform(shiftedSeries(series, -exponent)), exponent);
}

const LARGEST_EXPONENT = 1023;
/** Bluestein convolves over m < 2n points, so a sum can reach about n·m² times the largest part. */
const GROWTH_POWERS_OF_TWICE_LENGTH = 3;

/** A power of two keeping every sum of the transform finite, with room to spare for Bluestein's growth. */
function overflowExponent(series: ComplexSeries): number {
  const growth = GROWTH_POWERS_OF_TWICE_LENGTH * Math.ceil(Math.log2(2 * Math.max(series.re.length, 1)));
  return Math.max(0, largestExponent([...series.re, ...series.im]) - (LARGEST_EXPONENT - growth - 1));
}
