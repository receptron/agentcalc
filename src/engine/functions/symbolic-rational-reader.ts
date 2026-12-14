/**
 * A LAMBDA body read as a ratio of two polynomials in x with exact rational coefficients, for INTEG.TEXT's
 * partial fractions: numbers, x, negation, +, −, *, / and whole powers (negative ones too). A number is read
 * only when RATIONAL's fraction is that number exactly, so no coefficient moves. Anything else, or a degree past
 * MAX_DEGREE on either side, is null. Pure.
 */

import { exactFraction, limitDenominator, type Fraction } from "./rational-math";
import { fraction, ONE, polyAdd, polyMultiply, polyPower, polyScale, trim, type RationalPolynomial } from "./rational-polynomial-math";
import type { Expr } from "./symbolic-expression";

// Past this degree on either side a ratio is left to the other rules.
const MAX_DEGREE = 60;
const READ_MAX_DENOMINATOR = 1_000_000n;

export interface Ratio {
  top: RationalPolynomial;
  bottom: RationalPolynomial;
}

type Arithmetic = Expr & { kind: "arithmetic" };
export type RatioReader = (node: Expr) => Ratio | null;

const MINUS_ONE = fraction(-1n);
const X: RationalPolynomial = [fraction(0n), ONE];

/** A number as the small fraction it exactly is, else null. */
function exactSmallFraction(value: number): Fraction | null {
  if (!Number.isFinite(value)) return null;
  const read = limitDenominator(exactFraction(value), READ_MAX_DENOMINATOR);
  return Number(read.numerator) / Number(read.denominator) === value ? read : null;
}

const withinDegree = (ratio: Ratio): Ratio | null => (ratio.top.length - 1 > MAX_DEGREE || ratio.bottom.length - 1 > MAX_DEGREE ? null : ratio);

const sameCoefficients = (a: RationalPolynomial, b: RationalPolynomial): boolean =>
  a.length === b.length && a.every((q, k) => q.numerator === b[k]?.numerator && q.denominator === b[k]?.denominator);

/** a/b + c/d, over b alone when b and d are the same. */
function sum(a: Ratio, b: Ratio): Ratio | null {
  if (sameCoefficients(a.bottom, b.bottom)) return { top: polyAdd(a.top, b.top), bottom: a.bottom };
  return withinDegree({ top: polyAdd(polyMultiply(a.top, b.bottom), polyMultiply(b.top, a.bottom)), bottom: polyMultiply(a.bottom, b.bottom) });
}

const negated = (a: Ratio): Ratio => ({ top: polyScale(a.top, MINUS_ONE), bottom: a.bottom });

/** a/b ÷ c/d, null when c/d is 0. */
const quotient = (a: Ratio, b: Ratio): Ratio | null =>
  b.top.length === 0 ? null : withinDegree({ top: polyMultiply(a.top, b.bottom), bottom: polyMultiply(a.bottom, b.top) });

/** (a/b)ⁿ for a whole n with |n| ≤ MAX_DEGREE, null for a negative power of 0. */
function wholePower(base: Ratio, n: number): Ratio | null {
  if (!Number.isInteger(n) || Math.abs(n) > MAX_DEGREE) return null;
  const raised = { top: polyPower(base.top, Math.abs(n)), bottom: polyPower(base.bottom, Math.abs(n)) };
  if (n >= 0) return withinDegree(raised);
  return base.top.length === 0 ? null : withinDegree({ top: raised.bottom, bottom: raised.top });
}

/** Both sides of a binary node read and combined. */
function combined(read: RatioReader, node: Arithmetic): Ratio | null {
  if (node.operator === "^") {
    const base = read(node.left);
    const exponent = read(node.right);
    const n = exponent !== null && exponent.top.length <= 1 && exponent.bottom.length === 1 ? valueOf(exponent) : Number.NaN;
    return base === null ? null : wholePower(base, n);
  }
  const [left, right] = [read(node.left), read(node.right)];
  if (left === null || right === null) return null;
  if (node.operator === "+") return sum(left, right);
  if (node.operator === "-") return sum(left, negated(right));
  if (node.operator === "*") return withinDegree({ top: polyMultiply(left.top, right.top), bottom: polyMultiply(left.bottom, right.bottom) });
  return quotient(left, right);
}

/** A constant ratio's value. */
function valueOf(ratio: Ratio): number {
  const [top = fraction(0n)] = ratio.top;
  const [bottom = ONE] = ratio.bottom;
  return Number(top.numerator * bottom.denominator) / Number(top.denominator * bottom.numerator);
}

/** The reader of nodes as ratios of polynomials in the variable `isX` names. */
export function ratioReader(isX: (node: Expr) => boolean): RatioReader {
  const read: RatioReader = (node) => {
    if (node.kind === "number") {
      const value = exactSmallFraction(node.value);
      return value === null ? null : { top: trim([value]), bottom: [ONE] };
    }
    if (node.kind === "variable") return isX(node) ? { top: X, bottom: [ONE] } : null;
    if (node.kind === "negate") {
      const operand = read(node.operand);
      return operand === null ? null : negated(operand);
    }
    return node.kind === "arithmetic" ? combined(read, node) : null;
  };
  return read;
}
