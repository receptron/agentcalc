/**
 * The middle of a sandwich covariance as the Gram matrix of rows in the coefficients' coordinates, where a variance is
 * a sum of squares. Cluster sums its factor-weighted design rows within each group and HAC over every run of up to
 * L + 1 neighbours, exactly, before exact-scores-math.ts takes them into those coordinates; HC uses each
 * observation's own row. Past the exact scores' budget, each observation's score is taken into those coordinates in
 * doubles and the group and run sums are exact sums of those doubles. Pure.
 */

import { ROUNDING_ALLOWANCE } from "./collinearity";
import type { DesignSums } from "./exact-scores-math";
import { compensatedDot } from "./compensatedDot";
import { exactSum, partialsSum, productPieces, roundedSum, scaledOf, withTerm } from "./exact-residual-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

const zeros = (size: number): bigint[] => Array.from({ length: size }, () => 0n);

const added = (sum: readonly bigint[], row: readonly bigint[], sign: bigint): bigint[] => sum.map((value, c) => value + sign * (row[c] ?? 0n));

/** The rows summed within each group, `groups` each row's group from 0 to count − 1. */
export function groupSums({ rows, power, denominator }: DesignSums, groups: readonly number[], count: number, size: number): DesignSums {
  const sums = Array.from({ length: count }, () => zeros(size));
  rows.forEach((row, at) => {
    const group = groups[at] ?? 0;
    sums[group] = added(sums[group] ?? zeros(size), row, 1n);
  });
  return { rows: sums, power, denominator };
}

/** The rows summed over every run of up to `span` neighbours that holds one, the ends' shorter runs included: each
 *  run the one before with its next row added and its first taken away. */
export function windowSums({ rows, power, denominator }: DesignSums, span: number, size: number): DesignSums {
  if (span === 1) return { rows: [...rows], power, denominator };
  const state = { sum: zeros(size) };
  const runs = Array.from({ length: rows.length + span - 1 }, (_, end) => {
    const [incoming, outgoing] = [rows[end], rows[end - span]];
    if (incoming) state.sum = added(state.sum, incoming, 1n);
    if (outgoing) state.sum = added(state.sum, outgoing, -1n);
    return state.sum;
  });
  return { rows: runs, power, denominator };
}

/** Each observation's score in the coefficients' coordinates, in doubles: R⁻¹ times basisⱼᵢ eᵢ / Dⱼ, each entry a
 *  compensated dot, so a group's or run's scores can be summed in those coordinates. */
export const floatingScores = (
  basis: readonly number[][],
  squaredLengths: readonly number[],
  residuals: readonly number[],
  inverse: readonly number[][],
): number[][] =>
  residuals.map((residual, row) => {
    const own = basis.map((column, j) => ((column[row] ?? 0) * residual) / (squaredLengths[j] ?? 1));
    return inverse.map((weights) => compensatedDot(weights, own));
  });

/** The rows' exact sum in each coordinate, rounded once, so scores that cancel do so without rounding. */
const exactRowSum = (rows: readonly (readonly number[])[], size: number): number[] =>
  Array.from({ length: size }, (_, c) => exactSum(rows.map((row) => row[c] ?? 0)));

/** Rows of doubles summed within each group. */
export function floatingGroupSums(rows: readonly number[][], groups: readonly number[], count: number, size: number): number[][] {
  const members = Array.from({ length: count }, (): number[][] => []);
  rows.forEach((row, at) => members[groups[at] ?? 0]?.push(row));
  return members.map((group) => exactRowSum(group, size));
}

/** Rows of doubles summed over every run of up to `span` neighbours that holds one, each coordinate's exact running sum
 *  (Shewchuk's partials) taking the next row's value and the first's away, so each run is its exact sum rounded once. */
export function floatingWindowSums(rows: readonly number[][], span: number, size: number): number[][] {
  const state = { partials: Array.from({ length: size }, (): number[] => []) };
  return Array.from({ length: rows.length + span - 1 }, (_, end) => {
    const [incoming, outgoing] = [rows[end], rows[end - span]];
    state.partials = state.partials.map((partials, c) => {
      const added = incoming ? withTerm(partials, incoming[c] ?? 0) : partials;
      return outgoing ? withTerm(added, -(outgoing[c] ?? 0)) : added;
    });
    return state.partials.map(partialsSum);
  });
}

/** Rows of doubles as scaled numbers, for the Gram matrix. */
export const scaledRows = (rows: readonly number[][]): ScaledNumber[][] => rows.map((row) => row.map((value) => scaledOf(value)));

const ZERO_SCORE: ScaledNumber = { mantissa: 0, exponent: 0 };

// A coordinate whose nonzero scores lie within 2^SHARED_SPAN of its largest shares one power-of-two shift: shifted to
// at most 1, a weighted score and its partner stay inside Dekker's range, so Dot2 keeps every product's error.
const SHARED_SPAN = 400;

const powerOf = ({ mantissa, exponent }: ScaledNumber): number => exponent + Math.floor(Math.log2(Math.abs(mantissa)));

/** Each coordinate's largest power among its nonzero scores, or null where they span more than SHARED_SPAN. */
function sharedPowers(rows: readonly ScaledNumber[][], size: number): (number | null)[] {
  return Array.from({ length: size }, (_, c) => {
    const powers = rows
      .map((row) => row[c] ?? ZERO_SCORE)
      .filter(({ mantissa }) => mantissa !== 0)
      .map(powerOf);
    const [top, bottom] = powers.reduce(([high, low], power) => [Math.max(high, power), Math.min(low, power)], [-Infinity, Infinity]);
    if (powers.length === 0) return 0;
    return top - bottom <= SHARED_SPAN ? top + 1 : null;
  });
}

/** Coordinate c of every row as doubles shifted by 2^−shift, exactly: each lies within 2^SHARED_SPAN below 1. */
const shiftedColumn = (rows: readonly ScaledNumber[][], c: number, shift: number): number[] =>
  rows.map((row) => {
    const { mantissa, exponent } = row[c] ?? ZERO_SCORE;
    return timesPowerOfTwo(mantissa, exponent - shift);
  });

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

/** One side of the Gram matrix: its rows, and each coordinate shifted to doubles where it can share one shift. */
interface GramSide {
  rows: readonly ScaledNumber[][];
  shifts: (number | null)[];
  shifted: (number[] | null)[];
}

function gramSide(rows: readonly ScaledNumber[][], size: number): GramSide {
  const shifts = sharedPowers(rows, size);
  return { rows, shifts, shifted: shifts.map((shift, c) => (shift === null ? null : shiftedColumn(rows, c, shift))) };
}

const SMALLEST_NORMAL = 2 ** -1022;

/** Σᵢ left[i][j]·right[i][l], rounded once from each product's exact pieces. */
const piecesEntry = (left: GramSide, right: GramSide, j: number, l: number): number =>
  roundedSum(left.rows.flatMap((row, i) => productPieces(entryAt(row, j), entryAt(right.rows[i] ?? [], l))));

/** Σᵢ left[i][j]·right[i][l]: by Dot2 on the two coordinates shifted by powers of two where each can share one and the
 *  shift back lands on a normal double, so only the restoring can round again; else from each product's exact pieces. */
function gramEntry(left: GramSide, right: GramSide, j: number, l: number): number {
  const [u, v] = [left.shifted[j], right.shifted[l]];
  if (!u || !v) return piecesEntry(left, right, j, l);
  const shifted = compensatedDot(u, v);
  const restored = timesPowerOfTwo(shifted, (left.shifts[j] ?? 0) + (right.shifts[l] ?? 0));
  return shifted === 0 || Math.abs(restored) >= SMALLEST_NORMAL ? restored : piecesEntry(left, right, j, l);
}

/** Σᵢ ωᵢ uᵢuᵢᵀ times `factor`, the upper triangle summed with its roundings carried and mirrored: rows whose scores are
 *  parallel give a matrix of rank one to rounding, however many there are. */
export function weightedGram(rows: readonly ScaledNumber[][], weights: readonly number[], size: number, factor: number): number[][] {
  const [left, right] = [gramSide(weightedRows(rows, weights, factor), size), gramSide(rows, size)];
  const upper = Array.from({ length: size }, (_, j) => Array.from({ length: size }, (_cell, l) => (l < j ? 0 : gramEntry(left, right, j, l))));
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

/** A weight of 1 for each of `count` rows. */
export const unitWeights = (count: number): number[] => Array.from({ length: count }, () => 1);
