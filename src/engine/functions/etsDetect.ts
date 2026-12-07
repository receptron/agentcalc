/**
 * The season's length FORECAST.ETS detects, as Excel detects it: the series detrended by least squares and
 * standardised; a tapered periodogram of the residuals gives a short-period candidate, a periodogram of the
 * standardised series proposes longer ones, each scored by the autocorrelation's shape around its lag, and an
 * amplitude comparison settles it when both are short. Ported from formulon's `src/eval/ets_detect.cpp`
 * (Apache-2.0, https://github.com/libraz/formulon); every arithmetic step is kept in its order, with Math.sin
 * and Math.cos in place of formulon's own sine and cosine.
 */

import { compareBits, divZero, topBitsZero, toUint32 } from "./etsBits";
import { mul, roundAway } from "./etsHoltWinters";

const PI = Math.PI;
const TWO_PI = 2 * Math.PI;
const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;
const UINT32_RANGE = 4294967296;
const MAX_DETECT_LENGTH = 175680;
const WINDOWED_LENGTH = 2049;
const MAX_DETECTED_PERIOD = 8785;
const TAPER_FRACTION = 0.1;
const POWER_SCALE = 0.875;
const CENTRING_THRESHOLD = 3e-7;
const PERIOD_BIAS = 3e-7;
const MIN_PEAK_ACF = 0.45;
const STRONG_PEAK_RATIO = 4;
const SELECTION_RATIO = 2;
const PEAK_SIGMA = 2.5;
const MIN_REPEATS = 2.5;
const SHORT_SPAN = 5;
const LAG_FLOOR = 3;
const NARROW_LAG_LOW = 3;
const NARROW_LAG_HIGH = 5;
const DOUBLED_LAG_LOW = 6;
const DOUBLED_LAG_HIGH = 11;
const MIN_LONG_PERIOD = 4;
const CANDIDATE_CAP = 3;
const SELECTION_RUN = 8;
const BROAD_STEPS = 100;

/** -v, but a value whose top 16 bits are zero stays as it is. */
const flipSign = (value: number): number => (topBitsZero(value) ? value : -value);
const signOf = (value: number): number => compareBits(value, 0);
const at = (values: readonly number[], index: number): number => values[index] ?? 0;
const range = (from: number, to: number, step = 1): number[] =>
  Array.from({ length: Math.max(Math.ceil((to - from) / step), 0) }, (_, index) => from + index * step);

/** The least-squares line through (xs, ys) over [start, end): [slope, intercept]. */
function regress(xs: readonly number[], ys: readonly number[], start: number, end: number): [number, number] {
  const sums = range(start, end).reduce(
    (total, index) => {
      const [x, y] = [at(xs, index), at(ys, index)];
      return { sx: x + total.sx, sxx: mul(x, x) + total.sxx, sy: total.sy + y, sxy: mul(x, y) + total.sxy };
    },
    { sx: 0, sxx: 0, sy: 0, sxy: 0 },
  );
  const count = end - start;
  const slope = divZero(mul(count, sums.sxy) - mul(sums.sx, sums.sy), mul(count, sums.sxx) - mul(sums.sx, sums.sx));
  return [slope, divZero(sums.sy, count) - divZero(mul(slope, sums.sx), count)];
}

interface Complex {
  re: number;
  im: number;
}

/** The bit-reversal permutation of the interleaved buffer, in place. */
function bitReverse(data: number[], count: number): void {
  const cursor = { j: 1 };
  range(1, 2 * count, 2).forEach((index) => {
    if (index < cursor.j) {
      [data[cursor.j], data[index]] = [at(data, index), at(data, cursor.j)];
      [data[cursor.j + 1], data[index + 1]] = [at(data, index + 1), at(data, cursor.j + 1)];
    }
    const stride = { m: count };
    while (stride.m >= 2 && cursor.j > stride.m) {
      cursor.j -= stride.m;
      stride.m >>= 1;
    }
    cursor.j += stride.m;
  });
}

/** One Danielson-Lanczos pass of span `mmax` over the interleaved buffer, in place. */
function butterflyPass(data: number[], n2: number, mmax: number, inverse: boolean): void {
  const angle = divZero(TWO_PI, mmax);
  const theta = inverse ? flipSign(angle) : angle;
  const wpi = Math.sin(theta);
  const half = Math.sin(mul(theta, 0.5));
  const wpr = mul(mul(half, half), -2);
  const istep = 2 * mmax;
  const w = { re: 1, im: 0 };
  range(1, mmax, 2).forEach((m) => {
    for (let index = m; index <= n2; index += istep) {
      const jj = index + mmax;
      const tempr = mul(w.re, at(data, jj)) - mul(w.im, at(data, jj + 1));
      const tempi = mul(w.re, at(data, jj + 1)) + mul(w.im, at(data, jj));
      data[jj] = at(data, index) - tempr;
      data[jj + 1] = at(data, index + 1) - tempi;
      data[index] = at(data, index) + tempr;
      data[index + 1] = at(data, index + 1) + tempi;
    }
    const previousRe = w.re;
    w.re = mul(wpr, w.re) - mul(wpi, w.im) + w.re;
    w.im = mul(wpr, w.im) + mul(wpi, previousRe) + w.im;
  });
}

/** The radix-2 transform of a real input of power-of-two length, conjugated. */
function fftPow2(input: readonly number[], count: number, inverse: boolean): Complex[] {
  const data = Array.from({ length: 2 * count + 2 }, () => 0);
  range(0, count).forEach((index) => (data[1 + 2 * index] = at(input, index)));
  const n2 = 2 * count;
  bitReverse(data, count);
  for (let mmax = 2; ; mmax *= 2) {
    butterflyPass(data, n2, mmax, inverse);
    if (!(2 * mmax < n2)) break;
  }
  return range(0, count).map((index) => ({ re: at(data, 1 + 2 * index), im: flipSign(at(data, 2 + 2 * index)) }));
}

/** The direct transform of a length that is not a power of two, its twiddles built by adding the angle step. */
function dftDirect(input: readonly number[], count: number): Complex[] {
  const step = divZero(TWO_PI, count);
  const angle = { value: 0 };
  const twiddles = range(0, count).map(() => {
    const twiddle = { re: Math.cos(angle.value), im: flipSign(Math.sin(angle.value)) };
    angle.value = angle.value + step;
    return twiddle;
  });
  return range(0, count).map((frequency) =>
    range(0, count).reduce(
      (sum, index) => {
        const twiddle = twiddles[(frequency * index) % count] ?? { re: 0, im: 0 };
        return { re: sum.re + mul(twiddle.re, at(input, index)), im: sum.im + mul(twiddle.im, at(input, index)) };
      },
      { re: 0, im: 0 },
    ),
  );
}

const isPowerOfTwo = (count: number): boolean => (count & (count - 1)) === 0;

const transform = (input: readonly number[], count: number, inverse: boolean): Complex[] =>
  isPowerOfTwo(count) ? fftPow2(input, count, inverse) : dftDirect(input, count);

/** The autocorrelation's transform length: a power of two above 2n. */
function acfLength(n: number): number {
  if (isPowerOfTwo(n)) return 2 * n;
  const state = { p: 1, m: n };
  while (state.m > 3) {
    state.p <<= 1;
    state.m >>= 1;
  }
  return state.p << 3;
}

interface Periodogram {
  freq: number[];
  power: number[];
  mean: number;
  sd: number;
}

/** The series less its least-squares line over centred indices, tapered at each end. */
function taperedResiduals(values: readonly number[]): number[] {
  const n = values.length;
  const half = (n + 1) >> 1;
  const centre = (index: number): number => 1 - half + index;
  const sums = values.reduce((total, value, index) => ({ s: total.s + value, sxy: mul(value, centre(index)) + total.sxy }), { s: 0, sxy: 0 });
  const mean = divZero(sums.s, n);
  const slope = divZero(sums.sxy, divZero(2 * n * ((n * n - 1) % UINT32_RANGE), 24));
  const residuals = values.map((value, index) => flipSign(mul(centre(index), slope) + mean) + value);
  const taper = toUint32(mul(n, TAPER_FRACTION));
  const twoM = mul(taper, 2);
  range(0, taper).forEach((index) => {
    const weight = mul(flipSign(Math.cos(divZero(mul(2 * index + 1, PI), twoM))) + 1, 0.5);
    residuals[index] = mul(weight, at(residuals, index));
    residuals[n - 1 - index] = mul(weight, at(residuals, n - 1 - index));
  });
  return residuals;
}

function periodogramOf(values: readonly number[]): Periodogram {
  const n = values.length;
  const spectrum = transform(taperedResiduals(values), n, false);
  const scale = mul(n, POWER_SCALE);
  const bins = n >> 1;
  const result: Periodogram = { freq: [], power: [], mean: 0, sd: 0 };
  const sums = range(0, bins).reduce(
    (total, index) => {
      const term = spectrum[index + 1] ?? { re: 0, im: 0 };
      const power = divZero(mul(term.im, term.im) + mul(term.re, term.re), scale);
      result.freq.push(divZero(index + 1, n));
      result.power.push(power);
      return { sum: power + total.sum, sum2: mul(power, power) + total.sum2 };
    },
    { sum: 0, sum2: 0 },
  );
  if (n >= 2) result.mean = divZero(sums.sum, bins);
  if (n >= 4) {
    const variance = divZero(sums.sum2, bins - 1) - mul(result.mean, result.mean);
    result.sd = variance >= 0 ? Math.sqrt(variance) : 0;
  }
  return result;
}

/** The circular autocorrelation of `buffer` (length `length`), its first `n` lags. */
function correlated(buffer: readonly number[], length: number, n: number): number[] {
  const spectrum = transform(buffer, length, false);
  const power = spectrum.map((term) => mul(term.re, term.re) + mul(term.im, term.im));
  return transform(power, length, true)
    .slice(0, n)
    .map((term) => term.re);
}

/** The autocorrelation of the standardised series, normalised by the overlap at each lag. */
function autocorrelation(standardised: readonly number[]): number[] {
  const n = standardised.length;
  const length = acfLength(n);
  const mean = divZero(
    standardised.reduce((total, value) => value + total, 0),
    n,
  );
  const centred = compareBits(mean, CENTRING_THRESHOLD) === 1;
  const buffer = range(0, length).map((index) => (index < n ? (centred ? at(standardised, index) - mean : at(standardised, index)) : 0));
  const raw = correlated(buffer, length, n);
  const overlap = correlated(
    range(0, length).map((index) => (index < n ? 1 : 0)),
    length,
    n,
  );
  const base = divZero(divZero(at(raw, 0), at(overlap, 0)), n);
  return range(0, n).map((lag) => (lag === 0 ? 1 : divZero(divZero(divZero(at(raw, lag), n), at(overlap, lag)), base)));
}

interface Powered {
  period: number;
  power: number;
}

/** Descending by power: a selection sort up to eight items (its order of ties differs), a stable sort above. */
function byPowerDescending<T extends Powered>(items: readonly T[]): T[] {
  if (items.length > SELECTION_RUN) return items.toSorted((left, right) => (left.power > right.power ? -1 : right.power > left.power ? 1 : 0));
  const sorted = [...items];
  range(1, sorted.length)
    .toReversed()
    .forEach((hi) => {
      const smallest = range(1, hi + 1).reduce((found, index) => (compareBits(sorted[found]?.power ?? 0, sorted[index]?.power ?? 0) === 1 ? index : found), 0);
      if (smallest !== hi) [sorted[smallest], sorted[hi]] = [sorted[hi] ?? sorted[smallest], sorted[smallest] ?? sorted[hi]];
    });
  return sorted.filter((item): item is T => item !== undefined);
}

interface LagRange {
  period: number;
  lo: number;
  hi: number;
}

interface Peak extends Powered {
  acf: number;
}

/** The detector's state over one series. */
interface Detector {
  values: readonly number[];
  n: number;
  residual: Periodogram;
  standardised: Periodogram;
  acf: number[];
}

const acfAt = (detector: Detector, lag: number): number => (lag >= 0 && lag < detector.acf.length ? at(detector.acf, lag) : 0);

function detectorOf(values: readonly number[]): Detector {
  const n = values.length;
  const [slope, intercept] = regress(range(1, n + 1), values, 0, n);
  const residuals = values.map((value, index) => flipSign(mul(index + 1, slope) + intercept) + value);
  const sums = residuals.reduce((total, value) => ({ s: value + total.s, s2: mul(value, value) + total.s2 }), { s: 0, s2: 0 });
  const mean = divZero(sums.s, n);
  const variance = divZero(sums.s2, n - 1) - mul(mean, mean);
  const sd = variance >= 0 ? Math.sqrt(variance) : 0;
  const standardised = signOf(sd) !== 0 ? residuals.map((value) => divZero(value - mean, sd)) : [...residuals];
  return { values, n, residual: periodogramOf(residuals), standardised: periodogramOf(standardised), acf: autocorrelation(standardised) };
}

const periodAt = (frequency: number, bias: number): number => toUint32(roundAway(divZero(1, frequency) - bias));

/** The short-period candidate from the residual periodogram (1 for none), and its power. */
function shortStage(detector: Detector): { period: number; power: number } {
  const { n, residual } = detector;
  if (n < 4) return { period: 1, power: 0 };
  const cap = 2 * n < 25 ? Math.floor((2 * n) / 5) : SHORT_SPAN;
  const { power, freq } = residual;
  const top = { best: at(power, 0), second: at(power, 1), period: periodAt(at(freq, 0), 0) };
  if (compareBits(at(power, 1), top.best) === 1) Object.assign(top, { second: top.best, best: at(power, 1), period: periodAt(at(freq, 1), PERIOD_BIAS) });
  range(2, n >> 1).forEach((index) => {
    const value = at(power, index);
    if (compareBits(value, top.best) === 1) Object.assign(top, { second: top.best, best: value, period: periodAt(at(freq, index), PERIOD_BIAS) });
    else if (compareBits(value, top.second) === 1) top.second = value;
  });
  return { period: shortAccepted(detector, top, cap) ? top.period : 1, power: top.best };
}

function shortAccepted(detector: Detector, top: { best: number; second: number; period: number }, cap: number): boolean {
  const { n, residual } = detector;
  if (top.period >= 2 && top.period <= cap) {
    const ratio = signOf(top.second) !== 0 ? divZero(top.best, top.second) : 0;
    return compareBits(ratio, 2 - divZero(3, n)) === 1 && compareBits(top.best, residual.mean) === 1;
  }
  return compareBits(top.best, mul(PEAK_SIGMA, residual.sd) + residual.mean) === 1 && top.period * MIN_REPEATS <= n;
}

/** Whether the periodogram peaks sharply at bin `index` (over four times both neighbours, or both are zero). */
function isStrongPeak(power: readonly number[], index: number): boolean {
  const [value, previous, next] = [at(power, index), at(power, index - 1), at(power, index + 1)];
  if (signOf(previous) !== 0 && signOf(next) !== 0) {
    return compareBits(divZero(value, previous), STRONG_PEAK_RATIO) === 1 && compareBits(divZero(value, next), STRONG_PEAK_RATIO) === 1;
  }
  return signOf(previous) === 0 && signOf(next) === 0;
}

/** The long-period candidates: the three strongest periodogram bins above the mean, then any sharp peak. */
function candidates(detector: Detector): Powered[] {
  const { n, standardised } = detector;
  const bins = n >> 1;
  const found = range(0, bins).reduce<{ all: Powered[]; strong: Powered[] }>(
    (lists, index) => {
      const power = at(standardised.power, index);
      if (compareBits(power, standardised.mean) !== 1) return lists;
      const period = toUint32(roundAway(divZero(1, at(standardised.freq, index))));
      if (period < MIN_LONG_PERIOD || n <= 2 * period) return lists;
      lists.all.push({ period, power });
      if (index !== 0 && index !== bins - 1 && isStrongPeak(standardised.power, index)) lists.strong.push({ period, power });
      return lists;
    },
    { all: [], strong: [] },
  );
  const strongest = byPowerDescending(found.all).slice(0, CANDIDATE_CAP);
  found.strong.forEach((peak) => {
    if (!strongest.some((candidate) => candidate.period === peak.period)) strongest.push(peak);
  });
  return strongest;
}

/** The lags around a candidate's period worth scoring. */
function lagRange(detector: Detector, candidate: Powered): LagRange {
  const { n } = detector;
  const repeats = divZero(n, candidate.period);
  const lo = toUint32(roundAway(divZero(n, repeats + 1) - 1));
  const hi = toUint32(roundAway(divZero(n, repeats - 1) + 1));
  const lo2 = lo < 4 ? LAG_FLOOR : lo;
  const hi2 = hi < 3 && lo < 4 ? SHORT_SPAN : hi;
  return { period: candidate.period, lo: lo2, hi: hi2 > n ? lo2 : hi2 };
}

/** A short-lag peak: the autocorrelation rises into lag `lag` and falls away after it. */
function narrowPeak(detector: Detector, lag: number, reported: number): Peak | null {
  const width = lag === 5 ? 4 : 2;
  const xs = range(lag - width, lag + width + 1);
  const ys = xs.map((x) => acfAt(detector, x));
  const [rising] = regress(xs, ys, 0, width + 1);
  const [falling] = regress(xs, ys, width + 1, xs.length);
  return signOf(rising) === 1 && signOf(falling) === -1 ? { period: reported, power: 0, acf: acfAt(detector, reported) } : null;
}

/** The autocorrelation over the lag range, less the line through the lags flanking it. */
function flankDetrended(detector: Detector, lags: LagRange): { xs: number[]; ys: number[] } {
  const before = [-3, -2, -1].map((offset) => lags.lo + offset).filter((lag) => lag + 1 >= 3);
  const after = [-1, 0, 1].map((offset) => lags.hi + offset).filter((lag) => lag + 1 <= detector.n);
  const flanks = [...before, ...after];
  const [slope, intercept] = regress(
    flanks.map((lag) => lag + 1),
    flanks.map((lag) => acfAt(detector, lag)),
    0,
    flanks.length,
  );
  const xs = range(lags.lo, lags.hi + 1);
  return { xs, ys: xs.map((lag) => flipSign(mul(lag, slope) + intercept) + acfAt(detector, lag)) };
}

/** The mean squared distance of points [start, end) from a line. */
function meanSquaredResidual(xs: readonly number[], ys: readonly number[], line: [number, number], start: number, end: number): number {
  const total = range(start, end).reduce((sum, index) => {
    const residual = flipSign(mul(at(xs, index), line[0]) + line[1]) + at(ys, index);
    return mul(residual, residual) + sum;
  }, 0);
  return divZero(total, end - start);
}

/** A broad peak: the best two-piece line over the range rises, then falls. */
function broadPeak(detector: Detector, lags: LagRange, reported: number): Peak | null {
  const span = lags.hi - lags.lo;
  const count = span + 1;
  const { xs, ys } = flankDetrended(detector, lags);
  const step = toUint32(Math.ceil(divZero(span - 3, BROAD_STEPS)));
  const last = span - 1;
  if (last < 3) return null;
  const best = { total: INT32_MAX, found: false };
  range(2, last, step).forEach((split) => {
    const left = regress(xs, ys, 0, split + 1);
    const right = regress(xs, ys, split, count);
    const total = meanSquaredResidual(xs, ys, left, 0, split + 1) + meanSquaredResidual(xs, ys, right, split, count);
    if (compareBits(total, best.total) === -1) Object.assign(best, { total, found: signOf(left[0]) === 1 && signOf(right[0]) === -1 });
  });
  return best.found ? { period: reported, power: 0, acf: acfAt(detector, reported) } : null;
}

/** Scores one lag range; `doubled` marks the retry at twice the period. */
function score(detector: Detector, lags: LagRange, doubled: boolean): Peak | null {
  const best = range(lags.lo, lags.hi + 1).reduce(
    (found, lag) => {
      const value = acfAt(detector, lag);
      return compareBits(value, found.value) === 1 ? { lag, value } : found;
    },
    { lag: 0, value: INT32_MIN },
  );
  const reported = doubled ? toUint32(Math.floor(divZero(best.lag, 2))) : best.lag;
  if (reported * MIN_REPEATS > detector.n) return null;
  if (best.lag === lags.lo || best.lag === lags.hi) return null;
  const narrow = (best.lag >= NARROW_LAG_LOW && best.lag <= NARROW_LAG_HIGH) || (doubled && best.lag >= DOUBLED_LAG_LOW && best.lag <= DOUBLED_LAG_HIGH);
  if (narrow) return narrowPeak(detector, best.lag, reported);
  return lags.hi - lags.lo + 1 < 5 ? null : broadPeak(detector, lags, reported);
}

/** The peak a candidate's lags give, at its period or retried at twice it; null for none. */
function candidatePeak(detector: Detector, candidate: Powered): Peak | null {
  const lags = lagRange(detector, candidate);
  const half = toUint32(Math.floor(divZero(lags.period, 2)));
  const narrowed = half < lags.hi ? { ...lags, lo: Math.max(lags.lo, half) } : lags;
  const first = score(detector, narrowed, false);
  if (first) return first;
  if (2 * narrowed.hi >= detector.n) return null;
  return score(detector, { period: 2 * narrowed.period, lo: 2 * narrowed.lo, hi: 2 * narrowed.hi }, true);
}

/** The scored peaks of every candidate, one per period (the higher autocorrelation kept). */
function scoredPeaks(detector: Detector): Peak[] {
  return candidates(detector).reduce<Peak[]>((scored, candidate) => {
    const peak = candidatePeak(detector, candidate);
    if (!peak || peak.acf < MIN_PEAK_ACF) return scored;
    const known = scored.find((entry) => entry.period === peak.period);
    if (!known) scored.push(peak);
    else if (peak.acf > known.acf) known.acf = peak.acf;
    return scored;
  }, []);
}

/** The long-period answer (1 for none), the short candidate joining the pool when it is from 2 to 5. */
function longStage(detector: Detector, short: { period: number; power: number }): number {
  const scored = scoredPeaks(detector);
  if (scored.length === 0) return 1;
  if (scored.length === 1) return scored[0]?.period ?? 1;
  const pool = scored.map(({ period, power, acf }) => ({ period, power, acf }));
  if (short.period >= 2 && short.period <= SHORT_SPAN) {
    const entry = { period: short.period, power: short.power, acf: acfAt(detector, short.period) };
    const known = pool.find((peak) => peak.period === short.period);
    if (!known) pool.push(entry);
    else {
      if (compareBits(known.power, entry.power) !== 1) known.power = entry.power;
      if (compareBits(known.acf, entry.acf) !== 1) known.acf = entry.acf;
    }
  }
  return pick(byPowerDescending(pool));
}

/** Among the leading pool (until power halves), the period of the highest autocorrelation, the later on a tie. */
function pick(pool: readonly Peak[]): number {
  const count = pool.length;
  const drop = range(0, count - 1).find((index) => compareBits(divZero(pool[index]?.power ?? 0, pool[index + 1]?.power ?? 0), SELECTION_RATIO) === 1);
  const reach = drop ?? count;
  const top = reach < count ? reach : count - 1;
  return range(0, top + 1)
    .toReversed()
    .reduce(
      (best, index) => {
        const peak = pool[index];
        return peak && compareBits(peak.acf, best.acf) === 1 ? { period: peak.period, acf: peak.acf } : best;
      },
      { period: 1, acf: INT32_MIN },
    ).period;
}

/** The amplitude of the series' last whole cycles of `period`. */
function amplitude(values: readonly number[], period: number): number {
  const n = values.length;
  const length = toUint32(Math.floor(divZero(n, period))) * period;
  const sums = range(n - length, n).reduce(
    (total, index, offset) => {
      const angle = divZero(flipSign(mul(mul(offset, PI), 2)), period);
      return { c: mul(Math.cos(angle), at(values, index)) + total.c, s: mul(Math.sin(angle), at(values, index)) + total.s };
    },
    { c: 0, s: 0 },
  );
  return divZero(Math.sqrt(mul(sums.s, sums.s) + mul(sums.c, sums.c)), length);
}

/** The answer when both stages report a short period: the one of larger amplitude. */
function arbitrate(values: readonly number[], longPeriod: number, shortPeriod: number): number {
  if (longPeriod === 1) return shortPeriod;
  if (shortPeriod === 1 || longPeriod > SHORT_SPAN) return longPeriod;
  if (values.length < 2 * shortPeriod) return longPeriod;
  const [longAmplitude, shortAmplitude] = [amplitude(values, longPeriod), amplitude(values, shortPeriod)];
  if (compareBits(longAmplitude, INT32_MIN) !== 1) return compareBits(shortAmplitude, INT32_MIN) === 1 ? shortPeriod : longPeriod;
  return compareBits(shortAmplitude, longAmplitude) === 1 ? shortPeriod : longPeriod;
}

function largestPowerOfTwoUpTo(limit: number): number {
  const power = { value: 1 };
  while (power.value * 2 <= limit) power.value *= 2;
  return power.value;
}

/** The season's length detected in `values` (the last 2^k of them from 2049 on), 0 when there is none. */
export function detectedSeasonality(values: readonly number[]): number {
  const capped = Math.min(values.length, MAX_DETECT_LENGTH);
  const n = capped >= WINDOWED_LENGTH ? largestPowerOfTwoUpTo(capped) : capped;
  if (n < 2) return 0;
  const window = values.slice(values.length - n);
  const detector = detectorOf(window);
  const short = shortStage(detector);
  const period = arbitrate(window, longStage(detector, short), short.period);
  return period >= MAX_DETECTED_PERIOD || period <= 1 ? 0 : period;
}
