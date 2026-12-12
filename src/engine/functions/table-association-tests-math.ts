/**
 * Tests over tables of counts, as statsmodels has them: Cochran's Q (cochrans_q), the linear-by-linear
 * association test (Table.test_ordinal_association, the Cochran-Armitage trend test of a 2×k table), and
 * the Mantel-Haenszel and Breslow-Day tests of stratified 2×2 tables (StratifiedTable). Where statsmodels
 * divides by 0 the answer is #DIV/0!.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { chiSquareUpper } from "./distribution-families-math";
import { dot } from "./projection";
import { zTail } from "./proportion-tests-math";
import { statisticCell, type TestOutcome } from "./testResult";

const sumOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);
const columnsOf = (table: readonly number[][]): number[][] => (table[0] ?? []).map((_, col) => table.map((row) => row[col] ?? 0));

/** COCHRANQ.TEST: rows are subjects, columns treatments, a success any cell equal to the table's
 *  largest value; Q = (k − 1)(k Σ Cⱼ² − T²) / (k T − Σ Rᵢ²) against χ²(k − 1). */
export function cochranQ(table: number[][]): TestOutcome {
  const largest = Math.max(...table.flat());
  const successes = table.map((row) => row.map((cell) => (cell === largest ? 1 : 0)));
  const k = table[0]?.length ?? 0;
  const [rowTotals, columnTotals] = [successes.map(sumOf), columnsOf(successes).map(sumOf)];
  const total = sumOf(rowTotals);
  const statistic = ((k - 1) * (k * dot(columnTotals, columnTotals) - total ** 2)) / (k * total - dot(rowTotals, rowTotals));
  return Number.isFinite(statistic) ? { statistic, pvalue: chiSquareUpper(statistic, k - 1), df: k - 1 } : DIV_ZERO_ERROR;
}

const defaultScores = (count: number): number[] => Array.from({ length: count }, (_, index) => index);

/** A score vector's sum and sum of squares, each count weighted. */
const weighted = (scores: readonly number[], totals: readonly number[]): [number, number] => [
  dot(scores, totals),
  dot(
    scores.map((s) => s * s),
    totals,
  ),
];

/** TREND.TEST: the z of Σ uᵢvⱼnᵢⱼ against its null mean and variance, rows scored 0, 1, … and the
 *  columns by `columnScores` (0, 1, … when null), with the two-sided normal p. */
export function trendTest(table: number[][], columnScores: readonly number[] | null): TestOutcome {
  const rowScores = defaultScores(table.length);
  const scores = columnScores ?? defaultScores(table[0]?.length ?? 0);
  const statistic = dot(
    rowScores,
    table.map((row) => dot(row, scores)),
  );
  const n = sumOf(table.flat());
  const [um, u2m] = weighted(rowScores, table.map(sumOf));
  const [vn, v2n] = weighted(scores, columnsOf(table).map(sumOf));
  const sd = Math.sqrt(((u2m - um ** 2 / n) * (v2n - vn ** 2 / n)) / (n - 1));
  const z = (statistic - (um * vn) / n) / sd;
  return Number.isFinite(z) ? { statistic: z, pvalue: zTail(z, "two-sided") } : DIV_ZERO_ERROR;
}

/** One stratum's 2×2 table [[a, b], [c, d]] and its margins. */
interface Stratum {
  a: number;
  rowA: number;
  colA: number;
  rowB: number;
  colB: number;
  n: number;
  ad: number;
  bc: number;
}

const stratumOf = ([a = 0, b = 0, c = 0, d = 0]: readonly number[]): Stratum => ({
  a,
  rowA: a + b,
  colA: a + c,
  rowB: c + d,
  colB: b + d,
  n: a + b + c + d,
  ad: a * d,
  bc: b * c,
});

/** test_null_odds: (|Σ (a − E a)| − ½ with the correction)² over Σ Var a, against χ²(1). */
function nullOdds(strata: readonly Stratum[], correction: boolean): [number, number] {
  const departure = Math.abs(sumOf(strata.map((s) => s.a - (s.rowA * s.colA) / s.n))) - (correction ? 0.5 : 0);
  const variance = sumOf(strata.map((s) => (s.rowA * s.colA * s.colB * s.rowB) / (s.n ** 2 * (s.n - 1))));
  const statistic = departure ** 2 / variance;
  return [statistic, chiSquareUpper(statistic, 1)];
}

/** test_equal_odds (Breslow-Day): each a against the count the pooled odds ratio r expects of it. */
function equalOdds(strata: readonly Stratum[], r: number): [number, number] {
  const terms = strata.map((s) => {
    const [qa, qb, qc] = [1 - r, r * (s.rowA + s.colA) + (s.n - s.rowA - s.colA), -r * s.rowA * s.colA];
    const expected = (-qb + Math.sqrt(qb ** 2 - 4 * qa * qc)) / (2 * qa);
    const variance = 1 / (1 / expected + 1 / (s.colA - expected) + 1 / (s.rowA - expected) + 1 / (s.n - s.rowA - s.colA + expected));
    return (s.a - expected) ** 2 / variance;
  });
  const statistic = sumOf(terms);
  return [statistic, chiSquareUpper(statistic, strata.length - 1)];
}

const LABELS = ["pooled odds ratio", "statistic", "pvalue", "equal odds statistic", "equal odds pvalue"];

/** MANTELHAENSZEL.TEST: each row a stratum's a, b, c, d; the pooled odds ratio, the Mantel-Haenszel test
 *  that it is 1, and the Breslow-Day test that every stratum shares it, as labelled rows. */
export function mantelHaenszel(rows: readonly number[][], correction: boolean): CellValue[][] | SpreadsheetError {
  const strata = rows.map(stratumOf);
  const r = sumOf(strata.map((s) => s.ad / s.n)) / sumOf(strata.map((s) => s.bc / s.n));
  const values = [r, ...nullOdds(strata, correction), ...equalOdds(strata, r)];
  return LABELS.map((label, index) => [label, statisticCell(values[index] ?? Number.NaN)]);
}
