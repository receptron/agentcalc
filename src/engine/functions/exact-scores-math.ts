/**
 * A least-squares fit's scores in the coefficients' coordinates, exactly as the doubles of the design and the factors
 * (residuals) define them, each then rounded to within two units in the last place. Every double is read bit for bit
 * as integer · 2^power, each column at one power, so XᵀX = P·G·P with G whole numbers and P = diag(2^powerⱼ). A sum s
 * of factor-weighted design rows, sⱼ = 2^powerⱼ·2^power_e·Sⱼ, then has the coefficients' coordinates (XᵀX)⁻¹s, whose
 * entry c is 2^(power_e − power_c)·Σⱼ adj(G)cⱼ·Sⱼ / det(G): one whole number over another. A score that is exactly 0
 * is 0, and one far smaller than the terms it cancels from keeps its digits. The BigInt work grows with the columns'
 * count and widths, so a caller asks isExactAffordable first. Pure.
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

/** Exact sums of factor-weighted design rows, Sⱼ per column, standing at 2^power. */
export interface DesignSums {
  rows: bigint[][];
  power: number;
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

/** Whether the exact scores of the columns, over `sumRows` rows of sums, are within the work budget: G's entries have
 *  at most twice a column's bits plus log₂ n, and its determinant k times that. */
export function isExactAffordable(columns: readonly (readonly number[])[], sumRows: number): boolean {
  const size = columns.length;
  const count = columns[0]?.length ?? 0;
  const entryBits = 2 * columns.reduce((widest, column) => Math.max(widest, columnBits(column)), 1) + Math.log2(count + 1);
  const words = (size * entryBits) / WORD_BITS + 1;
  const work = ELIMINATION_PRODUCTS * size ** 3 * words ** 2 + SCORE_COST * sumRows * size ** 2 * words;
  return work <= EXACT_WORK_BUDGET;
}

/** The kept columns of the design read exactly, with G reduced, where that is within the work budget for `sumRows`
 *  rows of sums; null where it is not, or G is exactly singular. */
export function affordableExactDesign(design: readonly number[][], kept: readonly boolean[], sumRows: number): ExactDesign | null {
  const columns = design.filter((_, column) => kept[column]);
  return isExactAffordable(columns, sumRows) ? exactDesign(columns.map(wholeColumn)) : null;
}

/** Each observation's design row times its factor, exactly. */
export function designRows({ columns }: ExactDesign, factors: readonly number[]): DesignSums {
  const read = wholeColumn(factors);
  const rows = read.integers.map((factor, i) => columns.map((column) => (column.integers[i] ?? 0n) * factor));
  return { rows, power: read.power };
}

// Below 2^WITHIN_POWER a whole number converts to a finite double, and the quotient of two such is a normal one.
const WITHIN_POWER = 1000;
const WITHIN = 1n << BigInt(WITHIN_POWER);
// A whole number past 2^WITHIN_POWER keeps its top KEPT_BITS, far more than a double holds, before it converts.
const KEPT_BITS = 64;

/** A positive whole number as a double times 2^power, exact below 2^WITHIN_POWER and to its top bits past it. */
function asDouble(value: bigint): { mantissa: number; power: number } {
  if (value < WITHIN) return { mantissa: Number(value), power: 0 };
  const power = bitLength(value) - KEPT_BITS;
  return { mantissa: Number(value >> BigInt(power)), power };
}

/** numerator / denominator · 2^power for a positive denominator, as a scaled number with no range limit: each whole
 *  number rounded to a double and their quotient rounded, so within two units in the last place. */
export function scaledQuotient(numerator: bigint, denominator: bigint, power: number): ScaledNumber {
  if (numerator === 0n) return ZERO;
  const top = asDouble(absolute(numerator));
  const bottom = asDouble(denominator);
  const quotient = top.mantissa / bottom.mantissa;
  return normalised({ mantissa: numerator < 0n ? -quotient : quotient, exponent: power + top.power - bottom.power });
}

/** Each row of sums in the coefficients' coordinates, every entry an exact quotient taken to within two units. */
export const coefficientScores = (design: ExactDesign, { rows, power }: DesignSums): ScaledNumber[][] =>
  rows.map((sums) =>
    design.adjugate.map((weights, c) => scaledQuotient(sumOfProducts(weights, sums), design.determinant, power - (design.columns[c]?.power ?? 0))),
  );
