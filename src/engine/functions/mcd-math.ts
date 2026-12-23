/**
 * scikit-learn 1.10's `MinCovDet(support_fraction, random_state=seed).fit`: FastMCD's raw estimate (`fast_mcd`,
 * with its one-column, small and over-500-row paths and numpy's `RandomState(seed)` permutations), then the
 * consistency correction of the distances and the reweighted location and covariance. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { chiSquareCdf, chiSquareQuantile, chiSquareUpperQuantile } from "./distribution-families-math";
import type { Matrix } from "./matrix-math";
import { isTooLargeToLayOut } from "./completeRows";
import { isSingularSupport, pseudoInverse } from "./mcd-precision-math";
import { bestRuns, biasedCovariance, meanOf, randomStarts, squaredDistances, type Estimate, type Scatter } from "./mcd-cstep-math";
import { permutation } from "./sample-math";

type Read<T> = T | SpreadsheetError;

// fast_mcd's constants: random starts and finalists for up to LARGE_ROWS rows, two steps each before the finalists run on.
const SMALL_TRIALS = 30;
const SMALL_FINALISTS = 10;
const SHORT_STEPS = 2;
const FULL_STEPS = 30;
// Past LARGE_ROWS rows the starts come from subsets of about SUBSET_ROWS rows, merged on at most MERGED_ROWS rows.
const LARGE_ROWS = 500;
const SUBSET_ROWS = 300;
const TOTAL_SUBSET_TRIALS = 500;
const MIN_SUBSET_TRIALS = 10;
const SUBSET_FINALISTS = 10;
const MERGED_ROWS = 1500;
const MERGED_FINALISTS = 10;
// MinCovDet's reweighting keeps the rows whose corrected distance is below the chi-square's upper 2.5% point.
export const REWEIGHT_TAIL = 0.025;
// MinCovDet refuses a raw covariance numpy's allclose puts at 0 (every entry within this) when some rows are left out.
const ZERO_COVARIANCE = 1e-8;

/** The raw estimate: location, covariance, which rows it rests on, and each row's squared distance. */
export interface RawFit extends Scatter {
  support: boolean[];
  distances: number[];
}

/** The rows MinCovDet's raw estimate rests on: ⌈(n + p + 1) / 2⌉ (at most n), or ⌊fraction · n⌋. */
export const supportSize = (rowCount: number, width: number, fraction: number | null): number =>
  fraction === null ? Math.min(Math.ceil(0.5 * (rowCount + width + 1)), rowCount) : Math.trunc(fraction * rowCount);

const flags = (rowCount: number, indices: readonly number[]): boolean[] => {
  const chosen = new Set(indices);
  return Array.from({ length: rowCount }, (_, index) => chosen.has(index));
};

const asRaw = (rowCount: number, { location, covariance, support, distances }: Estimate): RawFit => ({
  location,
  covariance,
  support: flags(rowCount, support),
  distances,
});

const average = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The variance about the mean divided by the count, as numpy's `var`. */
function biasedVariance(values: readonly number[]): number {
  const mean = average(values);
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
}

/** The middle of the shortest span of h sorted values (every shortest one averaged), as fast_mcd's one-column path takes it. */
function shortestHalfCentre(sorted: readonly number[], size: number): number {
  const spans = sorted.slice(size).map((value, start) => value - (sorted[start] ?? 0));
  const shortest = spans.reduce((least, span) => Math.min(least, span), Number.POSITIVE_INFINITY);
  const centres = spans.flatMap((span, start) => (span === shortest ? [0.5 * ((sorted[size + start] ?? 0) + (sorted[start] ?? 0))] : []));
  return average(centres);
}

/** A one-column raw fit at `location` resting on `support`: the support's variance, and distances in it; #NUM! when the support is constant. */
function columnFit(values: readonly number[], location: number, support: boolean[]): Read<RawFit> {
  const kept = values.filter((_, index) => support[index]);
  const variance = biasedVariance(kept);
  if (
    isSingularSupport(
      kept.map((value) => [value]),
      [[variance]],
    )
  )
    return NUM_ERROR;
  const precision = 1 / variance;
  return { location: [location], covariance: [[variance]], support, distances: values.map((value) => (value - location) ** 2 * precision) };
}

/** fast_mcd for one column: the h values nearest the shortest half's middle, or every value about the mean when h is n. */
function oneColumnFit(values: readonly number[], size: number): Read<RawFit> {
  if (size >= values.length)
    return columnFit(
      values,
      average(values),
      values.map(() => true),
    );
  const centre = shortestHalfCentre(
    [...values].sort((a, b) => a - b),
    size,
  );
  const order = values.map((_, index) => index).sort((a, b) => Math.abs((values[a] ?? 0) - centre) - Math.abs((values[b] ?? 0) - centre) || a - b);
  return columnFit(values, centre, flags(values.length, order.slice(0, size)));
}

const scatterOf = ({ location, covariance }: Estimate): Scatter => ({ location, covariance });

/** fast_mcd up to LARGE_ROWS rows: random starts stepped twice, the best few run on to the end, the best kept. */
function smallFit(rows: Matrix, size: number, nextWord: () => number): Read<RawFit> {
  const finalists = bestRuns(rows, size, randomStarts(rows.length, size, SMALL_TRIALS, nextWord), SMALL_FINALISTS, SHORT_STEPS);
  if (isSpreadsheetErrorValue(finalists)) return finalists;
  const best = bestRuns(rows, size, finalists.map(scatterOf), 1, FULL_STEPS);
  return isSpreadsheetErrorValue(best) ? best : rawOf(rows.length, best);
}

/** The first of some runs as a raw fit; #NUM! when there is none. */
const rawOf = (rowCount: number, runs: readonly Estimate[]): Read<RawFit> => (runs[0] === undefined ? NUM_ERROR : asRaw(rowCount, runs[0]));

const pick = (rows: Matrix, indices: readonly number[]): Matrix => indices.map((index) => rows[index] ?? []);

interface Layout {
  subsets: number;
  subsetRows: number;
  size: number;
}

/** Each subset's best few starts, stepped twice, from random starts of its own, the subsets in turn. */
function subsetStarts(rows: Matrix, layout: Layout, nextWord: () => number): Read<Scatter[]> {
  const shuffled = permutation(rows.length, nextWord);
  const subsetSize = Math.ceil(layout.subsetRows * (layout.size / rows.length));
  if (subsetSize <= (rows[0]?.length ?? 0)) return NUM_ERROR;
  const trials = Math.max(MIN_SUBSET_TRIALS, Math.floor(TOTAL_SUBSET_TRIALS / layout.subsets));
  const starts: Scatter[] = [];
  const failed = Array.from({ length: layout.subsets }, (_, at) => at).find((at) => {
    const subset = pick(rows, shuffled.slice(at * layout.subsetRows, (at + 1) * layout.subsetRows));
    const best = bestRuns(subset, subsetSize, randomStarts(subset.length, subsetSize, trials, nextWord), SUBSET_FINALISTS, SHORT_STEPS);
    if (isSpreadsheetErrorValue(best)) return true;
    starts.push(...best.map(scatterOf));
    return false;
  });
  return failed === undefined ? starts : NUM_ERROR;
}

/** Below MERGED_ROWS rows the merged fit is the answer, laid back on the rows the selection drew. */
function laidBack(rowCount: number, selection: readonly number[], merged: Estimate): RawFit {
  const chosen = new Set(merged.support);
  const support = Array.from({ length: rowCount }, () => false);
  const distances = Array.from({ length: rowCount }, () => 0);
  selection.forEach((row, at) => {
    support[row] = chosen.has(at);
    distances[row] = merged.distances[at] ?? 0;
  });
  return { location: merged.location, covariance: merged.covariance, support, distances };
}

/** fast_mcd past LARGE_ROWS rows: subsets' starts merged on a random selection of rows, then (from MERGED_ROWS rows) run on all. */
function largeFit(rows: Matrix, size: number, nextWord: () => number): Read<RawFit> {
  const subsets = Math.floor(rows.length / SUBSET_ROWS);
  const starts = subsetStarts(rows, { subsets, subsetRows: Math.floor(rows.length / subsets), size }, nextWord);
  if (isSpreadsheetErrorValue(starts)) return starts;
  const mergedRows = Math.min(MERGED_ROWS, rows.length);
  const selection = permutation(rows.length, nextWord).slice(0, mergedRows);
  const keep = rows.length > MERGED_ROWS ? MERGED_FINALISTS : 1;
  const merged = bestRuns(pick(rows, selection), Math.ceil(mergedRows * (size / rows.length)), starts, keep, FULL_STEPS);
  if (isSpreadsheetErrorValue(merged)) return merged;
  if (rows.length < MERGED_ROWS) return merged[0] === undefined ? NUM_ERROR : laidBack(rows.length, selection, merged[0]);
  const full = bestRuns(rows, size, merged.map(scatterOf), 1, FULL_STEPS);
  return isSpreadsheetErrorValue(full) ? full : rawOf(rows.length, full);
}

/** fast_mcd's raw estimate by its path: one column, up to LARGE_ROWS rows, or more. */
export function rawMcd(rows: Matrix, size: number, nextWord: () => number): Read<RawFit> {
  if ((rows[0]?.length ?? 0) === 1)
    return oneColumnFit(
      rows.map((row) => row[0] ?? 0),
      size,
    );
  return rows.length > LARGE_ROWS ? largeFit(rows, size, nextWord) : smallFit(rows, size, nextWord);
}

/** `_consistency_factor`: alpha over the chi-square (p + 2) mass below the chi-square p quantile at alpha; 1 at alpha 1. */
export function consistencyFactor(width: number, alpha: number): number {
  if (alpha >= 1) return 1;
  return alpha / chiSquareCdf(chiSquareQuantile(alpha, width), width + 2);
}

/** MinCovDet's answer: the reweighted location and covariance, the rows it rests on, and each row's squared distance. */
export interface McdFit extends Scatter {
  support: boolean[];
  distances: number[];
}

/** `correct_covariance` then `reweight_covariance`: the rows whose corrected raw distance is below the cutoff, refitted
 *  and scaled; #NUM! when their covariance is singular, or the raw covariance is zero with rows left out. */
export function reweighted(rows: Matrix, raw: RawFit): Read<McdFit> {
  const width = raw.location.length;
  const kept = raw.support.filter(Boolean).length;
  if (kept < rows.length && raw.covariance.flat().every((value) => Math.abs(value) <= ZERO_COVARIANCE)) return NUM_ERROR;
  const corrected = consistencyFactor(width, kept / rows.length);
  const cutoff = chiSquareUpperQuantile(REWEIGHT_TAIL, width);
  const support = raw.distances.map((distance) => distance / corrected < cutoff);
  const chosen = rows.filter((_, index) => support[index]);
  const location = meanOf(chosen);
  const scale = consistencyFactor(width, 1 - REWEIGHT_TAIL);
  if (chosen.length <= width) return NUM_ERROR;
  const covariance = biasedCovariance(chosen, location).map((row) => row.map((value) => value * scale));
  const precision = isSingularSupport(chosen, covariance) ? NUM_ERROR : pseudoInverse(covariance);
  if (isSpreadsheetErrorValue(precision)) return precision;
  return { location, covariance, support, distances: squaredDistances(rows, location, precision) };
}

/** MinCovDet(support_fraction, random_state).fit over `rows`; #NUM! for fewer than two rows, a support of p rows or fewer, a
 *  covariance too large to lay out, or a singular support on the way. */
export function minCovDet(rows: Matrix, fraction: number | null, nextWord: () => number): Read<McdFit> {
  const width = rows[0]?.length ?? 0;
  const size = supportSize(rows.length, width, fraction);
  if (rows.length < 2 || size <= width || isTooLargeToLayOut(width, width)) return NUM_ERROR;
  const raw = rawMcd(rows, size, nextWord);
  return isSpreadsheetErrorValue(raw) ? raw : reweighted(rows, raw);
}
