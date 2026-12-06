/**
 * FORECAST.ETS's timeline step: picked from a histogram of the gaps between times, and on a date timeline
 * classed as a calendar step (months, quarters, half-years, years) when the gaps say so. Ported from
 * `detect_step` in formulon's `src/eval/ets_grid.cpp` (Apache-2.0, https://github.com/libraz/formulon);
 * every arithmetic step is kept in its order.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { mul, roundAway } from "./etsHoltWinters";
import { compareBits, divZero, signBitSet, topBitsZero, toUint32 } from "./etsBits";
import { isDateSerial } from "./etsCalendar";

const DBL_MAX = Number.MAX_VALUE;
const STEP_TOLERANCE = 1e-5;
const MIN_WINDOW_PERCENT = 50;
const MAX_HISTOGRAM_BINS = 3000;
const MAX_REFINE_PASSES = 11;
const SAME_STEP_TOLERANCE = 3e-7;
const REFINE_BIN_LIMIT = 2900;
const REFINE_COARSE_LIMIT = 48000;
const DAYS_PER_YEAR = 365;
const MAX_YEARS = 100;
const MONTHS_PER_YEAR = 12;
const PERCENT = 100;

/** The gaps between consecutive times so far. */
export interface StepStats {
  min: number;
  max: number;
  /** Gaps of zero or below (duplicates, and negative gaps when `needsSort`). */
  nonpositive: number;
  needsSort: boolean;
}

export const emptyStepStats = (): StepStats => ({ min: DBL_MAX, max: 0, nonpositive: 0, needsSort: false });

export function addStep(stats: StepStats, gap: number): void {
  if (compareBits(gap, stats.min) === -1) {
    if (topBitsZero(gap)) stats.nonpositive += 1;
    else if (Number.isFinite(gap) && signBitSet(gap)) {
      stats.nonpositive += 1;
      stats.needsSort = true;
    } else if (Number.isFinite(gap)) stats.min = gap;
  }
  if (compareBits(gap, stats.max) === 1) stats.max = gap;
}

/** The grid a timeline makes: its step, whether it holds dates, months per step on a calendar grid (else 0),
 *  how many gaps the chosen step covers, and the last node's time. */
export interface Timeline {
  step: number;
  isDate: boolean;
  months: number;
  count: number;
  last: number;
}

/** Whether [a, b] and [lo, hi] intersect. */
function rangesOverlap(a: number, b: number, lo: number, hi: number): boolean {
  const side = (value: number): number => {
    if (compareBits(value, a) === -1) return -1;
    return compareBits(value, b) === 1 ? 1 : 0;
  };
  const [lowSide, highSide] = [side(lo), side(hi)];
  return lowSide !== highSide || lowSide === 0;
}

interface Histogram {
  counts: number[];
  reps: number[];
  same: number[];
  nbins: number;
  zeros: number;
  low: number;
  bw: number;
}

/** How many gaps fall in the bins meeting [lo, hi]. */
function countIn(histogram: Histogram, lo: number, hi: number): number {
  const { low, bw, counts, nbins } = histogram;
  const index = (value: number): number => {
    const quotient = divZero(value - low, bw);
    return !topBitsZero(quotient) && Number.isFinite(quotient) && signBitSet(quotient) ? -1 : toUint32(quotient);
  };
  const [i0, i1] = [index(lo), index(hi)];
  const start = i1 < 0 ? i0 : Math.max(i0, 0);
  const last = start < nbins && i1 >= nbins ? nbins - 1 : i1;
  const first = Math.max(start, 0);
  if (first > last || first >= nbins) return 0;
  return counts.slice(first, Math.min(last, nbins - 1) + 1).reduce((sum, count) => sum + count, 0);
}

/** A step of about k years (2 to 100). */
function multiyearMonths(lo: number, hi: number): number {
  const years = toUint32(roundAway(divZero(lo, DAYS_PER_YEAR)));
  if (years < 2 || years > MAX_YEARS) return 0;
  const nominal = years * DAYS_PER_YEAR + (years >> 2);
  const tolerance = 2 + (31 - Math.clz32(years));
  return rangesOverlap(lo, hi, nominal - tolerance, nominal + tolerance) ? MONTHS_PER_YEAR * years : 0;
}

/** Months per step of a constant date step `step` over `m` gaps (0 when it is not a calendar step). */
function constantStepMonths(step: number, m: number): number {
  if (rangesOverlap(step, step, 30, 31)) return m > (step === 29.5 ? 2 : 2 + (step > 29.5 ? 1 : 0)) ? 0 : 1;
  if (rangesOverlap(step, step, 363, 367)) return MONTHS_PER_YEAR;
  if (rangesOverlap(step, step, 90, 92)) return m > (step === 90.5 ? 2 : 2 + (step > 90.5 ? 1 : 0)) ? 0 : 3;
  if (rangesOverlap(step, step, 181.5, 184.5)) return m > 2 ? 0 : 6;
  return compareBits(step, DAYS_PER_YEAR) === 1 ? multiyearMonths(step, step) : 0;
}

/** Months per step when the chosen bin is about a month (0 when the gaps are not calendar months). */
function monthlyBin(cnt: (lo: number, hi: number) => number): number {
  const c1 = cnt(27.5, 31.5);
  if (c1 < 2) return 1;
  const [c2, c3, c4, c5] = [cnt(27.5, 29.5), cnt(29.5, 30.5), cnt(30.5, 31.5), cnt(29.5, 31.5)];
  if (c4 === 0 && (c3 > 2 || c2 > 2)) return 0;
  if (c3 === 0) return c4 > 4 || c2 > 2 ? 0 : 1;
  if (c2 < 3 || c5 > 9 || c5 + c2 !== c1) return 1;
  return 0;
}

/** Months per step when the chosen bin is about a quarter. */
function quarterlyBin(cnt: (lo: number, hi: number) => number): number {
  const c1 = cnt(89.5, 92.5);
  if (c1 < 2) return 3;
  const [c2, c3, c4, c5] = [cnt(89.5, 90.5), cnt(90.5, 91.5), cnt(91.5, 92.5), cnt(90.5, 92.5)];
  if (c3 === 0 && (c4 > 3 || c2 > 2)) return 0;
  if (c4 === 0) return c3 > 3 || c2 > 2 ? 0 : 3;
  if (c2 < 3 || c5 > 1) return 3;
  return c5 + c2 === c1 ? 0 : 3;
}

/** Months per step when the chosen bin is about a half-year. */
function halfYearlyBin(cnt: (lo: number, hi: number) => number): number {
  const c1 = cnt(89.5, 92.5);
  if (c1 < 2) return 6;
  const [c2, c3, c4] = [cnt(180.5, 181.5), cnt(181.5, 182.5), cnt(183.5, 184.5)];
  if (c2 === 0 && (c4 > 2 || c3 > 2)) return 0;
  if (c4 === 0) return c2 > 2 || c3 > 2 ? 0 : 6;
  if (c3 < 3) return 6;
  const sides = c4 + c2;
  if (sides + c3 !== c1) return 6;
  return sides < 6 ? 0 : 6;
}

/** Months per step of a date timeline whose chosen bin is [lo, hi]. */
function binMonths(histogram: Histogram, lo: number, hi: number): number {
  const cnt = (from: number, to: number): number => countIn(histogram, from, to);
  if (rangesOverlap(lo, hi, 30, 31)) return monthlyBin(cnt);
  if (rangesOverlap(lo, hi, 363, 367)) return MONTHS_PER_YEAR;
  if (rangesOverlap(lo, hi, 90, 92)) return quarterlyBin(cnt);
  if (rangesOverlap(lo, hi, 181.5, 184.5)) return halfYearlyBin(cnt);
  return compareBits(lo, DAYS_PER_YEAR) === 1 ? multiyearMonths(lo, hi) : 0;
}

interface Binning {
  bw: number;
  nbins: number;
  bw0: number;
  capped: boolean;
}

/** The histogram's geometry over the whole range of gaps. */
function binningOf(stats: StepStats): Binning {
  const tolerated = compareBits(STEP_TOLERANCE, stats.min) === 1 && compareBits(STEP_TOLERANCE, stats.max) === -1;
  const base = divZero(stats.min === 0 || tolerated ? STEP_TOLERANCE : stats.min, 5);
  const bw0 = divZero(base, 5);
  const range = stats.max - stats.min;
  const bins = divZero(range, bw0) + 1;
  if (compareBits(bins, MAX_HISTOGRAM_BINS) === 1) {
    return { bw: divZero(range, MAX_HISTOGRAM_BINS - 1), nbins: MAX_HISTOGRAM_BINS, bw0, capped: true };
  }
  const bw = divZero(range, toUint32(bins));
  return { bw, nbins: toUint32(divZero(range, bw) + 1.5), bw0: bw, capped: false };
}

/** The gaps of `times` counted into `nbins` bins `bw` wide from `low`; `bounded` skips gaps outside [low, high]. */
function filledHistogram(times: readonly number[], geometry: { nbins: number; bw: number; low: number; high: number; bounded: boolean }): Histogram {
  const { nbins, bw, low, high, bounded } = geometry;
  const histogram: Histogram = {
    counts: Array.from({ length: nbins }, () => 0),
    reps: Array.from({ length: nbins }, () => 0),
    same: Array.from({ length: nbins }, () => 0),
    nbins,
    zeros: 0,
    low,
    bw,
  };
  times.slice(1).forEach((time, index) => {
    const gap = time - (times[index] ?? 0);
    if (topBitsZero(gap) || !Number.isFinite(gap)) {
      histogram.zeros += 1;
      return;
    }
    if (bounded && (compareBits(gap, low) === -1 || compareBits(gap, high) === 1)) return;
    const bin = Math.min(toUint32(divZero(gap - low, bw)), nbins - 1);
    const count = histogram.counts[bin] ?? 0;
    histogram.counts[bin] = count + 1;
    if (count === 0) [histogram.reps[bin], histogram.same[bin]] = [gap, 1];
    else if (Math.abs((histogram.reps[bin] ?? 0) - gap) <= SAME_STEP_TOLERANCE) histogram.same[bin] = (histogram.same[bin] ?? 0) + 1;
  });
  return histogram;
}

const countAt = (histogram: Histogram, bin: number): number => histogram.counts[bin] ?? 0;

/** The fullest bin of a narrow histogram (four bins or fewer) and the number of gaps. */
function fullestBin(histogram: Histogram): { bin: number; total: number } {
  const total = histogram.counts.reduce((sum, count) => sum + count, 0);
  const bins = Array.from({ length: histogram.nbins }, (_, index) => index);
  const bin = total > 0 ? bins.reduce((best, index) => (countAt(histogram, index) > countAt(histogram, best) ? index : best), 0) : 0;
  return { bin, total: histogram.nbins >= 1 ? total : 0 };
}

interface WindowScan {
  best: number;
  centre: number;
  from: number;
  to: number;
}

/** A sliding window over the bins, widening with the step it is centred on; the fullest window found. */
function scanWindows(histogram: Histogram): WindowScan {
  const scaledLow = divZero(histogram.low, histogram.bw);
  const window = { lo: 0, hi: 1, threshold: 10, sum: countAt(histogram, 0) };
  const found: WindowScan = { best: countAt(histogram, 0), centre: 0, from: 0, to: 0 };
  for (;;) {
    if (window.hi < histogram.nbins) window.sum += countAt(histogram, window.hi);
    const middle = Math.trunc((window.lo + window.hi) / 2);
    if (compareBits(scaledLow, window.threshold - (5 * window.lo + middle)) === -1) {
      if (window.lo >= 0) window.sum -= countAt(histogram, window.lo);
      window.lo += 1;
    } else {
      window.lo -= 1;
      if (window.lo >= 0) window.sum += countAt(histogram, window.lo);
    }
    const centre = Math.trunc((window.lo + window.hi) / 2);
    if (centre >= histogram.nbins) return found;
    if (found.best < window.sum || (found.best === window.sum && countAt(histogram, found.centre) < countAt(histogram, centre))) {
      Object.assign(found, { best: window.sum, centre, from: window.lo, to: window.hi });
    }
    window.hi += 1;
    window.threshold += 5;
  }
}

/** The bin a wide histogram's step lies in, and the number of gaps around it. */
function windowedBin(histogram: Histogram): { bin: number; total: number } {
  const scan = scanWindows(histogram);
  const [from, to] = [Math.max(scan.from, 0), Math.min(scan.to, histogram.nbins - 1)];
  const peak = Array.from({ length: Math.max(to - from + 1, 0) }, (_, offset) => from + offset).reduce(
    (best, index) => (index === from || best.count < countAt(histogram, index) ? { bin: index, count: countAt(histogram, index) } : best),
    { bin: 0, count: 0 },
  );
  const peakFarBelow = peak.count < scan.best - 1 && 15 * scan.best <= PERCENT * (scan.best - peak.count);
  if (peak.bin === scan.centre || peakFarBelow) return { bin: peak.bin === scan.centre ? peak.bin : scan.centre, total: scan.best };
  const reach = toUint32(divZero(divZero(mul(peak.bin, histogram.bw) + histogram.low, 10), histogram.bw));
  const [first, last] = [Math.max(peak.bin - reach, 0), Math.min(peak.bin + reach, histogram.nbins - 1)];
  return { bin: peak.bin, total: histogram.counts.slice(first, last + 1).reduce((sum, count) => sum + count, 0) };
}

/** Picks the step's bin into `timeline` (step, months, count); true when every gap in it is the same step. */
function chooseBin(histogram: Histogram, timeline: Timeline): boolean {
  const { bin, total } = histogram.nbins <= 4 ? fullestBin(histogram) : windowedBin(histogram);
  const pure = countAt(histogram, bin) >= 1 && (histogram.same[bin] ?? 0) === countAt(histogram, bin);
  const lo = mul(bin, histogram.bw) + histogram.low;
  timeline.step = pure ? (histogram.reps[bin] ?? 0) : lo;
  timeline.months = timeline.isDate ? binMonths(histogram, lo, lo + histogram.bw) : 0;
  timeline.count = total;
  return pure;
}

/** 4 · max(0.4a, b). */
function windowWidth(a: number, b: number): number {
  const scaled = mul(divZero(a, 5), 2);
  return mul(compareBits(scaled, b) === -1 ? b : scaled, 4);
}

/** A narrower histogram's geometry around the step estimate `step`. */
function refinedGeometry(
  stats: StepStats,
  bw: number,
  startBw0: number,
  step: number,
): { low: number; high: number; bw: number; nbins: number; capped: boolean } {
  const width = windowWidth(step, bw);
  const coarse = { bw0: startBw0, first: true };
  for (;;) {
    const ratio = divZero(width, coarse.bw0);
    if (compareBits(ratio, REFINE_BIN_LIMIT) === -1) break;
    coarse.bw0 = mul(coarse.bw0, compareBits(ratio, REFINE_COARSE_LIMIT) === 1 ? 16 : 2);
    coarse.first = false;
  }
  const { bw0 } = coarse;
  const offset = divZero(step - stats.min, bw0);
  const centre = compareBits(offset, -1) === -1 ? step : mul(toUint32(offset), bw0) + stats.min;
  const half = divZero(mul(toUint32(divZero(windowWidth(centre, bw), bw0)), bw0), 2);
  const low = compareBits(centre - half, stats.min) === -1 ? stats.min : centre - half;
  const high = compareBits(centre + half, stats.max) === 1 ? stats.max : centre + half;
  return { low, high, bw: bw0, nbins: toUint32(divZero(high - low, bw0) + 1), capped: coarse.first && compareBits(step, bw0) === 1 };
}

/** Narrows the histogram around the estimate until its bin is pure; #NUM! after the last pass. */
function refined(times: readonly number[], stats: StepStats, timeline: Timeline, start: Binning): Histogram | SpreadsheetError {
  const state = { bw: start.bw, bw0: start.bw0 };
  for (let pass = 2; ; pass += 1) {
    const geometry = refinedGeometry(stats, state.bw, state.bw0, timeline.step);
    const histogram = filledHistogram(times, { ...geometry, bounded: true });
    if (chooseBin(histogram, timeline) || !geometry.capped) return histogram;
    if (pass >= MAX_REFINE_PASSES) return NUM_ERROR;
    state.bw = geometry.bw;
    state.bw0 = geometry.bw;
  }
}

/** The step of a timeline whose gaps are all one value (duplicates aside). */
function constantTimeline(stats: StepStats, timeline: Timeline, gaps: number): { timeline: Timeline; irregular: boolean } | SpreadsheetError {
  if (stats.max === 0) return NUM_ERROR;
  const m = gaps - stats.nonpositive;
  Object.assign(timeline, { step: stats.max, count: m, months: timeline.isDate ? constantStepMonths(stats.max, m) : 0 });
  return { timeline, irregular: stats.nonpositive !== 0 };
}

/** The step of the ascending `times`, and whether the series has gaps or duplicate times and must be rebuilt
 *  on a grid. #NUM! when no step covers more than half the gaps. */
export function detectStep(times: readonly number[], stats: StepStats): { timeline: Timeline; irregular: boolean } | SpreadsheetError {
  const n = times.length;
  const isDate = isDateSerial(times[0] ?? 0) && isDateSerial(times.at(-1) ?? 0);
  const timeline: Timeline = { step: 0, isDate, months: isDate ? -1 : 0, count: 0, last: 0 };
  if (stats.min === stats.max || (stats.nonpositive !== 0 && stats.max === 0)) return constantTimeline(stats, timeline, n - 1);
  const binning = binningOf(stats);
  const first = filledHistogram(times, { nbins: binning.nbins, bw: binning.bw, low: stats.min, high: stats.max, bounded: false });
  const pure = chooseBin(first, timeline);
  const histogram = !pure && binning.capped ? refined(times, stats, timeline, binning) : first;
  if (isSpreadsheetErrorValue(histogram)) return histogram;
  const m = n - histogram.zeros;
  if (!(timeline.count * PERCENT > (m - 1) * MIN_WINDOW_PERCENT)) return NUM_ERROR;
  return { timeline, irregular: timeline.count !== n - 1 };
}
