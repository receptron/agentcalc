/**
 * Polynomials in x with double coefficients, combined by the engine's own steps (a product or quotient flushes a
 * subnormal to 0, a sum keeps one, a unary minus is the engine's), and the tests INTEG.TEXT's ratio reader asks of them:
 * whether a coefficient is held, the double nearest its exact value, and whether a sum cancels past rounding. Pure.
 */

import { flushedSubnormal } from "../subnormalFlush";
import { unaryMinus } from "../unaryMinus";
import type { Fraction } from "./rational-math";
import type { RationalPolynomial } from "./rational-polynomial-math";

export type FloatPolynomial = readonly number[];

// A sum whose contributions outweigh its result by more than this amplifies their last-digit rounding past a few
// thousand ulps, so it is read only where every contribution and the result are held exactly.
const CANCELLATION_LIMIT = 1024;

export const floatAdd = (a: FloatPolynomial, b: FloatPolynomial): number[] =>
  Array.from({ length: Math.max(a.length, b.length) }, (_, k) => (a[k] ?? 0) + (b[k] ?? 0));

export const floatSubtract = (a: FloatPolynomial, b: FloatPolynomial): number[] =>
  Array.from({ length: Math.max(a.length, b.length) }, (_, k) => (a[k] ?? 0) - (b[k] ?? 0));

export const floatNegate = (p: FloatPolynomial): number[] => p.map((c) => unaryMinus(c));

export const floatDivide = (p: FloatPolynomial, divisor: number): number[] => p.map((c) => flushedSubnormal(c / divisor));

export function floatMultiply(a: FloatPolynomial, b: FloatPolynomial): number[] {
  if (a.length === 0 || b.length === 0) return [];
  const product = Array.from({ length: a.length + b.length - 1 }, () => 0);
  a.forEach((p, i) => b.forEach((q, j) => (product[i + j] = (product[i + j] ?? 0) + flushedSubnormal(p * q))));
  return product;
}

export const floatPower = (p: FloatPolynomial, exponent: number): number[] =>
  Array.from({ length: exponent }).reduce<number[]>((power) => floatMultiply(power, p), [1]);

/** `p` cut or padded with zeros to `length` coefficients. */
export const fitted = (p: FloatPolynomial, length: number): number[] => Array.from({ length }, (_, k) => p[k] ?? 0);

/** The double nearest q, for a numerator and denominator below 2^53, whose one division rounds once. */
export const nearestDouble = (q: Fraction): number => Number(q.numerator) / Number(q.denominator);

/** Whether each coefficient of the double polynomial is the double nearest the exact one, and `inputsHeld` allows it. */
export const heldCoefficients = (exact: RationalPolynomial, float: FloatPolynomial, inputsHeld: (k: number) => boolean): boolean[] =>
  exact.map((q, k) => inputsHeld(k) && float[k] === nearestDouble(q));

/** For each degree of a·b, whether every pair of nonzero coefficients multiplying into it is held on both sides. */
export function productInputsHeld(a: RationalPolynomial, aHeld: readonly boolean[], b: RationalPolynomial, bHeld: readonly boolean[]): (k: number) => boolean {
  return (k) => a.every((p, i) => p.numerator === 0n || (b[k - i]?.numerator ?? 0n) === 0n || (aHeld[i] === true && bHeld[k - i] === true));
}

/** Whether a + b cancels past rounding: nonzero contributions of opposite signs whose sum is 0 or far smaller than they are. */
export function cancelsPastRounding(a: Fraction, b: Fraction, sum: Fraction): boolean {
  const [x, y] = [nearestDouble(a), nearestDouble(b)];
  if (x === 0 || y === 0 || Math.sign(x) === Math.sign(y)) return false;
  return sum.numerator === 0n || Math.abs(x) + Math.abs(y) > CANCELLATION_LIMIT * Math.abs(nearestDouble(sum));
}
