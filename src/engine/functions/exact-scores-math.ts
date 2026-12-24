/**
 * A least-squares fit's scores in the coefficients' coordinates, exactly as the doubles of the design and the factors
 * define them, each then correctly rounded. Every double is read bit for bit as integer · 2^power, each column at one
 * power, so XᵀX = P·G·P with G whole numbers and P = diag(2^powerⱼ). The factors are the residuals as given, or, where
 * the response is given, its exact residuals from the fit: 2^power_y·(det(G)·Yᵢ − Σⱼ Xᵢⱼ·(adj(G)·XᵀY)ⱼ) / det(G). A sum s
 * of factor-weighted design rows, sⱼ = 2^powerⱼ·2^power_e·Sⱼ / q, then has the coefficients' coordinates (XᵀX)⁻¹s,
 * whose entry c is 2^(power_e − power_c)·Σⱼ adj(G)cⱼ·Sⱼ / (det(G)·q): one whole number over another. A score that is
 * exactly 0 is 0, and one far smaller than the terms it cancels from keeps its digits. The BigInt work grows with the
 * columns' count and widths, so a caller asks isExactAffordable first. Pure.
 */

import { bitLength, dyadicOf } from "./dyadic-sum-math";
import { normalised, type ScaledNumber } from "./scaledNumber";

const ZERO: ScaledNumber = { mantissa: 0, exponent: 0 };

/** Values read exactly at one power of two: valueᵢ = integersᵢ · 2^power. */
export interface WholeColumn {
  integers: bigint[];
  power: number;
}

/** The values as whole numbers times one power of two: the lowest set bit any of them has, or 1 if that is higher. */
export function wholeColumn(values: readonly number[]): WholeColumn {
  const power = columnSpan(values).bottom;
  const integers = values.map((value) => {
    const { integer, power: own } = dyadicOf(value);
    return own >= power ? integer << BigInt(own - power) : integer >> BigInt(power - own);
  });
  return { integers, power };
}

/** The design's columns read exactly, with adj(G) and det(G) of G, their whole numbers' XᵀX. */
export interface ExactDesign {
  columns: WholeColumn[];
  adjugate: bigint[][];
  determinant: bigint;
}

/** Exact sums of factor-weighted design rows, Sⱼ per column, standing at 2^power over `denominator`. */
export interface DesignSums {
  rows: bigint[][];
  power: number;
  denominator: bigint;
}

/** Each observation's factor as a whole number at 2^power over `denominator`. */
export interface ExactFactors {
  integers: bigint[];
  power: number;
  denominator: bigint;
}

const sumOfProducts = (left: readonly bigint[], right: readonly bigint[]): bigint => left.reduce((sum, value, at) => sum + value * (right[at] ?? 0n), 0n);

/** One fraction-free Gauss-Jordan step on pivot k: every other row combined with row k, divided exactly by the
 *  previous pivot. */
function eliminateAround(rows: bigint[][], k: number, previous: bigint): void {
  const pivotRow = rows[k] ?? [];
  const pivot = pivotRow[k] ?? 0n;
  rows.forEach((row, at) => {
    if (at === k) return;
    const lead = row[k] ?? 0n;
    row.forEach((value, j) => {
      row[j] = (pivot * value - lead * (pivotRow[j] ?? 0n)) / previous;
    });
  });
}

/** [G | I] reduced fraction-free to [det·I | adj]; null where a pivot is 0. G is a Gram matrix, so its leading
 *  minors are positive unless its columns are dependent, and no row needs swapping. */
function adjugateAndDeterminant(gram: readonly bigint[][]): { adjugate: bigint[][]; determinant: bigint } | null {
  const size = gram.length;
  const rows = gram.map((row, i) => [...row, ...gram.map((_, j) => (i === j ? 1n : 0n))]);
  const state = { previous: 1n };
  const regular = gram.every((_, k) => {
    const pivot = rows[k]?.[k] ?? 0n;
    if (pivot === 0n) return false;
    eliminateAround(rows, k, state.previous);
    state.previous = pivot;
    return true;
  });
  return regular ? { adjugate: rows.map((row) => row.slice(size)), determinant: state.previous } : null;
}

/** The design's columns read exactly, with G reduced; null where G is exactly singular. */
export function exactDesign(columns: WholeColumn[]): ExactDesign | null {
  const upper = columns.map((left, j) => columns.map((right, l) => (l < j ? 0n : sumOfProducts(left.integers, right.integers))));
  const gram = upper.map((row, j) => row.map((value, l) => (l < j ? (upper[l]?.[j] ?? 0n) : value)));
  const reduced = adjugateAndDeterminant(gram);
  return reduced === null ? null : { columns, ...reduced };
}

// The BigInt work, counted in products of 64-bit words, past which the exact scores are not formed: elimination works
// on k² entries for k steps, each a product of determinant-sized numbers; each score sums k such products.
const EXACT_WORK_BUDGET = 2 ** 27;
const WORD_BITS = 64;
const ELIMINATION_PRODUCTS = 2;
// A score's dot product, its division and conversion cost about this many of its products.
const SCORE_COST = 4;
// A Gram entry's compensated product costs about this many word products per row of sums.
const GRAM_COST = 1;

const absolute = (value: bigint): bigint => (value < 0n ? -value : value);

const MANTISSA_BITS = 52;
const HIGH_FRACTION_BITS = 20;
const HALF_BITS = 32;
const LAST_BIT_OF_HALF = 31;
const EXPONENT_MASK = 0x7ff;
const EXPONENT_BIAS = 1023;
const SUBNORMAL_POWER = -1074;
const IMPLICIT_BIT = 2 ** HIGH_FRACTION_BITS;
const BITS_VIEW = new DataView(new ArrayBuffer(8));

const trailingZeros = (half: number): number => LAST_BIT_OF_HALF - Math.clz32(half & -half);
const leadingBit = (half: number): number => LAST_BIT_OF_HALF - Math.clz32(half);

/** The powers of a nonzero finite double's highest and lowest set bits, read from its bits. */
function setBitPowers(value: number): { leading: number; lowest: number } {
  BITS_VIEW.setFloat64(0, value);
  const high = BITS_VIEW.getUint32(0);
  const low = BITS_VIEW.getUint32(4);
  const field = (high >>> HIGH_FRACTION_BITS) & EXPONENT_MASK;
  const fractionHigh = (high & (IMPLICIT_BIT - 1)) + (field === 0 ? 0 : IMPLICIT_BIT);
  const base = field === 0 ? SUBNORMAL_POWER : field - EXPONENT_BIAS - MANTISSA_BITS;
  const lowest = base + (low !== 0 ? trailingZeros(low) : HALF_BITS + trailingZeros(fractionHigh));
  const leading = base + (fractionHigh !== 0 ? HALF_BITS + leadingBit(fractionHigh) : leadingBit(low));
  return { leading, lowest };
}

/** The powers of the values' highest and lowest set bits, the lowest no higher than 0. */
function columnSpan(values: readonly number[]): { top: number; bottom: number } {
  return values.reduce(
    (range, value) => {
      if (value === 0 || !Number.isFinite(value)) return range;
      const { leading, lowest } = setBitPowers(value);
      return { top: Math.max(range.top, leading), bottom: Math.min(range.bottom, lowest) };
    },
    { top: Number.NEGATIVE_INFINITY, bottom: 0 },
  );
}

/** The bits of the widest whole number wholeColumn gives the values, read from the doubles alone. */
export function columnBits(values: readonly number[]): number {
  const { top, bottom } = columnSpan(values);
  return Number.isFinite(top) ? Math.max(top - bottom + 1, 1) : 1;
}

const wordsOf = (bits: number): number => bits / WORD_BITS + 1;

/** What the exact scores are formed from: the design's columns, and the residuals or, where they are refitted, the
 *  response. */
export interface ExactInputs {
  columns: readonly (readonly number[])[];
  factors: readonly number[];
  refitted: boolean;
}

/** Whether the exact scores, over `sumRows` rows of sums, are within the work budget: XᵀX of the whole numbers is n
 *  products per entry of two columns' widths; G's entries have at most twice a column's bits plus log₂ n, and its
 *  determinant and adjugate k times that; a refitted residual's numerator is as wide as the determinant beside the
 *  response's bits, and so is each row of the design times its factor. Each score is k² products of the adjugate's
 *  width by its sum's. */
export function isExactAffordable({ columns, factors, refitted }: ExactInputs, sumRows: number): boolean {
  const size = columns.length;
  const count = factors.length;
  const widest = columns.reduce((bits, column) => Math.max(bits, columnBits(column)), 1);
  const determinantBits = size * (2 * widest + Math.log2(count + 1));
  const factorBits = columnBits(factors) + (refitted ? determinantBits + widest : 0);
  const [columnWords, determinantWords, factorWords] = [wordsOf(widest), wordsOf(determinantBits), wordsOf(factorBits)];
  const sumWords = wordsOf(widest + factorBits + Math.log2(count + 1));
  const gram = count * size ** 2 * columnWords ** 2;
  const rows = count * size * columnWords * (factorWords + (refitted ? determinantWords : 0));
  const scores = SCORE_COST * sumRows * size ** 2 * determinantWords * sumWords + GRAM_COST * sumRows * size ** 2;
  return gram + ELIMINATION_PRODUCTS * size ** 3 * determinantWords ** 2 + rows + scores <= EXACT_WORK_BUDGET;
}

/** The kept columns of the design read exactly, with G reduced, where that is within the work budget for `sumRows`
 *  rows of sums of `factors` (the response where `refitted`); null where it is not, or G is exactly singular. */
export function affordableExactDesign(
  design: readonly number[][],
  kept: readonly boolean[],
  sumRows: number,
  factors: ExactInputs["factors"],
  refitted: boolean,
): ExactDesign | null {
  const columns = design.filter((_, column) => kept[column]);
  return isExactAffordable({ columns, factors, refitted }, sumRows) ? exactDesign(columns.map(wholeColumn)) : null;
}

/** Where a covariance's exact scores come from: the response whose least-squares residuals the caller passes, refitted
 *  exactly, its residuals 2^unitsPower times the caller's where the caller fitted y in other units; the residuals as
 *  given (IV's structural residuals); or none, the doubles' arithmetic throughout (a weighted fit, whose whitened
 *  products round before they reach here, so no exact refit is the fit's). */
export type ScoreSource = { kind: "refit"; ys: readonly number[]; unitsPower?: number } | { kind: "given" } | { kind: "doubles" };

export const GIVEN_RESIDUALS: ScoreSource = { kind: "given" };

/** The exact design and the factors its scores are formed from. */
export interface ExactScoreInputs {
  exact: ExactDesign;
  factors: ExactFactors;
}

/** The residuals as given, read exactly over a denominator of 1. */
export const givenResiduals = (residuals: readonly number[]): ExactFactors => ({ ...wholeColumn(residuals), denominator: 1n });

/** The response's residuals from the exact fit on the design: whole-number numerators over det(G), so a residual that
 *  is exactly 0, or a group's that cancel, are so whatever the fitted doubles' rounding. */
export function refittedResiduals({ columns, adjugate, determinant }: ExactDesign, ys: readonly number[]): ExactFactors {
  const y = wholeColumn(ys);
  const moments = columns.map((column) => sumOfProducts(column.integers, y.integers));
  const solution = adjugate.map((weights) => sumOfProducts(weights, moments));
  const fitted = (i: number): bigint => columns.reduce((sum, column, j) => sum + (column.integers[i] ?? 0n) * (solution[j] ?? 0n), 0n);
  return { integers: y.integers.map((value, i) => determinant * value - fitted(i)), power: y.power, denominator: determinant };
}

/** Each observation's design row times its factor, exactly. */
export function designRows({ columns }: ExactDesign, factors: ExactFactors): DesignSums {
  const rows = factors.integers.map((factor, i) => columns.map((column) => (column.integers[i] ?? 0n) * factor));
  return { rows, power: factors.power, denominator: factors.denominator };
}

// The whole-number quotient keeps at least this many bits, past a double's 53 and its rounding bit, so the remainder's
// sticky bit beneath them makes the one conversion to a double the correctly rounded quotient.
const QUOTIENT_BITS = 64;

/** numerator / denominator · 2^power for a positive denominator, as a scaled number with no range limit, correctly
 *  rounded: the quotient taken in whole numbers to QUOTIENT_BITS, its remainder kept as a sticky bit, then rounded once. */
export function scaledQuotient(numerator: bigint, denominator: bigint, power: number): ScaledNumber {
  if (numerator === 0n) return ZERO;
  const top = absolute(numerator);
  const shift = QUOTIENT_BITS + bitLength(denominator) - bitLength(top);
  const [dividend, divisor] = shift >= 0 ? [top << BigInt(shift), denominator] : [top, denominator << BigInt(-shift)];
  const sticky = dividend % divisor === 0n ? 0n : 1n;
  const mantissa = Number(((dividend / divisor) << 1n) | sticky);
  return normalised({ mantissa: numerator < 0n ? -mantissa : mantissa, exponent: power - shift - 1 });
}

/** Each row of sums times adj(G): the coefficients' coordinates before the common denominator and powers. */
export const coordinateRows = (design: ExactDesign, { rows }: DesignSums): bigint[][] =>
  rows.map((sums) => design.adjugate.map((weights) => sumOfProducts(weights, sums)));

/** Each row of sums in the coefficients' coordinates, every entry an exact quotient correctly rounded. */
export const coefficientScores = (design: ExactDesign, sums: DesignSums, coordinates = coordinateRows(design, sums)): ScaledNumber[][] =>
  coordinates.map((row) => row.map((value, c) => scaledQuotient(value, design.determinant * sums.denominator, sums.power - (design.columns[c]?.power ?? 0))));

/** What a covariance's exact scores are formed from: null where the source is the doubles, the design is past the work
 *  budget for `sumRows` rows of sums, or G is exactly singular. */
export function exactScoreInputs(
  fit: { design: readonly number[][]; kept: readonly boolean[]; residuals: readonly number[]; source: ScoreSource },
  sumRows: number,
): ExactScoreInputs | null {
  const { design, kept, residuals, source } = fit;
  if (source.kind === "doubles") return null;
  const exact = affordableExactDesign(design, kept, sumRows, source.kind === "refit" ? source.ys : residuals, source.kind === "refit");
  if (exact === null) return null;
  if (source.kind === "given") return { exact, factors: givenResiduals(residuals) };
  const refitted = refittedResiduals(exact, source.ys);
  return { exact, factors: { ...refitted, power: refitted.power - (source.unitsPower ?? 0) } };
}
