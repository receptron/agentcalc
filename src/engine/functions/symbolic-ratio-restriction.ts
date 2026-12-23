/**
 * Where a part read as a ratio of polynomials is an error although its exact ratio has a value: the zeros of every
 * divisor and of every base raised to a whole power from 0 or below inside it (x/x is 1 over 1, yet #DIV/0! at 0). The
 * restriction is kept as those polynomials, and a ratio is used for a text only where its own reduced divisor has every
 * zero of each, so the text is an error wherever the body is. Pure.
 */

import { commonFactor, type RemainderBudget } from "./rational-coprime-math";
import { monic, polyDivide, type RationalPolynomial } from "./rational-polynomial-math";
import type { Expr } from "./symbolic-expression";

/** The reading the restriction needs: a part's exact ratio, or null where it is none. */
export interface RatioParts {
  top: RationalPolynomial;
  bottom: RationalPolynomial;
}

/** A restriction past the reader's degree limit, which no divisor the reader keeps can hold. */
export const TOO_WIDE = "too wide";
// Each polynomial whose zeros the part is an error at, monic and once; worked out only when a ratio is checked.
export type Restriction = readonly RationalPolynomial[] | typeof TOO_WIDE;

const NONE: Restriction = [];

const isConstant = (p: RationalPolynomial): boolean => p.length <= 1;
const quotientOf = (p: RationalPolynomial, divisor: RationalPolynomial): RationalPolynomial => polyDivide(p, divisor).quotient;
const keyOf = (p: RationalPolynomial): string => p.map(({ numerator, denominator }) => `${String(numerator)}/${String(denominator)}`).join(",");

/** The polynomials of both, each once, TOO_WIDE past `maxCount` of them. */
export function joined(a: Restriction, b: Restriction, maxCount: number): Restriction {
  if (a === TOO_WIDE || b === TOO_WIDE) return TOO_WIDE;
  const keys = new Set(a.map(keyOf));
  const both = [...a, ...b.filter((p) => !keys.has(keyOf(p)))];
  return both.length > maxCount ? TOO_WIDE : both;
}

/** The zeros of a polynomial the engine divides by or raises to a whole power from 0 or below; TOO_WIDE past
 *  `maxDegree`, the largest divisor a rule can use. A constant (or 0, read only where the reader declines it) has none. */
export const zerosOf = (p: RationalPolynomial, maxDegree: number): Restriction => {
  if (isConstant(p)) return NONE;
  return p.length - 1 > maxDegree ? TOO_WIDE : [monic(p)];
};

/** Whether every zero of `p` is one of `divisor`: the zeros they share are taken out of p until none is left. */
function zerosWithin(p: RationalPolynomial, divisor: RationalPolynomial, budget: RemainderBudget): boolean {
  if (isConstant(p)) return true;
  const shared = commonFactor(p, divisor, budget);
  return shared === null || isConstant(shared) ? false : zerosWithin(quotientOf(p, shared), divisor, budget);
}

/**
 * Whether the ratio's reduced divisor is proved to have every zero of the restriction: only then is a text built from
 * that ratio an error wherever the part is. A zero without a real root counts too, as the engine's rounded divisor can
 * still be 0 there, and a check the bounded work cannot settle declines.
 */
export function keepsRestriction(ratio: RatioParts, restriction: Restriction, budget: RemainderBudget): boolean {
  if (restriction === TOO_WIDE) return false;
  if (restriction.length === 0) return true;
  const reduced = reducedDivisor(ratio, budget);
  return reduced !== null && restriction.every((p) => zerosWithin(p, reduced, budget));
}

/** The ratio's divisor without the zeros its top shares, a constant for the zero ratio (gcd(0, b) is b). */
function reducedDivisor(ratio: RatioParts, budget: RemainderBudget): RationalPolynomial | null {
  const shared = commonFactor(ratio.top, ratio.bottom, budget);
  return shared === null ? null : quotientOf(ratio.bottom, shared);
}

/** The two readings of a part, as a ratio for the rules and as its exact ratio, and the call's remainder budget. */
export interface SumReading {
  read: (node: Expr) => RatioParts | null;
  readUnrestricted: (node: Expr) => RatioParts | null;
  budget: RemainderBudget;
}

/**
 * Whether a sum may be integrated term by term. Where its ratio was declined, the terms can cancel a divisor only at a
 * zero their reduced divisors share; with none shared each term keeps its own points, and otherwise the sum's ratio
 * must keep the shared zeros, as term by term the small terms would be lost and the divisor written again where the
 * engine rounds it apart. A part 0 wherever it has a value has no divisor, so it is split off and written as itself.
 * A check the bounded work cannot settle declines.
 */
export function splitsSum(reading: SumReading, node: Expr): boolean {
  const sum = reading.readUnrestricted(node);
  const isSumNode = node.kind === "arithmetic" && (node.operator === "+" || node.operator === "-");
  if (!isSumNode || sum === null || reading.read(node) !== null) return true;
  const [left, right] = [reading.readUnrestricted(node.left), reading.readUnrestricted(node.right)];
  if (left === null || right === null) return false;
  const [a, b] = [reducedDivisor(left, reading.budget), reducedDivisor(right, reading.budget)];
  const shared = a === null || b === null ? null : commonFactor(a, b, reading.budget);
  return shared !== null && (isConstant(shared) || keepsRestriction(sum, [monic(shared)], reading.budget));
}

/** A whole exponent's value when the exponent reads as one, else null. */
export type WholeExponent = (exponent: Expr) => bigint | null;

export interface RestrictionReading {
  isVarying: (node: Expr) => boolean;
  read: (node: Expr) => RatioParts | null;
  wholeExponent: WholeExponent;
  maxDegree: number;
}

/** The zeros a power adds: its base's top where the exponent is a whole number from 0 or below (0⁰ and 0⁻ⁿ are errors). */
function powerZeros(reading: RestrictionReading, base: Expr, exponent: Expr): Restriction {
  const n = reading.wholeExponent(exponent);
  const ratio = reading.read(base);
  return n === null || n > 0n || ratio === null ? NONE : zerosOf(ratio.top, reading.maxDegree);
}

/** The zeros a node adds to its parts': a divisor's top, a power's base. */
function ownZeros(reading: RestrictionReading, node: Expr): Restriction {
  if (node.kind === "call") {
    const [base, exponent] = node.args;
    const isPower = node.name.toUpperCase() === "POWER" && base !== undefined && exponent !== undefined;
    return isPower ? powerZeros(reading, base, exponent) : NONE;
  }
  if (node.kind !== "arithmetic") return NONE;
  if (node.operator === "^") return powerZeros(reading, node.left, node.right);
  const divisor = node.operator === "/" ? reading.read(node.right) : null;
  return divisor === null ? NONE : zerosOf(divisor.top, reading.maxDegree);
}

/** Each node's restriction, from its own zeros and its parts'; a part free of x has none. */
export function restrictionOf(reading: RestrictionReading, children: (node: Expr) => readonly Expr[]): (node: Expr) => Restriction {
  const memo = new Map<Expr, Restriction>();
  const of = (node: Expr): Restriction => {
    const known = memo.get(node);
    if (known !== undefined) return known;
    const own = reading.isVarying(node) ? ownZeros(reading, node) : NONE;
    const restriction = reading.isVarying(node) ? children(node).reduce((sofar, child) => joined(sofar, of(child), reading.maxDegree), own) : NONE;
    memo.set(node, restriction);
    return restriction;
  };
  return of;
}
