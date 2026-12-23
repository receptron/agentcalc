/**
 * The distances between numeric rows that DISTANCE.MATRIX, MAHALANOBIS and the clustering functions share, as
 * scipy.spatial.distance computes them: the metric read from its name, one distance between two rows, and the
 * inverse covariance the Mahalanobis distance weighs by.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { MAX_TABLE_CELLS } from "../cellArray";
import { dot } from "./linear-algebra-math";
import { inverse, type Matrix } from "./matrix-math";
import { centredData, dispersionMatrix } from "./pca-math";
import { isSingularSupport } from "./mcd-precision-math";

export const METRIC_NAMES = ["euclidean", "sqeuclidean", "cityblock", "chebyshev", "cosine", "correlation", "minkowski", "mahalanobis"] as const;
type MetricName = (typeof METRIC_NAMES)[number];

export interface Metric {
  name: MetricName;
  /** Minkowski's order. */
  p: number;
}

// The pairs one call may compare: as many as the cells a sheet holds, so the work stays quadratic in a bounded n.
export const MAX_DISTANCE_PAIRS = MAX_TABLE_CELLS;

// scipy's default Minkowski order.
const DEFAULT_ORDER = 2;
const MINKOWSKI_PREFIX = "minkowski:";
// Python's spellings of an infinite order, read in any case as the rest of the name is.
const INFINITE_ORDERS = ["inf", "infinity"];

export const EUCLIDEAN: Metric = { name: "euclidean", p: DEFAULT_ORDER };

/** A metric written as its name in any case, or "minkowski:p"; #VALUE! for another name, #NUM! for p below 1. */
export function parseMetric(text: string): Metric | SpreadsheetError {
  const lower = text.trim().toLowerCase();
  if (lower.startsWith(MINKOWSKI_PREFIX)) {
    const written = lower.slice(MINKOWSKI_PREFIX.length).trim();
    const p = INFINITE_ORDERS.includes(written) ? Number.POSITIVE_INFINITY : written === "" ? Number.NaN : Number(written);
    if (Number.isNaN(p)) return VALUE_ERROR;
    return p >= 1 ? { name: "minkowski", p } : NUM_ERROR;
  }
  const name = METRIC_NAMES.find((candidate) => candidate === lower);
  return name ? { name, p: DEFAULT_ORDER } : VALUE_ERROR;
}

const differences = (u: readonly number[], v: readonly number[]): number[] => u.map((value, index) => value - (v[index] ?? 0));

// A cosine distance lies between these; rounding can step just outside them, and scipy clips it back.
const [LEAST_COSINE, MOST_COSINE] = [0, 2];

/** 1 − u·v / (|u||v|): NaN when either has no length. */
function cosineDistance(u: readonly number[], v: readonly number[]): number {
  const scale = Math.sqrt(dot(u, u) * dot(v, v));
  return scale === 0 ? Number.NaN : Math.min(MOST_COSINE, Math.max(LEAST_COSINE, 1 - dot(u, v) / scale));
}

const centred = (values: readonly number[]): number[] => {
  const centre = values.reduce((sum, value) => sum + value, 0) / values.length;
  return values.map((value) => value - centre);
};

export type Distance = (u: readonly number[], v: readonly number[]) => number;

const PLAIN_DISTANCES: Record<Exclude<MetricName, "minkowski" | "mahalanobis">, Distance> = {
  euclidean: (u, v) => Math.sqrt(sumOfSquares(differences(u, v))),
  sqeuclidean: (u, v) => sumOfSquares(differences(u, v)),
  cityblock: (u, v) => differences(u, v).reduce((sum, value) => sum + Math.abs(value), 0),
  chebyshev: (u, v) => differences(u, v).reduce((most, value) => Math.max(most, Math.abs(value)), 0),
  cosine: cosineDistance,
  correlation: (u, v) => cosineDistance(centred(u), centred(v)),
};

function sumOfSquares(values: readonly number[]): number {
  return dot(values, values);
}

/** √(dᵀ·VI·d) for d = u − v. */
const mahalanobisWith =
  (inverseCovariance: Matrix): Distance =>
  (u, v) => {
    const d = differences(u, v);
    return Math.sqrt(
      Math.max(
        0,
        dot(
          d,
          inverseCovariance.map((row) => dot(row, d)),
        ),
      ),
    );
  };

/** The distance of `metric`; Mahalanobis weighs by `inverseCovariance`. */
export function distanceOf(metric: Metric, inverseCovariance: Matrix = []): Distance {
  if (metric.name === "mahalanobis") return mahalanobisWith(inverseCovariance);
  // scipy takes Minkowski's limit at an infinite order, the Chebyshev distance.
  if (metric.name === "minkowski" && metric.p === Number.POSITIVE_INFINITY) return PLAIN_DISTANCES.chebyshev;
  if (metric.name === "minkowski") return (u, v) => differences(u, v).reduce((sum, value) => sum + Math.abs(value) ** metric.p, 0) ** (1 / metric.p);
  return PLAIN_DISTANCES[metric.name];
}

/** Whether the rows' sample covariance is singular before it is built: no more rows than columns, or a constant column or
 *  linearly dependent columns once each is on its own scale (isSingularSupport), which rounding can leave a pivot above 0. */
const hasSingularCovariance = (rows: Matrix): boolean => (rows[0]?.length ?? 0) >= rows.length || isSingularSupport(rows);

/** The inverse of the rows' sample covariance; #DIV/0! for fewer than two rows, #NUM! when it is singular. */
export function inverseCovariance(rows: Matrix): Matrix | SpreadsheetError {
  if (rows.length < 2) return DIV_ZERO_ERROR;
  if (hasSingularCovariance(rows)) return NUM_ERROR;
  const deviations = centredData(rows, false);
  const covariance = isSpreadsheetErrorValue(deviations) ? deviations : dispersionMatrix(deviations);
  return isSpreadsheetErrorValue(covariance) ? covariance : inverse(covariance);
}

/** The distance function for `metric` over `rows` (the rows Mahalanobis estimates its covariance from). */
export function distanceOver(metric: Metric, rows: Matrix): Distance | SpreadsheetError {
  if (metric.name !== "mahalanobis") return distanceOf(metric);
  const weights = inverseCovariance(rows);
  return isSpreadsheetErrorValue(weights) ? weights : distanceOf(metric, weights);
}

/** Every distance from a row of `left` to a row of `right`. */
export const crossDistances = (left: Matrix, right: Matrix, distance: Distance): Matrix => left.map((u) => right.map((v) => distance(u, v)));
