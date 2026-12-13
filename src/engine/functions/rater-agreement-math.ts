/**
 * Agreement among several raters: statsmodels' fleiss_kappa (with aggregate_raters' counting), the
 * krippendorff package's alpha at each level of measurement, and Kendall's W from scipy's tie-corrected
 * Friedman chi-square. Pure.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { cellIdentity } from "./array-functions-math";
import type { Label } from "./metric-pairs-math";
import { friedman } from "./normality-tests-math";

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const MIN_RATERS = 2;

// ---------------------------------------------------------------- Fleiss

export const FLEISS_METHODS = ["fleiss", "randolph"] as const;
export type FleissMethod = (typeof FLEISS_METHODS)[number];

/** aggregate_raters: per subject, the count of each distinct label (text alike in any case), in the order the labels first appear. */
export function aggregateRaters(rows: readonly (readonly Label[])[]): number[][] {
  const categories = new Map<string, number>();
  rows.flat().forEach((label) => {
    const identity = cellIdentity(label);
    if (!categories.has(identity)) categories.set(identity, categories.size);
  });
  return rows.map((row) => {
    const counts = Array.from({ length: categories.size }, () => 0);
    row.forEach((label) => {
      const at = categories.get(cellIdentity(label)) ?? 0;
      counts[at] = (counts[at] ?? 0) + 1;
    });
    return counts;
  });
}

/** fleiss_kappa of a subjects × categories count table: #N/A unless every subject has the same number of
 *  ratings, at least two; #DIV/0! when the chance agreement is 1. */
export function fleissKappa(table: readonly (readonly number[])[], method: FleissMethod): number | SpreadsheetError {
  const raters = sum(table[0] ?? []);
  if (raters < MIN_RATERS || table.some((row) => sum(row) !== raters)) return NA_ERROR;
  const total = raters * table.length;
  const categories = table[0]?.length ?? 0;
  const shares = Array.from({ length: categories }, (_, at) => sum(table.map((row) => row[at] ?? 0)) / total);
  const observed = sum(table.map((row) => (sum(row.map((count) => count * count)) - raters) / (raters * (raters - 1)))) / table.length;
  const chance = method === "fleiss" ? sum(shares.map((share) => share * share)) : 1 / categories;
  return chance === 1 ? DIV_ZERO_ERROR : (observed - chance) / (1 - chance);
}

// ---------------------------------------------------------------- Krippendorff

export const KRIPPENDORFF_LEVELS = ["nominal", "ordinal", "interval", "ratio"] as const;
export type KrippendorffLevel = (typeof KRIPPENDORFF_LEVELS)[number];

/** A unit's ratings: a label, or null where the rater gave none. */
export type UnitRatings = readonly (Label | null)[];

interface Domain {
  /** Each distinct value, sorted for the ordered levels. */
  values: Label[];
  /** Each unit's count of each value. */
  counts: number[][];
}

/** The value domain and the units' value counts: the krippendorff package's value_counts. */
function domainOf(units: readonly UnitRatings[], ordered: boolean): Domain {
  const present = units.flat().filter((value): value is Label => value !== null);
  const distinct = [...new Map(present.map((value) => [cellIdentity(value), value])).values()];
  const values = ordered ? distinct.toSorted((a, b) => Number(a) - Number(b)) : distinct;
  const at = new Map(values.map((value, index) => [cellIdentity(value), index]));
  const counts = units.map((unit) => {
    const row = values.map(() => 0);
    unit.forEach((value) => {
      const index = value === null ? undefined : at.get(cellIdentity(value));
      if (index !== undefined) row[index] = (row[index] ?? 0) + 1;
    });
    return row;
  });
  return { values, counts };
}

/** One unit's weight for the value pair (i, j): its pairs of those ratings over m − 1. */
const unitPairs = (unit: readonly number[], i: number, j: number): number =>
  ((unit[i] ?? 0) * (unit[j] ?? 0) - (i === j ? (unit[i] ?? 0) : 0)) / (Math.max(sum(unit), MIN_RATERS) - 1);

/** The coincidence matrix: within each unit of m values, each ordered pair of different ratings weighted 1/(m − 1). */
function coincidences(counts: readonly (readonly number[])[], size: number): number[][] {
  return Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_unused, j) => sum(counts.map((unit) => unitPairs(unit, i, j)))));
}

type Distance = (i: number, j: number) => number;

/** The squared difference of each level, the ordinal one over the marginal counts between the two values. */
function distanceFor(level: KrippendorffLevel, values: readonly number[], totals: readonly number[]): Distance {
  const v = (i: number): number => values[i] ?? 0;
  if (level === "nominal") return (i, j) => (i === j ? 0 : 1);
  if (level === "interval") return (i, j) => (v(i) - v(j)) ** 2;
  if (level === "ratio") return (i, j) => (v(i) + v(j) === 0 ? 0 : ((v(i) - v(j)) / (v(i) + v(j))) ** 2);
  return (i, j) => (sum(totals.slice(Math.min(i, j), Math.max(i, j) + 1)) - ((totals[i] ?? 0) + (totals[j] ?? 0)) / 2) ** 2;
}

/** Σ weight(i, j)·d(i, j) over every pair of values. */
const weighted = (weight: (i: number, j: number) => number, d: Distance, size: number): number =>
  sum(Array.from({ length: size }, (_, i) => sum(Array.from({ length: size }, (_unused, j) => weight(i, j) * d(i, j)))));

/** alpha = 1 − observed / expected disagreement. #N/A when no unit has two ratings; #DIV/0! when the
 *  expected disagreement is 0 (a single value in the domain). Ordered levels take numbers only. */
export function krippendorffAlpha(units: readonly UnitRatings[], level: KrippendorffLevel): number | SpreadsheetError {
  const { values, counts } = domainOf(units, level !== "nominal");
  if (!counts.some((unit) => sum(unit) >= MIN_RATERS)) return NA_ERROR;
  const o = coincidences(counts, values.length);
  const totals = values.map((_, j) => sum(o.map((row) => row[j] ?? 0)));
  const n = sum(totals);
  const d = distanceFor(level, values.map(Number), totals);
  const expected = weighted((i, j) => ((totals[i] ?? 0) * (totals[j] ?? 0) - (i === j ? (totals[i] ?? 0) : 0)) / (n - 1), d, values.length);
  if (expected === 0) return DIV_ZERO_ERROR;
  return 1 - weighted((i, j) => o[i]?.[j] ?? 0, d, values.length) / expected;
}

// ---------------------------------------------------------------- Kendall's W

const MIN_OBJECTS = 3;

export interface KendallW {
  w: number;
  statistic: number;
  df: number;
  pvalue: number;
}

/** Kendall's W of objects (rows) ranked by raters (columns): Friedman's tie-corrected χ² with each rater a
 *  block, over m(n − 1). #N/A for fewer than three objects or two raters; #DIV/0! when every rater ties everything. */
export function kendallW(rows: readonly (readonly number[])[]): KendallW | SpreadsheetError {
  const [n, m] = [rows.length, rows[0]?.length ?? 0];
  if (n < MIN_OBJECTS || m < MIN_RATERS) return NA_ERROR;
  const blocks = Array.from({ length: m }, (_, rater) => rows.map((row) => row[rater] ?? 0));
  const outcome = friedman(blocks);
  if (isSpreadsheetErrorValue(outcome)) return outcome;
  const df = n - 1;
  return { w: outcome.statistic / (m * df), statistic: outcome.statistic, df, pvalue: outcome.pvalue };
}
