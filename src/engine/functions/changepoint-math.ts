/**
 * ruptures 1.1.10's change-point searches under the L2 cost, with jump 1: Pelt (a penalty per change),
 * Binseg (greedy splits) and Dynp (the exact best segmentation with a given number of changes). Each
 * answers ruptures' breakpoints: the end (counted from 0, exclusive) of every segment, n last. Ties
 * are settled as ruptures settles them, and partition totals are added up left to right, as Python's
 * `sum` adds a partition's costs, so near-equal partitions are ranked the same way.
 */

import { NUM_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import type { SegmentCost } from "./changepoint-cost-math";
import type { Read } from "./table-args";

/** The most segment costs a search may weigh before the answer is #NUM!. */
export const CHANGEPOINT_MAX_STEPS = 10_000_000;

/** ruptures' sanity_check with jump 1: count changes, each segment at least minSize long, fit n points. */
export const segmentationFits = (points: number, count: number, minSize: number): boolean => count <= points && count * minSize + minSize <= points;

/** The segment costs Dynp weighs at most for count changes in points: n for one segment, n²/2 per change but the last, then n. */
export const dynpSteps = (points: number, count: number): number => (Math.max(0, count - 1) * points * points) / 2 + 2 * points;

/** ruptures' sum_of_costs: the segments' costs added left to right. */
export function totalCost(cost: SegmentCost, breakpoints: readonly number[]): number {
  return breakpoints.reduce((sofar, end, i) => sofar + cost(breakpoints[i - 1] ?? 0, end), 0);
}

/** The breakpoints, read back from n through each segment's best previous breakpoint. */
function traceBack(previous: Int32Array, points: number): number[] {
  const breakpoints: number[] = [];
  for (let end = points; end > 0; end = previous[end] ?? 0) breakpoints.push(end);
  return breakpoints.toReversed();
}

interface PeltSearch {
  cost: SegmentCost;
  penalty: number;
  minSize: number;
  /** The least total of a partition of the points before each end, and its last segment's start. */
  totals: Float64Array;
  previous: Int32Array;
  /** The segment costs weighed so far. */
  steps: number;
}

/** Each admissible start's total for a partition ending at end, NaN for a start with no partition (1 … min_size − 1). */
function peltTotals(search: PeltSearch, admissible: readonly number[], end: number): Float64Array {
  const totals = new Float64Array(admissible.length);
  admissible.forEach((start, i) => {
    const partitioned = start === 0 || start >= search.minSize;
    totals[i] = partitioned ? (search.totals[start] ?? 0) + (search.cost(start, end) + search.penalty) : Number.NaN;
  });
  search.steps += totals.filter((total) => !Number.isNaN(total)).length;
  return totals;
}

/**
 * One end of Pelt: the best partition ending there (the first least total, as Python's `min` picks), then the
 * starts kept for later ends. ruptures pairs its start list with the totals of the starts that have a
 * partition, by position, so a start without one shifts the pairing; the pairing is kept as it is.
 */
function peltStep(search: PeltSearch, admissible: readonly number[], end: number): number[] {
  const all = peltTotals(search, admissible, end);
  const totals = all.filter((total) => !Number.isNaN(total));
  const best = totals.reduce((least, total, i) => (total < (totals[least] ?? Number.POSITIVE_INFINITY) ? i : least), 0);
  const starts = admissible.filter((_, i) => !Number.isNaN(all[i] ?? Number.NaN));
  search.totals[end] = totals[best] ?? Number.POSITIVE_INFINITY;
  search.previous[end] = starts[best] ?? 0;
  const bound = (totals[best] ?? Number.POSITIVE_INFINITY) + search.penalty;
  return admissible.filter((_, i) => i < totals.length && (totals[i] ?? Number.POSITIVE_INFINITY) <= bound);
}

/**
 * Pelt(model="l2", min_size, jump=1).predict(pen): the partition least in cost plus a penalty per segment.
 * A penalty the data never beat keeps every start, n²/2 costs in all, so the search stops at a budget.
 */
export function pelt(cost: SegmentCost, points: number, penalty: number, minSize: number, meter: WorkMeter = unmetered): Read<number[]> {
  if (!segmentationFits(points, 0, minSize)) return NUM_ERROR;
  const search: PeltSearch = { cost, penalty, minSize, totals: new Float64Array(points + 1), previous: new Int32Array(points + 1), steps: 0 };
  const ends = Array.from({ length: points - minSize }, (_, i) => minSize + i).concat(points);
  const kept: { starts: number[] } = { starts: [] };
  const settled = ends.every((end) => {
    const before = search.steps;
    kept.starts = peltStep(search, kept.starts.concat(end - minSize), end);
    meter(search.steps - before);
    return search.steps <= CHANGEPOINT_MAX_STEPS;
  });
  return settled ? traceBack(search.previous, points) : NUM_ERROR;
}

interface Split {
  breakpoint: number | null;
  gain: number;
}

const NO_SPLIT: Split = { breakpoint: null, gain: 0 };

/** The segment costs single_bkp weighs for start … end: the whole, then both sides of each split. */
const splitSteps = (start: number, end: number, minSize: number): number => 2 * Math.max(0, end - start - 2 * minSize + 1) + 1;

/** Binseg's single_bkp: the split of start … end with the largest gain, the later one on a tie. */
function bestSplit(cost: SegmentCost, minSize: number, start: number, end: number): Split {
  const whole = cost(start, end);
  const splits = Array.from({ length: Math.max(0, end - start - 2 * minSize + 1) }, (_, i) => start + minSize + i);
  return splits.reduce<Split>((best, breakpoint) => {
    const gain = whole - cost(start, breakpoint) - cost(breakpoint, end);
    return best.breakpoint === null || gain >= best.gain ? { breakpoint, gain } : best;
  }, NO_SPLIT);
}

/** The first of the splits with the largest gain, as Python's `max` picks. */
const firstLargest = (splits: readonly Split[]): Split => splits.reduce((best, split) => (split.gain > best.gain ? split : best), splits[0] ?? NO_SPLIT);

/** Binseg's splits of each segment, each found once (ruptures caches single_bkp too), and the costs they weighed. */
function splitFinder(
  cost: SegmentCost,
  points: number,
  minSize: number,
  meter: WorkMeter,
): { splitOf: (start: number, end: number) => Split; steps: () => number } {
  const known = new Map<number, Split>();
  const spent = { steps: 0 };
  const splitOf = (start: number, end: number): Split => {
    const key = start * (points + 1) + end;
    const cached = known.get(key);
    if (cached) return cached;
    const split = bestSplit(cost, minSize, start, end);
    known.set(key, split);
    spent.steps += splitSteps(start, end, minSize);
    meter(splitSteps(start, end, minSize));
    return split;
  };
  return { splitOf, steps: () => spent.steps };
}

/** Binseg(model="l2", min_size, jump=1).predict(n_bkps): split the best segment until count changes, or none can split. */
export function binseg(cost: SegmentCost, points: number, count: number, minSize: number, meter: WorkMeter = unmetered): Read<number[]> {
  if (!segmentationFits(points, count, minSize)) return NUM_ERROR;
  const finder = splitFinder(cost, points, minSize, meter);
  const breakpoints = [points];
  while (breakpoints.length - 1 < count && finder.steps() <= CHANGEPOINT_MAX_STEPS) {
    const split = firstLargest(breakpoints.map((end, i) => finder.splitOf(breakpoints[i - 1] ?? 0, end)));
    if (split.breakpoint === null) break;
    const at = split.breakpoint;
    breakpoints.splice(
      breakpoints.findIndex((end) => end > at),
      0,
      at,
    );
  }
  return finder.steps() <= CHANGEPOINT_MAX_STEPS ? breakpoints : NUM_ERROR;
}

interface DynpLevel {
  /** The least cost of splitting the points before each end into this level's segments. */
  totals: Float64Array;
  /** Where that split's last segment starts. */
  previous: Int32Array;
}

/**
 * Dynp's seg(0, end, changes): the best last breakpoint for end, tried in ascending order, the first least
 * total kept as Python's `min` keeps it. A plain loop, because this is where Dynp spends its count·n²/2 steps.
 */
function dynpEnd(cost: SegmentCost, before: DynpLevel, changes: number, minSize: number, end: number): { total: number; start: number } {
  const best = { total: Number.POSITIVE_INFINITY, start: changes * minSize };
  for (let start = changes * minSize; start <= end - minSize; start += 1) {
    const total = (before.totals[start] ?? Number.POSITIVE_INFINITY) + cost(start, end);
    if (total < best.total) Object.assign(best, { total, start });
  }
  return best;
}

/** The ends a level with this many changes needs: room for its segments before, and for the rest after. */
function levelEnds(points: number, count: number, changes: number, minSize: number): number[] {
  if (changes === count) return [points];
  const first = (changes + 1) * minSize;
  return Array.from({ length: Math.max(0, points - (count - changes) * minSize - first + 1) }, (_, i) => first + i);
}

/** The level with one more change than before. */
function dynpLevel(cost: SegmentCost, before: DynpLevel, ends: readonly number[], changes: number, minSize: number, meter: WorkMeter): DynpLevel {
  const level: DynpLevel = { totals: new Float64Array(before.totals.length).fill(Number.POSITIVE_INFINITY), previous: new Int32Array(before.totals.length) };
  ends.forEach((end) => {
    const best = dynpEnd(cost, before, changes, minSize, end);
    meter(end - minSize - changes * minSize + 1);
    level.totals[end] = best.total;
    level.previous[end] = best.start;
  });
  return level;
}

/** Dynp(model="l2", min_size, jump=1).predict(n_bkps): the least-cost segmentation with exactly count changes. */
export function dynp(cost: SegmentCost, points: number, count: number, minSize: number, meter: WorkMeter = unmetered): Read<number[]> {
  if (!segmentationFits(points, count, minSize) || dynpSteps(points, count) > CHANGEPOINT_MAX_STEPS) return NUM_ERROR;
  const first: DynpLevel = { totals: new Float64Array(points + 1), previous: new Int32Array(points + 1) };
  const firstEnds = levelEnds(points, count, 0, minSize);
  firstEnds.forEach((end) => (first.totals[end] = cost(0, end)));
  meter(firstEnds.length);
  const levels = [first];
  Array.from({ length: count }, (_, i) => i + 1).forEach((changes) => {
    levels.push(dynpLevel(cost, levels[changes - 1] ?? first, levelEnds(points, count, changes, minSize), changes, minSize, meter));
  });
  return dynpTrace(levels, points);
}

/** The breakpoints, read back from n through each level's best last breakpoint. */
function dynpTrace(levels: readonly DynpLevel[], points: number): number[] {
  const breakpoints = [points];
  levels
    .slice(1)
    .toReversed()
    .forEach((level) => breakpoints.unshift(level.previous[breakpoints[0] ?? points] ?? 0));
  return breakpoints;
}

/** A change point search over a cost: penalty for Pelt, a count for Binseg and Dynp. */
export type ChangepointMethod = "pelt" | "binseg" | "dynp";

const SEARCHES: Record<ChangepointMethod, typeof pelt> = { pelt, binseg, dynp };

/** The method's breakpoints for values, n last, as ruptures answers them. */
export function changepoints(
  cost: SegmentCost,
  points: number,
  method: ChangepointMethod,
  amount: number,
  minSize: number,
  meter: WorkMeter = unmetered,
): Read<number[]> {
  return SEARCHES[method](cost, points, amount, minSize, meter);
}

/** Where each new segment starts, counted from 1: every breakpoint but n, plus 1. */
export const segmentStarts = (breakpoints: readonly number[]): number[] => breakpoints.slice(0, -1).map((breakpoint) => breakpoint + 1);
