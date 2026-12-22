/**
 * Polynomials in x with double coefficients, combined by the engine's own steps: a product flushes a subnormal to 0, a
 * sum keeps one, and a unary minus is the engine's. INTEG.TEXT's ratio reader keeps a reading only where each exact
 * coefficient agrees with the one these steps reach, so a cancellation the engine does not make is not read as made.
 * Pure.
 */

import { flushedSubnormal } from "../subnormalFlush";
import { unaryMinus } from "../unaryMinus";
import { ZERO, type RationalPolynomial } from "./rational-polynomial-math";
import { agreesWithEngine } from "./symbolic-float";

export type FloatPolynomial = readonly number[];

export const floatAdd = (a: FloatPolynomial, b: FloatPolynomial): number[] =>
  Array.from({ length: Math.max(a.length, b.length) }, (_, k) => (a[k] ?? 0) + (b[k] ?? 0));

export const floatSubtract = (a: FloatPolynomial, b: FloatPolynomial): number[] =>
  Array.from({ length: Math.max(a.length, b.length) }, (_, k) => (a[k] ?? 0) - (b[k] ?? 0));

export const floatNegate = (p: FloatPolynomial): number[] => p.map(unaryMinus);

export function floatMultiply(a: FloatPolynomial, b: FloatPolynomial): number[] {
  if (a.length === 0 || b.length === 0) return [];
  const product = Array.from({ length: a.length + b.length - 1 }, () => 0);
  a.forEach((p, i) => b.forEach((q, j) => (product[i + j] = (product[i + j] ?? 0) + flushedSubnormal(p * q))));
  return product;
}

export const floatPower = (p: FloatPolynomial, exponent: number): number[] =>
  Array.from({ length: exponent }).reduce<number[]>((power) => floatMultiply(power, p), [1]);

/** Whether every coefficient of the exact polynomial agrees with the double one, a missing coefficient being 0. */
export function coefficientsAgree(exact: RationalPolynomial, float: FloatPolynomial): boolean {
  return Array.from({ length: Math.max(exact.length, float.length) }).every((_, k) => agreesWithEngine(exact[k] ?? ZERO, float[k] ?? 0));
}
