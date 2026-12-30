// An exact oracle for linear systems: doubles as BigInt fractions, and the solution of A·X = B by
// Gauss-Jordan elimination with every step exact. It shares no code with the engine.

import { dyadicOf, roundedToDouble } from "./exactDyadic.ts";

export interface Rational {
  /** The value is numerator / denominator, denominator > 0, in lowest terms. */
  readonly numerator: bigint;
  readonly denominator: bigint;
}

const ZERO: Rational = { numerator: 0n, denominator: 1n };
const ONE: Rational = { numerator: 1n, denominator: 1n };

const magnitude = (value: bigint): bigint => (value < 0n ? -value : value);

const greatestCommonDivisor = (left: bigint, right: bigint): bigint => (right === 0n ? left : greatestCommonDivisor(right, left % right));

function reduced(numerator: bigint, denominator: bigint): Rational {
  const sign = denominator < 0n ? -1n : 1n;
  const divisor = greatestCommonDivisor(magnitude(numerator), magnitude(denominator)) || 1n;
  return { numerator: (sign * numerator) / divisor, denominator: (sign * denominator) / divisor };
}

/** A finite double exactly. */
export function rationalOf(value: number): Rational {
  const { integer, power } = dyadicOf(value);
  return power >= 0 ? reduced(integer << BigInt(power), 1n) : reduced(integer, 1n << BigInt(-power));
}

export const minus = (left: Rational, right: Rational): Rational =>
  reduced(left.numerator * right.denominator - right.numerator * left.denominator, left.denominator * right.denominator);

export const plus = (left: Rational, right: Rational): Rational =>
  reduced(left.numerator * right.denominator + right.numerator * left.denominator, left.denominator * right.denominator);

export const times = (left: Rational, right: Rational): Rational => reduced(left.numerator * right.numerator, left.denominator * right.denominator);

export const dividedBy = (left: Rational, right: Rational): Rational => reduced(left.numerator * right.denominator, left.denominator * right.numerator);

// Bits of a quotient kept before rounding, past a double's own; a sticky bit stands for the rest.
const QUOTIENT_BITS = 64;
const bitLength = (value: bigint): number => (value === 0n ? 0 : value.toString(2).length);

/** The double nearest value · 2^power, rounded once: the quotient's discarded remainder is kept as a sticky bit, so
 *  truncation cannot make a false tie. */
export function nearestDouble({ numerator, denominator }: Rational, power = 0): number {
  const size = magnitude(numerator);
  const shift = Math.max(0, QUOTIENT_BITS + bitLength(denominator) - bitLength(size));
  const scaledUp = size << BigInt(shift);
  const sticky = scaledUp % denominator === 0n ? 0n : 1n;
  const integer = ((scaledUp / denominator) << 1n) | sticky;
  return roundedToDouble({ integer: numerator < 0n ? -integer : integer, power: power - shift - 1 });
}

export const absolute = (value: Rational): Rational => ({ numerator: magnitude(value.numerator), denominator: value.denominator });

/** Whether `left` ≤ `right`. */
export const atMostRational = (left: Rational, right: Rational): boolean => left.numerator * right.denominator <= right.numerator * left.denominator;

/** Row `target` less `factor` times row `source`. */
const eliminated = (target: Rational[], source: readonly Rational[], factor: Rational): Rational[] =>
  target.map((value, col) => minus(value, times(factor, source[col] ?? ZERO)));

/** One Gauss-Jordan step on column `k`: false when no row from `k` down has a nonzero entry there. */
function pivoted(rows: Rational[][], k: number): boolean {
  const pivotRow = rows.findIndex((row, r) => r >= k && row[k]?.numerator !== 0n);
  if (pivotRow < 0) return false;
  [rows[k], rows[pivotRow]] = [rows[pivotRow] ?? [], rows[k] ?? []];
  const pivot = rows[k] ?? [];
  const pivotValue = pivot[k] ?? ONE;
  rows.forEach((row, r) => {
    const entry = row[k] ?? ZERO;
    if (r !== k && entry.numerator !== 0n) rows[r] = eliminated(row, pivot, dividedBy(entry, pivotValue));
  });
  return true;
}

/** X with A·X = B exactly, for a square A of finite doubles and a B of its height; null when A is singular. */
export const exactSolution = (a: readonly (readonly number[])[], b: readonly (readonly number[])[]): Rational[][] | null =>
  exactFractionSolution(
    a,
    b.map((row) => row.map(rationalOf)),
  );

/** exactSolution for a B of fractions. */
export function exactFractionSolution(a: readonly (readonly number[])[], b: readonly (readonly Rational[])[]): Rational[][] | null {
  const size = a.length;
  const rows = a.map((row, r) => [...row.map(rationalOf), ...(b[r] ?? [])]);
  if (!Array.from({ length: size }, (_, k) => k).every((k) => pivoted(rows, k))) return null;
  return rows.map((row, r) => row.slice(size).map((value) => dividedBy(value, row[r] ?? ONE)));
}
