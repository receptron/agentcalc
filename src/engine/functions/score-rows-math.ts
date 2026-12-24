/**
 * The middle of a sandwich covariance as the Gram matrix of rows in the coefficients' coordinates, where a variance is
 * a sum of squares. Cluster sums its factor-weighted design rows within each group and HAC over every run of up to
 * L + 1 neighbours, exactly, before exact-scores-math.ts takes them into those coordinates; HC uses each
 * observation's own row. Pure.
 */

import { ROUNDING_ALLOWANCE } from "./collinearity";
import type { DesignSums } from "./exact-scores-math";
import { compensatedDot } from "./compensatedDot";
import { productPieces, roundedSum, scaledOf } from "./exact-residual-math";
import type { ScaledNumber } from "./scaledNumber";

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

const ZERO_SCORE: ScaledNumber = { mantissa: 0, exponent: 0 };

// Inside 2^±SAFE_POWER two weighted scores multiply, and sum over any count of rows, within the normal doubles.
const SAFE_POWER = 240;

const isSafe = ({ mantissa, exponent }: ScaledNumber): boolean => mantissa === 0 || Math.abs(exponent + Math.log2(Math.abs(mantissa))) < SAFE_POWER;

/** A score inside 2^±SAFE_POWER as a double: its mantissa and exponent are each well inside the range, so the product
 *  is exact. */
const safeValue = (score: ScaledNumber): number => score.mantissa * 2 ** score.exponent;

/** Each row times factor·ωᵢ, the left side of each product. */
const weightedRows = (rows: readonly ScaledNumber[][], weights: readonly number[], factor: number): ScaledNumber[][] =>
  rows.map((row, i) => {
    const weight = factor * (weights[i] ?? 0);
    return row.map(({ mantissa, exponent }) => ({ mantissa: mantissa * weight, exponent }));
  });

const entryAt = (row: readonly ScaledNumber[], column: number): ScaledNumber => {
  const { mantissa, exponent } = row[column] ?? ZERO_SCORE;
  return scaledOf(mantissa, exponent);
};

const plainRows = (rows: readonly ScaledNumber[][]): number[][] | null =>
  rows.every((row) => row.every(isSafe)) ? rows.map((row) => row.map(safeValue)) : null;

interface GramSides {
  left: readonly ScaledNumber[][];
  right: readonly ScaledNumber[][];
  plain: { left: number[][]; right: number[][] } | null;
}

/** Σᵢ left[i][j]·right[i][l]: as if in twice a double's precision where every entry is safely inside the range, else
 *  rounded once from each product's exact pieces. */
function gramEntry({ left, right, plain }: GramSides, j: number, l: number): number {
  if (plain !== null)
    return compensatedDot(
      plain.left.map((row) => row[j] ?? 0),
      plain.right.map((row) => row[l] ?? 0),
    );
  return roundedSum(left.flatMap((row, i) => productPieces(entryAt(row, j), entryAt(right[i] ?? [], l))));
}

function gramSides(left: readonly ScaledNumber[][], right: readonly ScaledNumber[][]): GramSides {
  const plainLeft = plainRows(left);
  const plainRight = plainRows(right);
  return { left, right, plain: plainLeft !== null && plainRight !== null ? { left: plainLeft, right: plainRight } : null };
}

/** Σᵢ ωᵢ uᵢuᵢᵀ times `factor`, the upper triangle summed with its roundings carried and mirrored: rows whose scores are
 *  parallel give a matrix of rank one to rounding, however many there are. */
export function weightedGram(rows: readonly ScaledNumber[][], weights: readonly number[], size: number, factor: number): number[][] {
  const sides = gramSides(weightedRows(rows, weights, factor), rows);
  const upper = Array.from({ length: size }, (_, j) => Array.from({ length: size }, (_cell, l) => (l < j ? 0 : gramEntry(sides, j, l))));
  return upper.map((row, j) => row.map((value, l) => (l < j ? (upper[l]?.[j] ?? 0) : value)));
}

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
