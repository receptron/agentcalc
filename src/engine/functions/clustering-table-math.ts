/**
 * The answers of DISTANCE.MATRIX, MAHALANOBIS, KMEANS, LINKAGE, CLUSTERS, DBSCAN and ANOMALY.SCORE over tables
 * already read listwise (completeRows.ts): the rules of distance-metrics-math.ts, kmeans-math.ts, linkage-math.ts,
 * flat-clusters-math.ts, dbscan-math.ts and lof-math.ts, laid out on the sheet. A row left out answers blank, so a
 * column of labels stays beside its data.
 */

import { CALC_ERROR, DIV_ZERO_ERROR, finiteOrNum, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { alignedRows, isTooLargeToLayOut, type CompleteRows } from "./completeRows";
import { dbscanLabels } from "./dbscan-math";
import { crossDistances, distanceOver, EUCLIDEAN, inverseCovariance, MAX_DISTANCE_PAIRS, type Metric } from "./distance-metrics-math";
import { flatClusters } from "./flat-clusters-math";
import { localOutlierFactors } from "./lof-math";
import { EUCLIDEAN_METHODS, linkageTable, type LinkageMethod } from "./linkage-math";
import { distinctRows, kMeansPlusPlus, lloyd } from "./kmeans-math";
import { dot } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";

/** A distance that is not a number (cosine of a row of zeros) is #DIV/0!. */
const distanceCell = (value: number): CellValue => (Number.isNaN(value) ? DIV_ZERO_ERROR : value);

/** One answer column aligned with the table's rows. */
const labelColumn = (labels: readonly number[], data: CompleteRows): CellArray | SpreadsheetError =>
  alignedRows(
    labels.map((label) => [label]),
    data,
    1,
  );

/** The answer rows laid on the table's rows, then the columns on the other table's rows; #NUM! when that is too
 *  large to lay out. */
function alignedSquare(block: CellArray, rows: CompleteRows, columns: CompleteRows): CellArray | SpreadsheetError {
  if (isTooLargeToLayOut(rows.height, columns.height)) return NUM_ERROR;
  const across = new Map(columns.kept.map((row, index) => [row, index]));
  const widened = block.map((row) => Array.from({ length: columns.height }, (_, column): CellValue => row[across.get(column) ?? -1] ?? ""));
  return alignedRows(widened, rows, columns.height);
}

/** DISTANCE.MATRIX: scipy's squareform(pdist(a)) without `b`, cdist(a, b) with it; Mahalanobis weighs by the
 *  covariance of a, or of a and b together. */
export function distanceMatrix(a: CompleteRows, b: CompleteRows | undefined, metric: Metric): CellArray | SpreadsheetError {
  const other = b ?? a;
  if (a.width !== other.width) return VALUE_ERROR;
  if (a.rows.length === 0 || other.rows.length === 0) return CALC_ERROR;
  if (a.rows.length * other.rows.length > MAX_DISTANCE_PAIRS) return NUM_ERROR;
  const distance = distanceOver(metric, b ? [...a.rows, ...b.rows] : a.rows);
  if (isSpreadsheetErrorValue(distance)) return distance;
  const block = crossDistances(a.rows, other.rows, distance).map((row) => row.map(distanceCell));
  return alignedSquare(block, a, other);
}

/** MAHALANOBIS: each row of x against the mean and sample covariance of `data`. */
export function mahalanobisColumn(x: CompleteRows, data: CompleteRows): CellArray | SpreadsheetError {
  if (x.width !== data.width) return VALUE_ERROR;
  const weights = inverseCovariance(data.rows);
  if (isSpreadsheetErrorValue(weights)) return weights;
  const centre = Array.from({ length: data.width }, (_, column) => data.rows.reduce((sum, row) => sum + (row[column] ?? 0), 0) / data.rows.length);
  const distances = x.rows.map((row) => {
    const d = row.map((value, column) => value - (centre[column] ?? 0));
    return Math.sqrt(
      Math.max(
        0,
        dot(
          d,
          weights.map((weightRow) => dot(weightRow, d)),
        ),
      ),
    );
  });
  return labelColumn(distances, x);
}

export const KMEANS_PARTS = ["labels", "centers", "inertia"] as const;
type KMeansPart = (typeof KMEANS_PARTS)[number];

export interface KMeansRequest {
  data: CompleteRows;
  count: number;
  /** k × columns starting centres, or the word stream k-means++ draws from. */
  start: Matrix | (() => number);
  part: KMeansPart;
}

/** KMEANS: #NUM! for k below 1 or past the distinct rows, #VALUE! for starting centres of another shape. */
export function kMeansTable({ data, count, start, part }: KMeansRequest): CellArray | number | SpreadsheetError {
  if (count < 1 || count > distinctRows(data.rows)) return NUM_ERROR;
  const centres = typeof start === "function" ? kMeansPlusPlus(data.rows, count, start) : start;
  if (centres.length !== count || centres.some((row) => row.length !== data.width)) return VALUE_ERROR;
  const fit = lloyd(data.rows, centres);
  if (part === "inertia") return fit.inertia;
  return part === "centers" ? fit.centers : labelColumn(fit.labels, data);
}

/** The square distances among the rows for the clustering functions; #NUM! past the pair cap. */
function squareDistances(data: CompleteRows, metric: Metric): Matrix | SpreadsheetError {
  if (data.rows.length * data.rows.length > MAX_DISTANCE_PAIRS) return NUM_ERROR;
  const distance = distanceOver(metric, data.rows);
  if (isSpreadsheetErrorValue(distance)) return distance;
  const square = crossDistances(data.rows, data.rows, distance);
  return square.flat().some(Number.isNaN) ? DIV_ZERO_ERROR : square;
}

/** LINKAGE's merge table: #NUM! for fewer than two rows, #VALUE! for ward, centroid or median off Euclidean. */
export function linkageOf(data: CompleteRows, method: LinkageMethod, metric: Metric): Matrix | SpreadsheetError {
  if (EUCLIDEAN_METHODS.includes(method) && metric.name !== EUCLIDEAN.name) return VALUE_ERROR;
  if (data.rows.length < 2) return NUM_ERROR;
  const square = squareDistances(data, metric);
  return isSpreadsheetErrorValue(square) ? square : linkageTable(square, method);
}

/** CLUSTERS: the tree cut into at most `count` clusters, labelled from 1 beside the rows. */
export function clusterColumn(data: CompleteRows, count: number, method: LinkageMethod, metric: Metric): CellArray | SpreadsheetError {
  if (count < 1) return NUM_ERROR;
  const table = linkageOf(data, method, metric);
  return isSpreadsheetErrorValue(table) ? table : labelColumn(flatClusters(table, data.rows.length, count), data);
}

/** DBSCAN: labels from 0, −1 for noise, beside the rows; #NUM! for eps not above 0 or min_samples below 1. */
export function dbscanColumn(data: CompleteRows, eps: number, minSamples: number, metric: Metric): CellArray | SpreadsheetError {
  if (!(eps > 0) || minSamples < 1) return NUM_ERROR;
  if (data.rows.length === 0) return labelColumn([], data);
  const square = squareDistances(data, metric);
  return isSpreadsheetErrorValue(square) ? square : labelColumn(dbscanLabels(square, eps, minSamples), data);
}

/** ANOMALY.SCORE's "lof": each row's local outlier factor over Euclidean distances, beside its row. */
export function lofColumn(data: CompleteRows, neighbors: number): CellArray | SpreadsheetError {
  const square = squareDistances(data, EUCLIDEAN);
  if (isSpreadsheetErrorValue(square)) return square;
  const factors = localOutlierFactors(square, neighbors);
  if (isSpreadsheetErrorValue(factors)) return factors;
  return alignedRows(
    factors.map((factor) => [finiteOrNum(factor)]),
    data,
    1,
  );
}
