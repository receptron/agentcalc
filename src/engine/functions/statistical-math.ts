/**
 * Pure statistical rules, separated from the range-reading handlers so they can
 * be unit-tested directly.
 */

import type { DateOrder } from "../timeText";

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { toScalarNumber } from "../numericCoercion";
import type { CellValue } from "../types";
import { correctedSumOfSquares } from "./centredDeviations";
import { snappedSum } from "../cancellationSnap";
import { overflowSafe } from "./overflowSafe";
import { meanSummedBy, sampleMean } from "./sampleMean";
import { flushedSubnormal } from "../subnormalFlush";

const arithmeticMean = sampleMean;
const snappedMean = meanSummedBy(snappedSum);

/** AVERAGE's mean: its division, like `/`, holds no subnormal result (subnormalFlush.ts). */
const flushedMean =
  (mean: (values: number[]) => number) =>
  (values: number[]): number =>
    flushedSubnormal(mean(values));

/**
 * The arithmetic mean, or `#DIV/0!` when there is nothing to average.
 *
 * Excel divides by the count of NUMBERS, so a range of blanks or text leaves a
 * zero denominator and reports the division rather than a 0 that reads like a
 * genuine average of zeros.
 */
export const computeAverage = overflowSafe(
  (values: number[]): number | SpreadsheetError => (values.length === 0 ? DIV_ZERO_ERROR : flushedMean(arithmeticMean)(values)),
  1,
);

/** AVERAGE and AVERAGEA: `computeAverage` over SUM's sum, its final addition snapped (cancellationSnap.ts). */
export const computeSnappedAverage = overflowSafe(
  (values: number[]): number | SpreadsheetError => (values.length === 0 ? DIV_ZERO_ERROR : flushedMean(snappedMean)(values)),
  1,
);

/**
 * The middle value (the mean of the middle two when the count is even), or
 * `#NUM!` when there is no value to sit in the middle.
 *
 * Excel's code here is `#NUM!`, not AVERAGE's `#DIV/0!` — nothing is divided by
 * zero, the median of an empty set simply does not exist. Sorts a copy so the
 * caller's array keeps its order.
 */
export const computeMedian = overflowSafe(
  (values: number[]): number | SpreadsheetError => (values.length === 0 ? NUM_ERROR : arithmeticMean(middleValues(values.toSorted((a, b) => a - b)))),
  1,
);

/** The one or two values sitting in the middle of a sorted list — two when the
 *  count is even, one when it is odd. Sliced rather than indexed, so the middle
 *  of an empty list is simply nothing. */
function middleValues(sorted: number[]): number[] {
  const half = Math.floor(sorted.length / 2);
  return sorted.slice(sorted.length % 2 === 0 ? half - 1 : half, half + 1);
}

/**
 * The most frequently occurring value, or `#N/A` when no value repeats.
 *
 * Excel's MODE is undefined for an all-distinct set, so returning the first
 * element (as a naive "highest frequency wins" loop does when every count is 1)
 * is a silent wrong answer. Ties resolve to the value that appears first, which
 * Map insertion order preserves.
 */
const MODE_REPEAT_THRESHOLD = 2;

/** A value written as an aggregate's argument, read as a number: logical values as 1 or 0, numeric text
 *  as its number, other text as #VALUE!. */
export type WrittenValueReading = (value: CellValue, dateOrder: DateOrder) => (number | SpreadsheetError)[];

export const writtenValueNumber: WrittenValueReading = (value, dateOrder) => [toScalarNumber(value, dateOrder)];

/** MODE's family reads a written value as other aggregates do, except text that is no number, which it
 *  leaves out: Excel's MODE(1,2,"x") is #N/A, not #VALUE!. */
export const modeWrittenNumbers: WrittenValueReading = (value, dateOrder) => {
  const read = toScalarNumber(value, dateOrder);
  return typeof value === "string" && isSpreadsheetErrorValue(read) ? [] : [read];
};

/** MODE.MULT: every value that occurs most often, at least twice, in the order each first occurs;
 *  #N/A when no value repeats. */
export function computeModes(values: number[]): number[] | SpreadsheetError {
  const frequency = new Map<number, number>();
  values.forEach((value) => frequency.set(value, (frequency.get(value) ?? 0) + 1));
  // A reduce, not Math.max(...): spreading a large range's counts overflows the call stack.
  const topFrequency = [...frequency.values()].reduce((top, count) => Math.max(top, count), 0);
  if (topFrequency < MODE_REPEAT_THRESHOLD) return NA_ERROR;
  return [...frequency.entries()].filter(([, count]) => count === topFrequency).map(([value]) => value);
}

export function computeMode(values: number[]): number | SpreadsheetError {
  const frequency = new Map<number, number>();
  for (const value of values) {
    frequency.set(value, (frequency.get(value) ?? 0) + 1);
  }

  let topFrequency = 0;
  let mode: number | SpreadsheetError = NA_ERROR;
  for (const [value, count] of frequency.entries()) {
    if (count > topFrequency) {
      topFrequency = count;
      mode = value;
    }
  }

  return topFrequency >= MODE_REPEAT_THRESHOLD ? mode : NA_ERROR;
}

/** Sample size below which a sample variance/stdev is undefined. */
const MIN_SAMPLE_SIZE = 2;

/**
 * Sample variance (Excel VAR): the mean squared deviation divided by `n - 1`,
 * not `n`. Dividing by `n` is the POPULATION variance (Excel's VARP); using it
 * for VAR understates the spread. Fewer than two values leave no `n - 1` to
 * divide by, so Excel reports `#DIV/0!` rather than a silent 0.
 */
function sampleVarianceOf(values: number[]): number | SpreadsheetError {
  if (values.length < MIN_SAMPLE_SIZE) return DIV_ZERO_ERROR;
  return sampleSquaredDeviations(values) / (values.length - 1);
}

/** The squared deviations from the mean that the sample variance divides, in doubles. */
export function sampleSquaredDeviations(values: readonly number[]): number {
  const mean = arithmeticMean(values);
  return correctedSumOfSquares(values.map((value) => value - mean));
}

export const sampleVariance = overflowSafe(sampleVarianceOf, 2);

/** Sample standard deviation (Excel STDEV): the square root of the sample
 *  variance, and `#DIV/0!` on the same fewer-than-two-values boundary. */
export const sampleStdev = overflowSafe((values: number[]): number | SpreadsheetError => {
  const variance = sampleVarianceOf(values);
  return typeof variance === "number" ? Math.sqrt(variance) : variance;
}, 1);
