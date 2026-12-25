/**
 * A robust Wald quadratic form exactly, without the coefficients' coordinates adj(G)·S. With S the score rows' sums in
 * the design's whole-number coordinates, each row's weight aᵢ, G the design's whole-number Gram matrix, M = Σ aᵢ·Sᵢ·Sᵢᵀ,
 * T the tested coordinates and U the rest of G's (a two-way panel's indicators among them):
 * vᵀ((G⁻¹·M·G⁻¹)_TT)⁻¹·v = rᵀ·K⁻¹·r with K = [[M, G_{:,U}], [G_{U,:}, 0]] and r = [G_{:,T}·v; 0], and K is singular
 * exactly when that tested block is. One fraction-free elimination of K bordered by r, pivoting within K, leaves det(K)
 * as its last pivot and the bordered determinant as its last entry, each times the same sign, so rᵀ·K⁻¹·r is minus
 * their quotient. Within its own work budget only. Pure.
 */

import { bitLength } from "./dyadic-sum-math";
import { EXACT_WORK_BUDGET, sumOfProducts, wordsOf } from "./exact-scores-math";
import { eliminateBelow, eliminationCost } from "./exact-wald-rank-math";

/** The score rows' sums in the design's coordinates, each row's weight (none for 1), and the design's G. */
export interface BorderedInputs {
  sums: readonly (readonly bigint[])[];
  weights: readonly bigint[] | null;
  gram: readonly (readonly bigint[])[];
}

/** A nonnegative quotient of whole numbers, its denominator positive. */
export interface WholeQuotient {
  numerator: bigint;
  denominator: bigint;
}

const absolute = (value: bigint): bigint => (value < 0n ? -value : value);

const widestBits = (rows: readonly (readonly bigint[])[]): number =>
  rows.reduce((bits, row) => row.reduce((widest, value) => Math.max(widest, bitLength(absolute(value))), bits), 1);

/** Whether forming M and r and eliminating the bordered K are within the work budget, for `tested` coordinates and v. */
export function isBorderedAffordable({ sums, weights, gram }: BorderedInputs, tested: number, v: readonly bigint[]): boolean {
  const size = gram.length;
  const [sumBits, weightBits, gramBits] = [widestBits(sums), weights === null ? 0 : widestBits([weights]), widestBits(gram)];
  const formation = sums.length * size ** 2 * wordsOf(sumBits) * (wordsOf(sumBits) + wordsOf(weightBits)) + size * tested * wordsOf(gramBits);
  const momentBits = 2 * sumBits + weightBits + bitLength(BigInt(sums.length + 1));
  const borderBits = gramBits + widestBits([v]) + bitLength(BigInt(tested + 1));
  const bordered = 2 * size - tested + 1;
  return formation + eliminationCost(bordered, bordered, Math.max(momentBits, gramBits, borderBits)) <= EXACT_WORK_BUDGET;
}

/** M = Σ aᵢ·Sᵢ·Sᵢᵀ. */
function moments({ sums, weights, gram }: BorderedInputs): bigint[][] {
  const weighted = weights === null ? sums : sums.map((row, i) => row.map((value) => value * (weights[i] ?? 0n)));
  return gram.map((_, j) =>
    gram.map((__, l) =>
      sumOfProducts(
        weighted.map((row) => row[j] ?? 0n),
        sums.map((row) => row[l] ?? 0n),
      ),
    ),
  );
}

/** K bordered by r: M's rows with G's untested columns and r, then G's untested rows, then r's row. */
function borderedMatrix(inputs: BorderedInputs, tested: readonly number[], v: readonly bigint[]): bigint[][] {
  const { gram } = inputs;
  const untested = gram.map((_, c) => c).filter((c) => !tested.includes(c));
  const border = gram.map((row) =>
    sumOfProducts(
      tested.map((c) => row[c] ?? 0n),
      v,
    ),
  );
  const zeros = untested.map(() => 0n);
  return [
    ...moments(inputs).map((row, j) => [...row, ...untested.map((u) => gram[j]?.[u] ?? 0n), border[j] ?? 0n]),
    ...untested.map((u) => [...(gram[u] ?? []), ...zeros, 0n]),
    [...border, ...zeros, 0n],
  ];
}

/** rᵀ·K⁻¹·r, for v the tested coefficients in the design's coordinates; null where K, so the tested block, is singular. */
export function borderedQuadratic(inputs: BorderedInputs, tested: readonly number[], v: readonly bigint[]): WholeQuotient | null {
  const rows = borderedMatrix(inputs, tested, v);
  const last = rows.length - 1;
  const state = { previous: 1n };
  const regular = rows.slice(0, last).every((_, at) => {
    const found = rows.findIndex((row, i) => i >= at && i < last && (row[at] ?? 0n) !== 0n);
    if (found === -1) return false;
    [rows[at], rows[found]] = [rows[found] ?? [], rows[at] ?? []];
    eliminateBelow(rows, at, at, state.previous);
    state.previous = rows[at]?.[at] ?? 1n;
    return true;
  });
  if (!regular) return null;
  const corner = rows[last]?.[last] ?? 0n;
  const sign = state.previous < 0n ? -1n : 1n;
  return { numerator: -corner * sign, denominator: state.previous * sign };
}
