/**
 * The rules of HISTOGRAM, as numpy's `histogram(x, bins=…, density=…)` computes them: the bin width
 * each named rule estimates (numpy's `_hist_bin_*`), the equal bins over the data's range that width
 * makes (`_get_outer_edges` and `linspace`), and the count of each bin, every bin holding its left
 * edge and the last its right edge too (`_search_sorted_inclusive`).
 */

import { MAX_TABLE_ROWS } from "../cellArray";
import { DIV_ZERO_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { evenlySpaced } from "./binning-math";
import { numpyMean, numpyStd } from "./numpy-sum";
import { quantile } from "./quantile-math";

export const BIN_RULES = ["auto", "fd", "sturges", "scott", "rice", "sqrt", "doane"] as const;
export type BinRule = (typeof BIN_RULES)[number];

/** How the bins are chosen: by a rule's width, as a number of equal bins, or as given edges. */
export type BinsChoice = { kind: "rule"; rule: BinRule } | { kind: "count"; count: number } | { kind: "edges"; edges: readonly number[] };

const HALF = 0.5;
const ONE_THIRD = 1 / 3;
const SCOTT_SCALE = 24 * Math.sqrt(Math.PI);
const UPPER_QUARTILE = 0.75;
const LOWER_QUARTILE = 0.25;
const DOANE_SKEW_SCALE = 6;
const DOANE_MIN_POINTS = 2;
const CUBE = 3;
/** The header row takes one of the sheet's rows. */
const MAX_BINS = MAX_TABLE_ROWS - 1;

const smallest = (values: readonly number[]): number => values.reduce((low, value) => Math.min(low, value));
const largest = (values: readonly number[]): number => values.reduce((high, value) => Math.max(high, value));
const peakToPeak = (values: readonly number[]): number => largest(values) - smallest(values);

const sqrtWidth = (values: readonly number[]): number => peakToPeak(values) / Math.sqrt(values.length);
const sturgesWidth = (values: readonly number[]): number => peakToPeak(values) / (Math.log2(values.length) + 1);

function fdWidth(values: readonly number[]): number {
  const spread = Number(quantile(values, UPPER_QUARTILE, "linear")) - Number(quantile(values, LOWER_QUARTILE, "linear"));
  return 2 * spread * values.length ** -ONE_THIRD;
}

/** Doane's width: Sturges' widened by the data's skewness; 0 for two points or fewer, or no spread. */
function doaneWidth(values: readonly number[]): number {
  const n = values.length;
  const sigma = numpyStd(values);
  if (n <= DOANE_MIN_POINTS || !(sigma > 0)) return 0;
  const skewSpread = Math.sqrt((DOANE_SKEW_SCALE * (n - 2)) / ((n + 1) * (n + CUBE)));
  const mean = numpyMean(values);
  const skewness = numpyMean(values.map((value) => ((value - mean) / sigma) ** CUBE));
  return peakToPeak(values) / (1 + Math.log2(n) + Math.log2(1 + Math.abs(skewness) / skewSpread));
}

/** Each rule's bin width for some values (at least one). */
export const BIN_WIDTHS: Record<BinRule, (values: readonly number[]) => number> = {
  sqrt: sqrtWidth,
  sturges: sturgesWidth,
  rice: (values) => peakToPeak(values) / (2 * values.length ** ONE_THIRD),
  scott: (values) => (SCOTT_SCALE / values.length) ** ONE_THIRD * numpyStd(values),
  fd: fdWidth,
  doane: doaneWidth,
  auto: (values) => Math.min(Math.max(fdWidth(values), sqrtWidth(values) / 2), sturgesWidth(values)),
};

/** The range equal bins span: the data's least and greatest, widened by a half each side when equal; 0 to 1 with no data. */
export function outerEdges(values: readonly number[]): [number, number] {
  if (values.length === 0) return [0, 1];
  const [low, high] = [smallest(values), largest(values)];
  return low === high ? [low - HALF, high + HALF] : [low, high];
}

/** How many equal bins a rule makes: the range over its width rounded up, or one bin when the width is 0 or there are no values. */
export function ruleBinCount(values: readonly number[], rule: BinRule): number {
  if (values.length === 0) return 1;
  const width = BIN_WIDTHS[rule](values);
  if (width === 0) return 1;
  const [low, high] = outerEdges(values);
  return Math.ceil((high - low) / width);
}

/** count equal bins over the values' range; #NUM! for too many for a sheet, a range past the largest number, or edges that no longer rise. */
export function equalEdges(values: readonly number[], count: number): number[] | SpreadsheetError {
  const [low, high] = outerEdges(values);
  if (!Number.isFinite(high - low) || !(count >= 1 && count <= MAX_BINS)) return NUM_ERROR;
  const edges = evenlySpaced(low, high, count);
  return edges.slice(1).every((edge, index) => edge > (edges[index] ?? edge)) ? edges : NUM_ERROR;
}

/** Whether given edges bound bins numpy accepts: at least two, never falling. */
const risingEdges = (edges: readonly number[]): boolean => edges.length > 1 && edges.slice(1).every((edge, index) => edge >= (edges[index] ?? edge));

/** The edges a choice makes; a count that is not a whole number from 1 is #NUM!, edges that fall #VALUE!. */
export function binEdges(values: readonly number[], bins: BinsChoice): number[] | SpreadsheetError {
  if (bins.kind === "edges") return risingEdges(bins.edges) ? [...bins.edges] : VALUE_ERROR;
  if (bins.kind === "count") return Number.isInteger(bins.count) ? equalEdges(values, bins.count) : NUM_ERROR;
  return equalEdges(values, ruleBinCount(values, bins.rule));
}

/** How many of the sorted values are below `edge`, or at most `edge` when `inclusive`. */
function countBelow(sorted: readonly number[], edge: number, inclusive: boolean): number {
  const state = { low: 0, high: sorted.length };
  while (state.low < state.high) {
    const middle = (state.low + state.high) >>> 1;
    const value = sorted[middle] ?? edge;
    if (value < edge || (inclusive && value === edge)) state.low = middle + 1;
    else state.high = middle;
  }
  return state.low;
}

/** Each bin's count: the values from its left edge up to, not including, its right edge, the last bin closed. */
export function binCounts(values: readonly number[], edges: readonly number[]): number[] {
  const sorted = values.toSorted((a, b) => a - b);
  const cumulative = edges.map((edge, index) => countBelow(sorted, edge, index === edges.length - 1));
  return cumulative.slice(1).map((count, index) => count - (cumulative[index] ?? 0));
}

/** Each bin's density, count / width / total, as numpy divides; #DIV/0! where that is not finite. */
export function binDensities(counts: readonly number[], edges: readonly number[]): CellValue[] {
  const total = counts.reduce((sum, count) => sum + count, 0);
  return counts.map((count, index) => {
    const density = count / ((edges[index + 1] ?? 0) - (edges[index] ?? 0)) / total;
    return Number.isFinite(density) ? density : DIV_ZERO_ERROR;
  });
}

/** HISTOGRAM's answer: a header row, then each bin's left edge, right edge and count or density. */
export function histogram(values: readonly number[], bins: BinsChoice, density: boolean): CellArray | SpreadsheetError {
  const edges = binEdges(values, bins);
  if (!Array.isArray(edges)) return edges;
  const counts = binCounts(values, edges);
  const answers: CellValue[] = density ? binDensities(counts, edges) : counts;
  const rows = answers.map((answer, index): CellValue[] => [edges[index] ?? 0, edges[index + 1] ?? 0, answer]);
  return [["left", "right", density ? "density" : "count"], ...rows];
}
