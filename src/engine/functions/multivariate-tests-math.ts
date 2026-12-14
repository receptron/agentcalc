/**
 * Hotelling's T², Box's M and Mauchly's sphericity test, as pingouin's multivariate_ttest, box_m and
 * sphericity(method="mauchly") compute them. Each covariance is decided positive definite through its
 * Cholesky factor (#NUM! otherwise), where pingouin takes a pseudo-inverse or a determinant. Pure.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { chiSquareUpper, fUpper } from "./distribution-families-math";
import { multiply, type Matrix } from "./matrix-math";
import {
  columnMeans,
  columnScales,
  compensatedSum,
  definite,
  powerOfTwoScale,
  rescaledColumns,
  sampleCovariance,
  translated,
} from "./multivariate-sample-math";

type Read<T> = T | SpreadsheetError;

/** Hotelling's statistic, its F and degrees of freedom, and the p-value. */
export interface HotellingTest {
  t2: number;
  f: number;
  df1: number;
  df2: number;
  pvalue: number;
}

/** A chi-square statistic, its degrees of freedom and p-value; for Mauchly's test also W. */
export interface ChiSquareTest {
  w?: number;
  chisq: number;
  df: number;
  pvalue: number;
}

const difference = (left: readonly number[], right: readonly number[]): number[] => left.map((value, at) => value - (right[at] ?? 0));
const scaled = (matrix: Matrix, factor: number): Matrix => matrix.map((row) => row.map((value) => value * factor));

/** Whether n observations leave no degrees of freedom for k variables: checked before any covariance is built. */
const noDegreesLeft = (n: number, variables: readonly (readonly number[])[]): boolean => n - (variables[0]?.length ?? 0) <= 0;

/** T² = diffᵀ·A⁻¹·diff, then F = T²·(n − k)/(k(n − 1)) on k and n − k degrees of freedom. */
function hotellingFrom(diff: readonly number[], spread: Matrix, n: number): Read<HotellingTest> {
  const k = diff.length;
  const factor = definite(spread, true);
  if (isSpreadsheetErrorValue(factor)) return factor;
  const t2 = factor.quadratic(diff);
  const f = t2 * ((n - k) / (k * (n - 1)));
  return { t2, f, df1: k, df2: n - k, pvalue: fUpper(f, k, n - k) };
}

/** A sample's first row and its rows' mean offset from it: the mean, kept in two parts so that a spread
 *  far smaller than the values is not rounded into them. */
function centreOf(rows: readonly (readonly number[])[]): { origin: number[]; offset: number[] } {
  const origin = [...(rows[0] ?? [])];
  return { origin, offset: columnMeans(translated(rows, origin)) };
}

/** Each block's columns divided by one power-of-two scale per column: exact, and T² does not change. */
function scaledBlocks(blocks: readonly (readonly (readonly number[])[])[]): number[][][] {
  const scales = columnScales(blocks);
  return blocks.map((rows) => rescaledColumns(rows, scales));
}

/** The one-sample test that the column means are `mu`. */
export function hotellingOneSample(x: readonly number[][], mu: readonly number[]): Read<HotellingTest> {
  if (x.length < 2 || noDegreesLeft(x.length, x)) return DIV_ZERO_ERROR;
  const [rows = [], [centre = []] = []] = scaledBlocks([x, [mu]]);
  const { origin, offset } = centreOf(rows);
  return hotellingFrom(difference(offset, difference(centre, origin)), scaled(sampleCovariance(rows), 1 / rows.length), rows.length);
}

/** The paired test: the one-sample test of the row differences against 0, both sides scaled alike first so
 *  that the differences cannot overflow. */
export function hotellingPaired(x: readonly number[][], y: readonly number[][]): Read<HotellingTest> {
  const scales = columnScales([x, y]);
  const [xs, ys] = [rescaledColumns(x, scales), rescaledColumns(y, scales)];
  return hotellingOneSample(
    xs.map((row, at) => difference(row, ys[at] ?? [])),
    (x[0] ?? []).map(() => 0),
  );
}

/** The two-sample test with the pooled covariance, n = nx + ny − 1 as pingouin counts it. */
export function hotellingTwoSample(x: readonly number[][], y: readonly number[][]): Read<HotellingTest> {
  const [nx, ny] = [x.length, y.length];
  if (nx < 2 || ny < 2 || noDegreesLeft(nx + ny - 1, x)) return DIV_ZERO_ERROR;
  const [xs = [], ys = []] = scaledBlocks([x, y]);
  const [sx, sy] = [sampleCovariance(xs), sampleCovariance(ys)];
  const pooled = sx.map((row, i) => row.map((value, j) => ((nx - 1) * value + (ny - 1) * (sy[i]?.[j] ?? 0)) / (nx + ny - 2)));
  const [cx, cy] = [centreOf(xs), centreOf(ys)];
  const diff = difference(cx.origin, cy.origin).map((value, at) => value + ((cx.offset[at] ?? 0) - (cy.offset[at] ?? 0)));
  return hotellingFrom(diff, scaled(pooled, 1 / nx + 1 / ny), nx + ny - 1);
}

/** Box's C: one form for groups of equal size, another for unequal ones, as pingouin branches. */
function boxCorrection(sizes: readonly number[], p: number): number {
  const g = sizes.length;
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const polynomial = 2 * p * p + 3 * p - 1;
  if (sizes.every((size) => size === sizes[0])) return ((g + 1) * polynomial) / (6 * g * (p + 1) * (total / g - 1));
  const reciprocals = sizes.reduce((sum, size) => sum + 1 / (size - 1), 0);
  return (polynomial / (6 * (p + 1) * (g - 1))) * (reciprocals - 1 / (total - g));
}

/** A covariance held as a matrix of entries divided by s_i·s_j, with the power-of-two scales s. */
interface ScaledCovariance {
  matrix: Matrix;
  scales: number[];
}

/** ln det of a scaled covariance: its matrix's, plus 2·Σ ln s. */
function logDeterminantOf({ matrix, scales }: ScaledCovariance): Read<number> {
  const factor = definite(matrix, true);
  return isSpreadsheetErrorValue(factor) ? factor : factor.logDeterminant + 2 * scales.reduce((sum, scale) => sum + Math.log(scale), 0);
}

/** Each group's covariance at its own scale, so that a group far smaller than another keeps its spread. */
const groupCovariances = (groups: readonly number[][][]): ScaledCovariance[] =>
  groups.map((rows) => {
    const scales = columnScales([rows]);
    return { matrix: sampleCovariance(rescaledColumns(rows, scales)), scales };
  });

/** The pooled covariance Σ (n_g − 1)·S_g / (N − g), at the largest of the groups' scales per column. */
function pooledCovariance(covariances: readonly ScaledCovariance[], sizes: readonly number[]): ScaledCovariance {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const scales = (covariances[0]?.scales ?? []).map((_scale, col) => covariances.reduce((most, covariance) => Math.max(most, covariance.scales[col] ?? 1), 0));
  // The first group's entry plus weighted departures from it: identical covariances pool to exactly themselves.
  const atPooledScale = (at: number, i: number, j: number): number => {
    const own = covariances[at]?.scales ?? [];
    return ((own[i] ?? 1) / (scales[i] ?? 1)) * ((own[j] ?? 1) / (scales[j] ?? 1)) * (covariances[at]?.matrix[i]?.[j] ?? 0);
  };
  const pooledEntry = (i: number, j: number): number => {
    const first = atPooledScale(0, i, j);
    const departures = covariances.map((_covariance, at) => ((sizes[at] ?? 0) - 1) * (atPooledScale(at, i, j) - first));
    return first + compensatedSum(departures) / (total - sizes.length);
  };
  const matrix = scales.map((_row, i) => scales.map((_col, j) => pooledEntry(i, j)));
  return { matrix, scales };
}

/** Box's M test that every group's covariance matrix is the same; `groups` holds each group's rows. A group of
 *  p rows or fewer has a singular covariance, #NUM! however rounding leaves its Cholesky pivots. */
export function boxM(groups: readonly number[][][]): Read<ChiSquareTest> {
  const p = groups[0]?.[0]?.length ?? 0;
  if (groups.length < 2 || groups.some((rows) => rows.length < 2)) return DIV_ZERO_ERROR;
  if (groups.some((rows) => rows.length <= p)) return NUM_ERROR;
  const sizes = groups.map((rows) => rows.length);
  const covariances = groupCovariances(groups);
  const read = [pooledCovariance(covariances, sizes), ...covariances].map(logDeterminantOf);
  const failed = read.find(isSpreadsheetErrorValue);
  if (failed !== undefined && isSpreadsheetErrorValue(failed)) return failed;
  const logs = read.filter((value): value is number => typeof value === "number");
  const [pooledLog = 0, ...groupLogs] = logs;
  // ln M is at most 0 (ln det is concave and the pooled covariance a weighted mean); only rounding lifts it.
  const logM = Math.min(0, compensatedSum(groupLogs.map((logDet, at) => (((sizes[at] ?? 0) - 1) / 2) * (logDet - pooledLog))));
  const chisq = -2 * (1 - boxCorrection(sizes, p)) * logM;
  const df = (p * (p + 1) * (groups.length - 1)) / 2;
  return { chisq, df, pvalue: chiSquareUpper(chisq, df) };
}

/** Orthonormal Helmert contrasts for k conditions: a k × (k − 1) matrix with orthonormal columns, each
 *  orthogonal to the constant. Mauchly's W is the same for any such basis. */
export function helmertContrasts(k: number): Matrix {
  return Array.from({ length: k }, (_row, i) =>
    Array.from({ length: k - 1 }, (_col, j) => {
      const norm = Math.sqrt((j + 1) * (j + 2));
      if (i <= j) return 1 / norm;
      return i === j + 1 ? -(j + 1) / norm : 0;
    }),
  );
}

/** Mauchly's test of sphericity of the columns (repeated measures, one row per subject), with R's
 *  second-order p-value as pingouin computes it. Fewer than three columns is #DIV/0!: sphericity holds. Each
 *  row is taken less its first condition (the contrasts ignore a constant, so a subject's offset goes exactly)
 *  and projected before the covariance. Fewer subjects than columns leave that covariance singular, #NUM!. */
export function mauchly(rows: readonly number[][]): Read<ChiSquareTest> {
  const k = rows[0]?.length ?? 0;
  const d = k - 1;
  const residualDf = rows.length - 1;
  if (d < 2 || residualDf < 1) return DIV_ZERO_ERROR;
  if (residualDf < d) return NUM_ERROR;
  const withinRows = rows.map((row) => row.map((value) => value - (row[0] ?? 0)));
  const relative = translated(withinRows, withinRows[0] ?? []);
  const scale = powerOfTwoScale(relative.flat());
  const projected = multiply(
    relative.map((row) => row.map((value) => value / scale)),
    helmertContrasts(k),
  );
  if (isSpreadsheetErrorValue(projected)) return projected;
  const m = sampleCovariance(projected);
  const factor = definite(m);
  if (isSpreadsheetErrorValue(factor)) return factor;
  const traceOverD = m.reduce((sum, row, i) => sum + (row[i] ?? 0), 0) / d;
  // ln W is at most 0 (the eigenvalues' geometric mean never exceeds their mean); only rounding lifts it.
  const logW = Math.min(0, factor.logDeterminant - d * Math.log(traceOverD));
  const f = 1 - (2 * d * d + d + 2) / (6 * d * residualDf);
  const w2 = ((d + 2) * (d - 1) * (d - 2) * (2 * d ** 3 + 6 * d * d + 3 * k + 2)) / (288 * (residualDf * d * f) ** 2);
  const chisq = -residualDf * f * logW;
  const df = (d * (d + 1)) / 2 - 1;
  const [p1, p2] = [chiSquareUpper(chisq, df), chiSquareUpper(chisq, df + 4)];
  // The second-order term can carry pingouin's approximation past 1; a probability stops there.
  return { w: Math.exp(logW), chisq, df, pvalue: Math.min(1, p1 + w2 * (p2 - p1)) };
}
