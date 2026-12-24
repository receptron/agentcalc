/**
 * The middle of a sandwich covariance as the Gram matrix of rows in the coefficients' coordinates, where a variance is
 * a sum of squares. Cluster sums its factor-weighted design rows within each group and HAC over every run of up to
 * L + 1 neighbours, exactly, before exact-scores-math.ts takes them into those coordinates; HC uses each
 * observation's own row. Pure.
 */

import { ROUNDING_ALLOWANCE } from "./collinearity";
import type { DesignSums } from "./exact-scores-math";
import type { ScaledNumber } from "./scaledNumber";
import { scaledOf, wideSumOfProducts } from "./wide-sum-math";

const zeros = (size: number): bigint[] => Array.from({ length: size }, () => 0n);

const added = (sum: readonly bigint[], row: readonly bigint[], sign: bigint): bigint[] => sum.map((value, c) => value + sign * (row[c] ?? 0n));

/** The rows summed within each group, `groups` each row's group from 0 to count − 1. */
export function groupSums({ rows, power }: DesignSums, groups: readonly number[], count: number, size: number): DesignSums {
  const sums = Array.from({ length: count }, () => zeros(size));
  rows.forEach((row, at) => {
    const group = groups[at] ?? 0;
    sums[group] = added(sums[group] ?? zeros(size), row, 1n);
  });
  return { rows: sums, power };
}

/** The rows summed over every run of up to `span` neighbours that holds one, the ends' shorter runs included: each
 *  run the one before with its next row added and its first taken away. */
export function windowSums({ rows, power }: DesignSums, span: number, size: number): DesignSums {
  if (span === 1) return { rows: [...rows], power };
  const state = { sum: zeros(size) };
  const runs = Array.from({ length: rows.length + span - 1 }, (_, end) => {
    const [incoming, outgoing] = [rows[end], rows[end - span]];
    if (incoming) state.sum = added(state.sum, incoming, 1n);
    if (outgoing) state.sum = added(state.sum, outgoing, -1n);
    return state.sum;
  });
  return { rows: runs, power };
}

// Inside 2^±SAFE_POWER a factor, a weight and two scores multiply, and sum over any count of rows, within the
// normal doubles.
const SAFE_POWER = 240;

const isSafe = (mantissa: number, exponent: number): boolean => mantissa === 0 || Math.abs(exponent + Math.log2(Math.abs(mantissa))) < SAFE_POWER;

/** Whether every score, weight and the factor lies where plain doubles keep their products' digits. */
const isPlainSafe = (rows: readonly ScaledNumber[][], weights: readonly number[], factor: number): boolean =>
  [factor, ...weights].every((value) => isSafe(value, 0)) && rows.every((row) => row.every((score) => isSafe(score.mantissa, score.exponent)));

/** A score inside 2^±SAFE_POWER as a double: its mantissa and exponent are each well inside the range, so the product
 *  is exact. */
const safeValue = (score: ScaledNumber): number => score.mantissa * 2 ** score.exponent;

const plainGram = (rows: readonly number[][], weights: readonly number[], size: number, factor: number): number[][] =>
  Array.from({ length: size }, (_, j) =>
    Array.from({ length: size }, (_cell, l) => rows.reduce((sum, row, i) => sum + factor * (weights[i] ?? 0) * (row[j] ?? 0) * (row[l] ?? 0), 0)),
  );

const ZERO_SCORE: ScaledNumber = { mantissa: 0, exponent: 0 };

const carriedGram = (rows: readonly ScaledNumber[][], weights: readonly number[], size: number, factor: number): number[][] =>
  Array.from({ length: size }, (_, j) =>
    Array.from({ length: size }, (_cell, l) =>
      wideSumOfProducts(rows.map((row, i) => [scaledOf(factor), scaledOf(weights[i] ?? 0), row[j] ?? ZERO_SCORE, row[l] ?? ZERO_SCORE])),
    ),
  );

/** Σᵢ ωᵢ uᵢuᵢᵀ times `factor`: in doubles where every term lies safely inside their range, else with the exponent
 *  carried apart, so no product or partial sum leaves the doubles where the answer does not. */
export const weightedGram = (rows: readonly ScaledNumber[][], weights: readonly number[], size: number, factor: number): number[][] =>
  isPlainSafe(rows, weights, factor)
    ? plainGram(
        rows.map((row) => row.map(safeValue)),
        weights,
        size,
        factor,
      )
    : carriedGram(rows, weights, size, factor);

/** The block as correlations, each entry over the square roots of its two variances, so its scale cannot overflow or
 *  underflow the elimination; null where a variance is not positive and finite. */
function correlationsOf(block: readonly number[][]): number[][] | null {
  const roots = block.map((row, k) => Math.sqrt(row[k] ?? 0));
  if (!roots.every((root) => root > 0 && Number.isFinite(root))) return null;
  return block.map((row, j) => row.map((value, l) => value / (roots[j] ?? 1) / (roots[l] ?? 1)));
}

const largestDiagonal = (m: readonly number[][]): number => m.reduce((best, row, k) => ((row[k] ?? 0) > (m[best]?.[best] ?? 0) ? k : best), 0);

/** m with row and column `at` eliminated: the Schur complement on that pivot. */
function eliminated(m: readonly number[][], at: number): number[][] {
  const pivot = m[at]?.[at] ?? 0;
  const rest = m.map((_, k) => k).filter((k) => k !== at);
  return rest.map((j) => rest.map((l) => (m[j]?.[l] ?? 0) - ((m[j]?.[at] ?? 0) * (m[at]?.[l] ?? 0)) / pivot));
}

/** Whether correlations are singular to rounding: eliminated largest pivot first, a pivot within the rounding a unit
 *  diagonal allows is 0. */
function isCorrelationSingular(m: readonly number[][], size: number): boolean {
  if (m.length === 0) return false;
  const at = largestDiagonal(m);
  if (!((m[at]?.[at] ?? 0) > ROUNDING_ALLOWANCE * size * Number.EPSILON)) return true;
  return isCorrelationSingular(eliminated(m, at), size);
}

/** Whether a covariance block is singular to rounding: a variance that is not positive, or, as correlations eliminated
 *  largest pivot first, a pivot no larger than rounding. A Gram matrix of rank below its size has such a pivot,
 *  wherever rounding left it. */
export function isSingularToRounding(block: readonly number[][]): boolean {
  const correlations = correlationsOf(block);
  return correlations === null || isCorrelationSingular(correlations, block.length);
}
