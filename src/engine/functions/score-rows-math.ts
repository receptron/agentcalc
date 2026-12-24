/**
 * The rows a sandwich covariance's middle is the Gram matrix of, from LINEST's orthogonalisation (basis, squared
 * lengths D, unit upper-triangular R). A row is summed in the basis' coordinates, where the data cancel: each
 * coordinate the exact sum of basisⱼᵢ · factorᵢ, as partials, with nothing divided yet. It is then taken into the
 * coefficients' coordinates by the weights R⁻¹ⱼ / D, where a variance is a sum of squares, so a small one is not lost
 * among larger terms that cancel, and a sum that is exactly 0 stays 0. Pure.
 */

import { ROUNDING_ALLOWANCE } from "./collinearity";
import { compensatedDot, productWithError } from "./compensatedDot";
import { withValue } from "./exact-sum-math";
import type { Orthogonalised } from "./linest-math";
import { unitUpperInverse } from "./linest-math";
import { wideSumOfProducts } from "./wide-sum-math";

/** A fit's orthogonal basis, its squared lengths D and its unit upper-triangular R. */
export type BasisFit = Pick<Orthogonalised, "basis" | "squaredLengths" | "r">;

/** A row in the basis' coordinates: each coordinate's exact sum, as partials. */
export type BasisRow = number[][];

/** Each observation's row: basisⱼᵢ · factorᵢ, each product exactly as its rounded value and error. */
export const basisRows = (fit: BasisFit, factors: readonly number[]): BasisRow[] =>
  factors.map((factor, row) => fit.basis.map((column) => productWithError(column[row] ?? 0, factor).reduce<number[]>(withValue, [])));

const emptyRow = (size: number): BasisRow => Array.from({ length: size }, () => []);

/** `sum` with `row` added exactly, or taken away when `sign` is −1. */
const withRow = (sum: BasisRow, row: BasisRow, sign: number): BasisRow =>
  sum.map((partials, j) => (row[j] ?? []).reduce((kept, value) => withValue(kept, sign * value), partials));

/** The rows summed within each group, `groups` each row's group from 0 to count − 1. */
export function groupRows(rows: readonly BasisRow[], groups: readonly number[], count: number, size: number): BasisRow[] {
  const sums = Array.from({ length: count }, () => emptyRow(size));
  rows.forEach((row, at) => {
    const group = groups[at] ?? 0;
    sums[group] = withRow(sums[group] ?? emptyRow(size), row, 1);
  });
  return sums;
}

/** The rows summed over every run of up to `span` neighbours that holds one, the ends' shorter runs included, each run
 *  the one before with its next row added and its first taken away, exactly. */
export function windowRows(rows: readonly BasisRow[], span: number, size: number): BasisRow[] {
  if (span === 1) return [...rows];
  const state = { sum: emptyRow(size) };
  return Array.from({ length: rows.length + span - 1 }, (_, end) => {
    const incoming = rows[end];
    const outgoing = rows[end - span];
    if (incoming) state.sum = withRow(state.sum, incoming, 1);
    if (outgoing) state.sum = withRow(state.sum, outgoing, -1);
    return state.sum;
  });
}

/** The weights R⁻¹ⱼ / Dⱼ that take a row in the basis' coordinates into the coefficients'. */
const transformWeights = (fit: BasisFit): number[][] => unitUpperInverse(fit.r).map((row) => row.map((entry, j) => entry / (fit.squaredLengths[j] ?? 1)));

/** Each observation's influence on each coefficient, Σⱼ R⁻¹ⱼ basisⱼᵢ / Dⱼ, a row of (XᵀX)⁻¹Xᵀ. One within the rounding
 *  its terms' sizes allow is 0: the design cannot tell it from 0, and squared beside a large residual it would be
 *  read as a variance. */
export function influenceRows(fit: BasisFit, count: number): number[][] {
  const weights = transformWeights(fit);
  const roundingShare = ROUNDING_ALLOWANCE * weights.length * Number.EPSILON;
  return Array.from({ length: count }, (_, row) => {
    const entries = fit.basis.map((column) => column[row] ?? 0);
    return weights.map((coordinate) => {
      const influence = compensatedDot(coordinate, entries);
      const reach = entries.reduce((sum, entry, j) => sum + Math.abs((coordinate[j] ?? 0) * entry), 0);
      return Math.abs(influence) <= roundingShare * reach ? 0 : influence;
    });
  });
}

/** Each row taken into the coefficients' coordinates by the weights R⁻¹ⱼ / Dⱼ, in one compensated dot product per
 *  coordinate over the row's partials. */
export function coefficientRows(fit: BasisFit, rows: readonly BasisRow[]): number[][] {
  const weights = transformWeights(fit);
  return rows.map((row) => {
    const values = row.flat();
    const owners = row.flatMap((partials, j) => partials.map(() => j));
    return weights.map((coordinate) =>
      compensatedDot(
        owners.map((j) => coordinate[j] ?? 0),
        values,
      ),
    );
  });
}

// Below 2^SAFE_POWER no product of the entries, nor their sum over every row, can pass the largest double.
const SAFE_POWER = 1000;

const largestOf = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);

/** Whether every term factor · ωᵢ · uᵢⱼ · uᵢₗ, and their sum, stays below the largest double. */
function cannotOverflow(rows: readonly number[][], weights: readonly number[], factor: number): boolean {
  const columnLargest = largestOf(rows.map(largestOf));
  const bound = Math.log2(Math.abs(factor)) + Math.log2(largestOf(weights)) + 2 * Math.log2(columnLargest) + Math.log2(rows.length);
  return !(bound >= SAFE_POWER);
}

/** Σᵢ ωᵢ uᵢuᵢᵀ times `factor`: summed in doubles where nothing can overflow, else with the exponent carried apart, so
 *  no product or partial sum passes the largest double where the answer does not. */
export function weightedGram(rows: readonly number[][], weights: readonly number[], size: number, factor: number): number[][] {
  const plain = cannotOverflow(rows, weights, factor);
  return Array.from({ length: size }, (_, j) =>
    Array.from({ length: size }, (_cell, l) =>
      plain
        ? rows.reduce((sum, row, i) => sum + factor * (weights[i] ?? 0) * (row[j] ?? 0) * (row[l] ?? 0), 0)
        : wideSumOfProducts(rows.map((row, i) => [factor, weights[i] ?? 0, row[j] ?? 0, row[l] ?? 0])),
    ),
  );
}

/** The block with its first row and column eliminated: the Schur complement after the first pivot. */
const eliminatedFirst = (block: readonly number[][]): number[][] => {
  const pivot = block[0]?.[0] ?? 0;
  return block.slice(1).map((row) => row.slice(1).map((value, col) => value - ((row[0] ?? 0) * (block[0]?.[col + 1] ?? 0)) / pivot));
};

/** Whether a covariance block is singular to rounding: eliminated in order, a pivot no larger than the rounding of its
 *  coordinate's own variance is 0. A Gram matrix of rank below its size has such a pivot, wherever rounding left it. */
export function isSingularToRounding(block: readonly number[][], variances = block.map((row, k) => row[k] ?? 0), size = block.length): boolean {
  if (block.length === 0) return false;
  const pivot = block[0]?.[0] ?? 0;
  if (!(pivot > ROUNDING_ALLOWANCE * size * Number.EPSILON * Math.abs(variances[0] ?? 0)) || pivot === 0) return true;
  return isSingularToRounding(eliminatedFirst(block), variances.slice(1), size);
}
