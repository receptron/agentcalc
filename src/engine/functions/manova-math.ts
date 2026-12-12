/**
 * MANOVA's rule: the one-way multivariate analysis of variance of response columns across groups, as
 * statsmodels' MANOVA(…).mv_test() answers the group term. E is the error (within-group) SSCP matrix and H
 * the hypothesis (between-group) one; the four statistics come from the eigenvalues λ of E⁻¹H, and their F
 * approximations follow statsmodels' multivariate_stats line for line. Pure.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fUpper } from "./distribution-families-math";
import { symmetricEigen } from "./eigen-math";
import { transpose } from "./linear-algebra-math";
import { multiply, type Matrix } from "./matrix-math";
import { sampleMean } from "./sampleMean";

type Read<T> = T | SpreadsheetError;

const HEADER: CellValue[] = ["", "Value", "Num DF", "Den DF", "F Value", "Pr > F"];
const MIN_GROUPS = 2;
// statsmodels' multivariate_stats drops the eigenvalues of (E + H)⁻¹H at or below this.
const EIGEN_TOLERANCE = 1e-8;
// E at unit diagonal whose smallest eigenvalue is this small beside its largest is singular: collinear
// responses, or fewer error degrees of freedom than responses, leave only rounding there.
const SINGULAR_TOLERANCE = 1e-10;

/** The sizes the approximations use: responses p, hypothesis rank q, error degrees of freedom v. */
interface Sizes {
  p: number;
  q: number;
  v: number;
}

/** One statistic's row: its value, degrees of freedom and F. */
interface Statistic {
  name: string;
  value: number;
  numerator: number;
  denominator: number;
  f: number;
}

const outer = (vector: readonly number[], weight: number): Matrix => vector.map((left) => vector.map((right) => weight * left * right));

const added = (left: Matrix, right: Matrix): Matrix => left.map((row, i) => row.map((value, j) => value + (right[i]?.[j] ?? 0)));

const columnMeans = (rows: readonly number[][]): number[] => transpose(rows.map((row) => [...row])).map(sampleMean);

/** Σ weight · d dᵀ over the deviations d, from a zero matrix of their width. */
const sumOfOuters = (deviations: readonly number[][], weights: readonly number[], width: number): Matrix =>
  deviations.reduce(
    (sum, deviation, index) => added(sum, outer(deviation, weights[index] ?? 0)),
    outer(
      Array.from({ length: width }, () => 0),
      0,
    ),
  );

/** The error and hypothesis SSCP matrices of rows coded by group. */
function sscpMatrices(rows: readonly number[][], codes: readonly number[], groups: number): { error: Matrix; hypothesis: Matrix } {
  const members = Array.from({ length: groups }, (_, group) => rows.filter((_row, index) => codes[index] === group));
  const means = members.map(columnMeans);
  const grand = columnMeans(rows);
  const withinGroup = rows.map((row, index) => row.map((value, j) => value - (means[codes[index] ?? 0]?.[j] ?? 0)));
  const betweenGroups = means.map((mean) => mean.map((value, j) => value - (grand[j] ?? 0)));
  return {
    error: sumOfOuters(
      withinGroup,
      withinGroup.map(() => 1),
      grand.length,
    ),
    hypothesis: sumOfOuters(
      betweenGroups,
      members.map((member) => member.length),
      grand.length,
    ),
  };
}

const scaled = (matrix: Matrix, scales: readonly number[]): Matrix =>
  matrix.map((row, i) => row.map((value, j) => value * (scales[i] ?? 0) * (scales[j] ?? 0)));

/** E^-1/2 from E's eigen decomposition; #NUM! for an E that is singular. */
function inverseRoot(error: Matrix): Read<Matrix> {
  const eigen = symmetricEigen(error);
  if (isSpreadsheetErrorValue(eigen)) return eigen;
  const largest = eigen.values.at(-1) ?? 0;
  if (!(eigen.values.every((value) => value > SINGULAR_TOLERANCE * largest) && largest > 0)) return NUM_ERROR;
  const columns = transpose(eigen.vectors).map((vector, index) => vector.map((value) => value / Math.sqrt(Math.sqrt(eigen.values[index] ?? 1))));
  return multiply(transpose(columns), columns);
}

/** The eigenvalues λ of E⁻¹H, from the symmetric E^-1/2 H E^-1/2 at unit diagonal of E; #NUM! for E singular. */
function manovaRoots(error: Matrix, hypothesis: Matrix): Read<number[]> {
  if (!error.every((row, index) => (row[index] ?? 0) > 0)) return NUM_ERROR;
  const scales = error.map((row, index) => 1 / Math.sqrt(row[index] ?? 1));
  const root = inverseRoot(scaled(error, scales));
  if (isSpreadsheetErrorValue(root)) return root;
  const product = multiply(root, scaled(hypothesis, scales));
  const middle = isSpreadsheetErrorValue(product) ? product : multiply(product, root);
  if (isSpreadsheetErrorValue(middle)) return middle;
  const eigen = symmetricEigen(middle.map((row, i) => row.map((value, j) => (value + (middle[j]?.[i] ?? 0)) / 2)));
  return isSpreadsheetErrorValue(eigen) ? eigen : eigen.values.map((value) => Math.max(0, value));
}

/** Wilks' lambda: Π 1/(1 + λ), and Rao's F. */
function wilks(roots: readonly number[], { p, q, v }: Sizes): Statistic {
  const value = roots.reduce((product, root) => product / (1 + root), 1);
  const r = v - (p - q + 1) / 2;
  const u = (p * q - 2) / 4;
  const t = p * p + q * q - 5 > 0 ? Math.sqrt((p * p * q * q - 4) / (p * p + q * q - 5)) : 1;
  const [numerator, denominator] = [p * q, r * t - 2 * u];
  const lambda = value ** (1 / t);
  return { name: "Wilks' lambda", value, numerator, denominator, f: (((1 - lambda) / lambda) * denominator) / numerator };
}

/** Pillai's trace: Σ λ/(1 + λ). */
function pillai(roots: readonly number[], { p, q, v }: Sizes): Statistic {
  const value = roots.reduce((sum, root) => sum + root / (1 + root), 0);
  const s = Math.min(p, q);
  const [m, n] = [(Math.abs(p - q) - 1) / 2, (v - p - 1) / 2];
  const [numerator, denominator] = [s * (2 * m + s + 1), s * (2 * n + s + 1)];
  return { name: "Pillai's trace", value, numerator, denominator, f: ((denominator / numerator) * value) / (s - value) };
}

/** The Hotelling-Lawley trace: Σ λ, with McKeon's F when (v − p − 1)/2 is positive. */
function hotellingLawley(roots: readonly number[], { p, q, v }: Sizes): Statistic {
  const value = roots.reduce((sum, root) => sum + root, 0);
  const s = Math.min(p, q);
  const [m, n] = [(Math.abs(p - q) - 1) / 2, (v - p - 1) / 2];
  const name = "Hotelling-Lawley trace";
  if (n <= 0) {
    const [numerator, denominator] = [s * (2 * m + s + 1), s * (s * n + 1)];
    return { name, value, numerator, denominator, f: (denominator / numerator / s) * value };
  }
  const b = ((p + 2 * n) * (q + 2 * n)) / 2 / (2 * n + 1) / (n - 1);
  const [numerator, denominator] = [p * q, 4 + (p * q + 2) / (b - 1)];
  const c = (denominator - 2) / 2 / n;
  return { name, value, numerator, denominator, f: ((denominator / numerator) * value) / c };
}

/** Roy's greatest root: the largest λ (0 when none is left). */
function roy(roots: readonly number[], { p, q, v }: Sizes): Statistic {
  const value = Math.max(0, ...roots);
  const r = Math.max(p, q);
  const [numerator, denominator] = [r, v - r + q];
  return { name: "Roy's greatest root", value, numerator, denominator, f: (denominator / numerator) * value };
}

/** A statistic's row; F and p #NUM! where the approximation leaves no positive degrees of freedom or no finite F. */
function statisticRow({ name, value, numerator, denominator, f }: Statistic): CellValue[] {
  const tested = numerator > 0 && denominator > 0 && Number.isFinite(f) && f >= 0;
  return [name, value, numerator, denominator, tested ? f : NUM_ERROR, tested ? fUpper(f, numerator, denominator) : NUM_ERROR];
}

/** MANOVA: a header row, then Wilks' lambda, Pillai's trace, the Hotelling-Lawley trace and Roy's greatest
 *  root, each with Value, Num DF, Den DF, F Value and Pr > F. Rows are observations, `codes` their group
 *  (0 … groups − 1). Fewer than two groups: #DIV/0!; E singular: #NUM!. */
export function manovaTable(rows: readonly number[][], codes: readonly number[], groups: number): Read<CellValue[][]> {
  if (groups < MIN_GROUPS) return DIV_ZERO_ERROR;
  const { error, hypothesis } = sscpMatrices(rows, codes, groups);
  const roots = manovaRoots(error, hypothesis);
  if (isSpreadsheetErrorValue(roots)) return roots;
  const kept = roots.filter((root) => root / (1 + root) > EIGEN_TOLERANCE);
  const sizes: Sizes = { p: rows[0]?.length ?? 0, q: groups - 1, v: rows.length - groups };
  return [HEADER, ...[wilks, pillai, hotellingLawley, roy].map((statistic) => statisticRow(statistic(kept, sizes)))];
}
