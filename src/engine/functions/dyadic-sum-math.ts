/**
 * start + Σ uₖ·vₖ worked exactly in BigInt, each double read bit for bit as integer · 2^power, and rounded once to the
 * nearest double, ties to even, subnormal answers included. Slow beside sums of doubles, so it is kept for terms too
 * far apart in size to be put at one power of two without loss, and for the exact sign of a change in a residual's
 * squared norm where a rounded test cannot tell it. Pure.
 */

import { timesPowerOfTwo } from "./scaledNumber";

export interface Dyadic {
  integer: bigint;
  power: number;
}

const MANTISSA_BITS = 52;
const EXPONENT_BIAS = 1075;
const SMALLEST_POWER = -1074;
const PRECISION = 53;
const DOUBLE_BYTES = 8;
const SIGN_SHIFT = 63n;
const EXPONENT_MASK = 0x7ffn;

// Scratch space for reading a double's bits, written and read within one call: one buffer, not one per value.
const BITS_VIEW = new DataView(new ArrayBuffer(DOUBLE_BYTES));

/** A finite double exactly as integer · 2^power. */
export function dyadicOf(value: number): Dyadic {
  const view = BITS_VIEW;
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const sign = bits >> SIGN_SHIFT === 1n ? -1n : 1n;
  const field = Number((bits >> BigInt(MANTISSA_BITS)) & EXPONENT_MASK);
  const fraction = bits & ((1n << BigInt(MANTISSA_BITS)) - 1n);
  if (field === 0) return { integer: sign * fraction, power: SMALLEST_POWER };
  return { integer: sign * (fraction | (1n << BigInt(MANTISSA_BITS))), power: field - EXPONENT_BIAS };
}

export const bitLength = (value: bigint): number => value.toString(2).length;

/** `magnitude` / 2^`drop` rounded to the nearest integer, ties to even; a drop of 0 or less loses nothing. */
function roundedShift(magnitude: bigint, drop: number): bigint {
  if (drop <= 0) return magnitude << BigInt(-drop);
  const quotient = magnitude >> BigInt(drop);
  const remainder = magnitude - (quotient << BigInt(drop));
  const half = 1n << BigInt(drop - 1);
  return remainder > half || (remainder === half && (quotient & 1n) === 1n) ? quotient + 1n : quotient;
}

/** The double nearest integer · 2^power; ±Infinity past the largest number. */
export function roundedToDouble({ integer, power }: Dyadic): number {
  if (integer === 0n) return 0;
  const magnitude = integer < 0n ? -integer : integer;
  const kept = Math.max(bitLength(magnitude) - 1 + power - (PRECISION - 1), SMALLEST_POWER);
  const value = timesPowerOfTwo(Number(roundedShift(magnitude, kept - power)), kept);
  return integer < 0n ? -value : value;
}

/** The exact sum of `terms`, over the smallest power among them. */
export function exactTotal(terms: readonly Dyadic[]): Dyadic {
  const power = terms.reduce((least, term) => Math.min(least, term.power), 0);
  const integer = terms.reduce((sum, term) => sum + (term.integer << BigInt(term.power - power)), 0n);
  return { integer, power };
}

/** start + Σₖ uₖ·vₖ for finite values, rounded once. */
export function dyadicSumOfProducts(start: number, u: readonly number[], v: readonly number[]): number {
  const products = u.map((entry, at) => {
    const [left, right] = [dyadicOf(entry), dyadicOf(v[at] ?? 0)];
    return { integer: left.integer * right.integer, power: left.power + right.power };
  });
  return roundedToDouble(exactTotal([dyadicOf(start), ...products]));
}

/** Σ valueₖ · 2^powerₖ for finite values, rounded once to 53 bits, as mantissa · 2^exponent with no range limit. */
export function dyadicScaledSum(pieces: readonly (readonly [number, number])[]): { mantissa: number; exponent: number } {
  const total = exactTotal(
    pieces.map(([value, power]) => {
      const exact = dyadicOf(value);
      return { integer: exact.integer, power: exact.power + power };
    }),
  );
  return dyadicScaled(total);
}

/** An exact value rounded once to 53 bits, as mantissa · 2^exponent with no range limit. */
export function dyadicScaled(total: Dyadic): { mantissa: number; exponent: number } {
  if (total.integer === 0n) return { mantissa: 0, exponent: 0 };
  const magnitude = total.integer < 0n ? -total.integer : total.integer;
  const kept = bitLength(magnitude) - PRECISION + total.power;
  const mantissa = Number(roundedShift(magnitude, kept - total.power));
  return { mantissa: total.integer < 0n ? -mantissa : mantissa, exponent: kept };
}

/** Σ valueₖ · 2^powerₖ for finite values, rounded once to the nearest double, subnormal answers included. */
export const dyadicPiecesSum = (pieces: readonly (readonly [number, number])[]): number =>
  roundedToDouble(
    exactTotal(
      pieces.map(([value, power]) => {
        const exact = dyadicOf(value);
        return { integer: exact.integer, power: exact.power + power };
      }),
    ),
  );

export const productOf = (left: Dyadic, right: Dyadic): Dyadic => ({ integer: left.integer * right.integer, power: left.power + right.power });

/** yᵢ − Σⱼ aᵢⱼ·xⱼ exactly, x already read as dyadics. */
const exactResidualEntry = (y: number, row: readonly number[], x: readonly Dyadic[]): Dyadic =>
  exactTotal([dyadicOf(y), ...row.map((entry, column) => productOf(dyadicOf(-entry), x[column] ?? { integer: 0n, power: 0 }))]);

/** ‖r‖² after less before for one row: (after − before)·(after + before). */
function rowChange(y: number, row: readonly number[], from: readonly Dyadic[], to: readonly Dyadic[]): Dyadic {
  const [after, before] = [exactResidualEntry(y, row, to), exactResidualEntry(y, row, from)];
  const difference = exactTotal([after, { integer: -before.integer, power: before.power }]);
  return productOf(difference, exactTotal([after, before]));
}

/** The sign of ‖y − A·to‖² − ‖y − A·from‖² worked exactly, for finite values: −1, 0 or 1. A row whose entries are 0
 *  in every column that moves is unchanged, and skipped. */
export function residualChangeSign(a: readonly (readonly number[])[], y: readonly number[], from: readonly number[], to: readonly number[]): number {
  const moved = to.flatMap((value, column) => (value === from[column] ? [] : [column]));
  const [fromDyadic, toDyadic] = [from.map(dyadicOf), to.map(dyadicOf)];
  const changes = a.flatMap((row, at) => (moved.some((column) => (row[column] ?? 0) !== 0) ? [rowChange(y[at] ?? 0, row, fromDyadic, toDyadic)] : []));
  const { integer } = exactTotal(changes);
  return integer < 0n ? -1 : integer > 0n ? 1 : 0;
}
