/**
 * A least-squares fit's scores in the coefficients' coordinates, exactly as the doubles of the design and the factors
 * (residuals) define them, each then rounded to within two units in the last place. Every double is read bit for bit as integer · 2^power, each column at
 * one power, so XᵀX = P·G·P with G whole numbers and P = diag(2^powerⱼ). A sum s of factor-weighted design rows,
 * sⱼ = 2^powerⱼ·2^power_e·Sⱼ, then has the coefficients' coordinates (XᵀX)⁻¹s, whose entry c is
 * 2^(power_e − power_c)·Σⱼ adj(G)cⱼ·Sⱼ / det(G): one whole number over another. A score that is exactly 0 is 0, and
 * one far smaller than the terms it cancels from keeps its digits. Pure.
 */

import { bitLength, dyadicOf } from "./dyadic-sum-math";
import { normalised, type ScaledNumber } from "./scaledNumber";

const ZERO: ScaledNumber = { mantissa: 0, exponent: 0 };

/** Values read exactly at one power of two: valueᵢ = integersᵢ · 2^power. */
export interface WholeColumn {
  integers: bigint[];
  power: number;
}

/** The values as whole numbers times one power of two, the lowest any of them needs. */
export function wholeColumn(values: readonly number[]): WholeColumn {
  const dyadics = values.map(dyadicOf);
  const power = Math.min(0, ...dyadics.filter((entry) => entry.integer !== 0n).map((entry) => entry.power));
  return { integers: dyadics.map((entry) => (entry.integer === 0n ? 0n : entry.integer << BigInt(entry.power - power))), power };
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

/** The design read exactly; null where its XᵀX is exactly singular. */
export function exactDesign(design: readonly number[][]): ExactDesign | null {
  const columns = design.map(wholeColumn);
  const upper = columns.map((left, j) => columns.map((right, l) => (l < j ? 0n : sumOfProducts(left.integers, right.integers))));
  const gram = upper.map((row, j) => row.map((value, l) => (l < j ? (upper[l]?.[j] ?? 0n) : value)));
  const reduced = adjugateAndDeterminant(gram);
  return reduced === null ? null : { columns, ...reduced };
}

/** Each observation's design row times its factor, exactly. */
export function designRows({ columns }: ExactDesign, factors: readonly number[]): DesignSums {
  const read = wholeColumn(factors);
  const rows = read.integers.map((factor, i) => columns.map((column) => (column.integers[i] ?? 0n) * factor));
  return { rows, power: read.power };
}

const absolute = (value: bigint): bigint => (value < 0n ? -value : value);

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

/** Each row of sums in the coefficients' coordinates, every entry rounded once. */
export const coefficientScores = (design: ExactDesign, { rows, power }: DesignSums): ScaledNumber[][] =>
  rows.map((sums) =>
    design.adjugate.map((weights, c) => scaledQuotient(sumOfProducts(weights, sums), design.determinant, power - (design.columns[c]?.power ?? 0))),
  );
