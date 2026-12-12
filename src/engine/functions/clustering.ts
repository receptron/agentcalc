/**
 * DISTANCE.MATRIX, MAHALANOBIS, KMEANS, LINKAGE, CLUSTERS and DBSCAN: not Excel or Sheets functions;
 * scipy's distances and hierarchical clustering and scikit-learn's KMeans and DBSCAN over a table's complete
 * rows. The rules live in completeRows.ts, distance-metrics-math.ts, kmeans-math.ts, linkage-math.ts,
 * flat-clusters-math.ts, dbscan-math.ts and clustering-table-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import { completeRows, type CompleteRows } from "./completeRows";
import { clusterColumn, dbscanColumn, distanceMatrix, KMEANS_PARTS, kMeansTable, linkageOf, mahalanobisColumn } from "./clustering-table-math";
import { EUCLIDEAN, parseMetric, type Metric } from "./distance-metrics-math";
import { LINKAGE_METHODS } from "./linkage-math";
import type { Matrix } from "./matrix-math";
import { mersenneTwister } from "./mt19937";
import { sampleSeed } from "./sample-math";
import { cellGrid, isLeftOut, numberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

// scikit-learn's DBSCAN default min_samples.
const DEFAULT_MIN_SAMPLES = 5;
// The seed k-means++ draws from when none is given, so a formula without one still answers the same each time.
const DEFAULT_SEED = 0;

const tableAt = (args: string[], context: FunctionContext, at: number): Read<CompleteRows> => completeRows(cellGrid(args, context, at));

/** A metric name at `at`, Euclidean when left out. */
function metricArg(args: string[], context: FunctionContext, at: number): Read<Metric> {
  if (isLeftOut(args, at)) return EUCLIDEAN;
  const value = context.evaluateFormula(requiredArg(context, args, at));
  if (isSpreadsheetErrorValue(value)) return value;
  return typeof value === "string" ? parseMetric(value) : VALUE_ERROR;
}

/** A whole number at `at` (truncated), `fallback` when left out. */
function wholeArg(args: string[], context: FunctionContext, at: number, fallback?: number): Read<number> {
  if (fallback !== undefined && isLeftOut(args, at)) return fallback;
  const value = numberArg(args, context, at);
  return isSpreadsheetErrorValue(value) ? value : Math.trunc(value);
}

// DISTANCE.MATRIX(a, [b], [metric])
const distanceMatrixHandler: FunctionHandler = (args, context) => {
  const a = tableAt(args, context, 0);
  if (isSpreadsheetErrorValue(a)) return a;
  const b = isLeftOut(args, 1) ? undefined : tableAt(args, context, 1);
  if (isSpreadsheetErrorValue(b)) return b;
  const metric = metricArg(args, context, 2);
  return isSpreadsheetErrorValue(metric) ? metric : distanceMatrix(a, b, metric);
};

// MAHALANOBIS(x, data)
const mahalanobisHandler: FunctionHandler = (args, context) => {
  const x = tableAt(args, context, 0);
  if (isSpreadsheetErrorValue(x)) return x;
  const data = tableAt(args, context, 1);
  return isSpreadsheetErrorValue(data) ? data : mahalanobisColumn(x, data);
};

/** Starting centres given as a block: each cell a number, or #VALUE!. */
function centresArg(args: string[], context: FunctionContext, at: number): Read<Matrix> {
  const grid = cellGrid(args, context, at);
  const read = completeRows(grid);
  if (isSpreadsheetErrorValue(read)) return read;
  return read.rows.length === grid.length ? read.rows : VALUE_ERROR;
}

/** KMEANS's start: the centres at 3, or else the stream the seed at 2 begins. */
function startArg(args: string[], context: FunctionContext): Read<Matrix | (() => number)> {
  if (!isLeftOut(args, 3)) return centresArg(args, context, 3);
  const seed = wholeArg(args, context, 2, DEFAULT_SEED);
  const checked = isSpreadsheetErrorValue(seed) ? seed : sampleSeed(seed);
  return isSpreadsheetErrorValue(checked) ? checked : mersenneTwister(checked);
}

interface Counted {
  data: CompleteRows;
  count: number;
}

/** The table at 0 and the whole count at 1, the table's error first. */
function countedTable(args: string[], context: FunctionContext): Read<Counted> {
  const data = tableAt(args, context, 0);
  if (isSpreadsheetErrorValue(data)) return data;
  const count = wholeArg(args, context, 1);
  return isSpreadsheetErrorValue(count) ? count : { data, count };
}

// KMEANS(data, k, [seed], [init], [part])
const kMeansHandler: FunctionHandler = (args, context) => {
  const counted = countedTable(args, context);
  if (isSpreadsheetErrorValue(counted)) return counted;
  const start = startArg(args, context);
  if (isSpreadsheetErrorValue(start)) return start;
  const part = wordArg(args, context, 4, KMEANS_PARTS, "labels");
  return isSpreadsheetErrorValue(part) ? part : kMeansTable({ ...counted, start, part });
};

// LINKAGE(data, [method], [metric])
const linkageHandler: FunctionHandler = (args, context) => {
  const data = tableAt(args, context, 0);
  if (isSpreadsheetErrorValue(data)) return data;
  const method = wordArg(args, context, 1, LINKAGE_METHODS, "ward");
  if (isSpreadsheetErrorValue(method)) return method;
  const metric = metricArg(args, context, 2);
  return isSpreadsheetErrorValue(metric) ? metric : linkageOf(data, method, metric);
};

// CLUSTERS(data, n_clusters, [method], [metric])
const clustersHandler: FunctionHandler = (args, context) => {
  const counted = countedTable(args, context);
  if (isSpreadsheetErrorValue(counted)) return counted;
  const method = wordArg(args, context, 2, LINKAGE_METHODS, "ward");
  if (isSpreadsheetErrorValue(method)) return method;
  const metric = metricArg(args, context, 3);
  return isSpreadsheetErrorValue(metric) ? metric : clusterColumn(counted.data, counted.count, method, metric);
};

// DBSCAN(data, eps, [min_samples], [metric])
const dbscanHandler: FunctionHandler = (args, context) => {
  const data = tableAt(args, context, 0);
  if (isSpreadsheetErrorValue(data)) return data;
  const eps = numberArg(args, context, 1);
  if (isSpreadsheetErrorValue(eps)) return eps;
  const minSamples = wholeArg(args, context, 2, DEFAULT_MIN_SAMPLES);
  if (isSpreadsheetErrorValue(minSamples)) return minSamples;
  const metric = metricArg(args, context, 3);
  return isSpreadsheetErrorValue(metric) ? metric : dbscanColumn(data, eps, minSamples, metric);
};

const ROWS_NOTE = "over the rows holding a number in every column (a row with a blank, text or logical is left out and answered blank)";
const METRIC_NOTE = 'metric "euclidean" (the default), "sqeuclidean", "cityblock", "chebyshev", "cosine", "correlation", "minkowski:p" or "mahalanobis"';
const CAP_NOTE = "#NUM! past as many row pairs as a sheet has cells, the work growing with the square of the rows";

[
  {
    name: "DISTANCE.MATRIX",
    handler: distanceMatrixHandler,
    minArgs: 1,
    maxArgs: 3,
    description: `Distances between rows as scipy's pdist (laid out square) for a alone, or cdist from each row of a to each row of b, ${ROWS_NOTE}; ${METRIC_NOTE}, Mahalanobis weighing by the inverse sample covariance of a (or of a and b together); ${CAP_NOTE}; spills (not an Excel function)`,
    examples: ["DISTANCE.MATRIX(B2:D20)", 'DISTANCE.MATRIX(B2:D20, F2:H5, "cityblock")', 'DISTANCE.MATRIX(B2:D20, , "minkowski:3")'],
  },
  {
    name: "MAHALANOBIS",
    handler: mahalanobisHandler,
    minArgs: 2,
    maxArgs: 2,
    description: `Each row of x's Mahalanobis distance from the mean of data, weighed by the inverse of data's sample covariance, ${ROWS_NOTE}; #NUM! when that covariance is singular; spills a column beside x (not an Excel function)`,
    examples: ["MAHALANOBIS(B2:D100, B2:D100)", "MAHALANOBIS(F2:H2, B2:D100)"],
  },
  {
    name: "KMEANS",
    handler: kMeansHandler,
    minArgs: 2,
    maxArgs: 5,
    description: `k-means clusters as scikit-learn's KMeans with one start, ${ROWS_NOTE}: Lloyd's iterations until no label changes, from init's k starting centres or else from greedy k-means++ seeded as numpy's RandomState(seed) (seed 0 when left out); part "labels" (the default, from 0, a column beside the rows), "centers" or "inertia"; #NUM! for k below 1 or above the distinct rows; spills (not an Excel function)`,
    examples: ["KMEANS(B2:C100, 3)", "KMEANS(B2:C100, 3, 42)", 'KMEANS(B2:C100, 2, , E2:F3, "centers")'],
  },
  {
    name: "LINKAGE",
    handler: linkageHandler,
    minArgs: 1,
    maxArgs: 3,
    description: `scipy's hierarchical-clustering merge table, a row per merge (the two cluster ids, the distance, the size; a merged cluster numbered n + its row), ${ROWS_NOTE}; method "ward" (the default), "single", "complete", "average", "weighted", "centroid" or "median"; ${METRIC_NOTE}, ward, centroid and median only Euclidean (#VALUE! otherwise); ${CAP_NOTE}; spills (not an Excel function)`,
    examples: ["LINKAGE(B2:D30)", 'LINKAGE(B2:D30, "average", "cityblock")'],
  },
  {
    name: "CLUSTERS",
    handler: clustersHandler,
    minArgs: 2,
    maxArgs: 4,
    description: `Flat clusters from 1, the hierarchical tree cut into at most n_clusters as scipy's fcluster(Z, n, "maxclust"), ${ROWS_NOTE}; method and metric as LINKAGE; ${CAP_NOTE}; spills a column beside the rows (not an Excel function)`,
    examples: ["CLUSTERS(B2:D30, 3)", 'CLUSTERS(B2:D30, 4, "complete", "cosine")'],
  },
  {
    name: "DBSCAN",
    handler: dbscanHandler,
    minArgs: 2,
    maxArgs: 4,
    description: `Density-based clusters as scikit-learn's DBSCAN, from 0, with −1 for noise, ${ROWS_NOTE}: a row is a core row when min_samples rows (5 when left out, itself included) lie within eps of it; ${METRIC_NOTE}; #NUM! for eps not above 0 or min_samples below 1; ${CAP_NOTE}; spills a column beside the rows (not an Excel function)`,
    examples: ["DBSCAN(B2:C200, 0.5)", 'DBSCAN(B2:C200, 1.5, 4, "cityblock")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
