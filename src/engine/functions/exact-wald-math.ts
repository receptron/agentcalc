/**
 * A robust Wald F from the exact scores rather than from the rounded covariance. The covariance is
 * V = c · 2^w · P·G·P / q², with G = Σᵢ aᵢ·Qᵢ·Qᵢᵀ the whole-number Gram matrix of the score rows' numerators Q (each
 * row's weight aᵢ · 2^w, c the rule's factor), P = diag(2^powerⱼ) and q their common denominator. So the tested block is
 * singular exactly when its G is, which no rounding decides, and bᵀV⁻¹b = q²·2^(2m − w)·vᵀadj(G)v / (c·det(G)·B²) for
 * b = v·2^m·P / B read exactly: one quotient of whole numbers, rounded once. Past that elimination's work budget, the
 * score rows in the design's coordinates decide whether the block is singular, within a budget of their own
 * (exact-wald-rank-math.ts); past both, the doubles' F decides. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { bitLength, roundedToDouble } from "./dyadic-sum-math";
import {
  adjugateAndDeterminant,
  EXACT_WORK_BUDGET,
  sumOfProducts,
  wholeColumn,
  wordsOf,
  type CoefficientNumerators,
  type ExactCoefficients,
} from "./exact-scores-math";
import { isTestedBlockSingular, type ScoreSpan } from "./exact-wald-rank-math";

/** What the exact Wald F reads: the score rows' numerators, each row's weight (none for 1), the factor the Gram matrix
 *  of the rows is multiplied by, the fit's exact coefficients (none where the residuals were given), and the rows
 *  spanning the scores in the design's coordinates, formed only past the budget (none where not available). */
export interface ExactWald {
  numerators: CoefficientNumerators;
  weights: readonly number[] | null;
  factor: number;
  coefficients: ExactCoefficients | null;
  span: (() => ScoreSpan) | null;
}

// The elimination's cost in products of its entries' words, per entry and step.
const ELIMINATION_PRODUCTS = 2;
const WORD_BITS = 64;
// Quotient bits kept before the one rounding, past a double's mantissa and its rounding bit.
const QUOTIENT_BITS = 64;

const absolute = (value: bigint): bigint => (value < 0n ? -value : value);

/** The widest tested numerator's bits. */
const numeratorBits = (rows: readonly bigint[][], tested: readonly number[]): number =>
  rows.reduce((bits, row) => tested.reduce((widest, c) => Math.max(widest, bitLength(absolute(row[c] ?? 0n))), bits), 1);

/** Whether G's t² sums over the rows, and its elimination, are within the exact scores' work budget. */
function isWaldAffordable(rows: readonly bigint[][], tested: readonly number[], weightBits: number): boolean {
  const t = tested.length;
  const rowWords = wordsOf(numeratorBits(rows, tested));
  const gramWords = wordsOf(2 * rowWords * WORD_BITS + weightBits + bitLength(BigInt(rows.length + 1)));
  const gram = rows.length * t ** 2 * rowWords * (rowWords + wordsOf(weightBits));
  return gram + ELIMINATION_PRODUCTS * t ** 3 * (t * gramWords) ** 2 <= EXACT_WORK_BUDGET;
}

/** numerator · 2^power / denominator for positive whole numbers, rounded once to the nearest double, subnormals
 *  included: the truncated quotient keeps a sticky bit below every place the rounding reads. */
function roundedQuotient(numerator: bigint, denominator: bigint, power: number): number {
  if (numerator === 0n) return 0;
  const shift = QUOTIENT_BITS + bitLength(denominator) - bitLength(numerator);
  const [dividend, divisor] = shift >= 0 ? [numerator << BigInt(shift), denominator] : [numerator, denominator << BigInt(-shift)];
  const sticky = dividend % divisor === 0n ? 0n : 1n;
  return roundedToDouble({ integer: ((dividend / divisor) << 1n) | sticky, power: power - shift - 1 });
}

/** Σᵢ aᵢ·Qᵢ·Qᵢᵀ over the tested coordinates. */
function testedGram(rows: readonly bigint[][], tested: readonly number[], weights: readonly bigint[] | null): bigint[][] {
  return tested.map((j) => tested.map((l) => rows.reduce((sum, row, i) => sum + (weights?.[i] ?? 1n) * (row[j] ?? 0n) * (row[l] ?? 0n), 0n)));
}

/** The tested coefficients as whole numbers v at 2^m over B, each already divided by its coordinate's 2^power. */
function scaledCoefficients(wald: ExactWald, coefficients: readonly number[], tested: readonly number[]): { v: bigint[]; m: number; b: bigint } {
  const { powers } = wald.numerators;
  if (wald.coefficients === null) {
    const read = wholeColumn(tested.map((c) => coefficients[c] ?? 0));
    const shifts = tested.map((c) => read.power - (powers[c] ?? 0));
    return aligned(read.integers, shifts, 1n);
  }
  const exact = wald.coefficients;
  return aligned(
    tested.map((c) => exact.integers[c] ?? 0n),
    tested.map((c) => (exact.powers[c] ?? 0) - (powers[c] ?? 0)),
    exact.denominator,
  );
}

/** Whole numbers each at its own power of two, brought to the lowest. */
function aligned(integers: readonly bigint[], shifts: readonly number[], b: bigint): { v: bigint[]; m: number; b: bigint } {
  const m = Math.min(...shifts);
  return { v: integers.map((value, at) => value << BigInt((shifts[at] ?? m) - m)), m, b };
}

/** Past the work budget: #NUM! where the span shows the block singular, else null (the doubles' F decides then). */
const pastBudget = (wald: ExactWald, first: number): SpreadsheetError | null =>
  wald.span !== null && isTestedBlockSingular(wald.span(), first, wald.numerators.powers.length) === true ? NUM_ERROR : null;

/** The exact Wald F of the coefficients from `first` on: #NUM! when their Gram matrix is singular, null past the
 *  work budget unless the span shows it singular (the doubles' F decides then). `coefficients` are the fit's doubles,
 *  read where no exact ones are. */
export function exactWaldF(wald: ExactWald, coefficients: readonly number[], first: number): number | SpreadsheetError | null {
  const { rows, denominator } = wald.numerators;
  const tested = coefficients.map((_, c) => c).filter((c) => c >= first);
  const weights = wald.weights === null ? null : wholeColumn(wald.weights);
  if (!isWaldAffordable(rows, tested, weights === null ? 0 : bitLength(weights.integers.reduce((a, w) => (w > a ? w : a), 1n)))) return pastBudget(wald, first);
  const reduced = adjugateAndDeterminant(testedGram(rows, tested, weights?.integers ?? null));
  if (reduced === null) return NUM_ERROR;
  const { v, m, b } = scaledCoefficients(wald, coefficients, tested);
  const quadratic = sumOfProducts(
    v,
    reduced.adjugate.map((row) => sumOfProducts(row, v)),
  );
  const factor = wholeColumn([wald.factor]);
  const below = reduced.determinant * b * b * (factor.integers[0] ?? 1n) * BigInt(tested.length);
  return roundedQuotient(denominator * denominator * quadratic, below, 2 * m - (weights?.power ?? 0) - factor.power);
}
