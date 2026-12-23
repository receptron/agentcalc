/**
 * A LAMBDA body read as a ratio of two polynomials in x with exact rational coefficients, for INTEG.TEXT's
 * partial fractions: numbers, x, negation, +, −, *, / and whole powers (negative ones too, by ^ or POWER). A number is read
 * as the decimal it is written as, so no coefficient moves. Anything else, or a degree past
 * MAX_DEGREE on either side, or a coefficient whose numerator or denominator reaches 10^15, is null, and so is a part
 * written from numbers alone whose exact value disagrees with the value the engine computes for it. A sum with x that
 * reads as a constant is read only where an identity the engine keeps at every x shows it constant (constantValue) and
 * the engine's value agrees with the exact one; any other is reported as disagreeing, as its terms may not cancel in
 * the engine as they do on paper. Pure.
 */

import type { Fraction } from "./rational-math";
import {
  divide,
  fraction,
  ONE,
  polyAdd,
  polyDivide,
  ZERO,
  polyMultiply,
  polyPower,
  polyScale,
  trim,
  type RationalPolynomial,
} from "./rational-polynomial-math";
import { childrenOf, type Expr } from "./symbolic-expression";
import { agreesWithEngine, constantValue, floatOf, keepsWhole, STEP_ERROR } from "./symbolic-float";
import { remainderBudget, type RemainderBudget } from "./rational-coprime-math";
import { keepsRestriction, restrictionOf } from "./symbolic-ratio-restriction";

// Past this degree on either side a ratio is left to the other rules.
const MAX_DEGREE = 60;
const MAX_POWER = BigInt(MAX_DEGREE);
// The engine reads a written number to 15 significant digits, so a whole number past this is not one it keeps.
export const LARGEST_WRITTEN = 10n ** 15n - 1n;

export interface Ratio {
  top: RationalPolynomial;
  bottom: RationalPolynomial;
}

type Arithmetic = Expr & { kind: "arithmetic" };
export type RatioReader = (node: Expr) => Ratio | null;

const MINUS_ONE = fraction(-1n);
const X: RationalPolynomial = [fraction(0n), ONE];

/** A number as the decimal it is written as (its shortest round-trip text), so 0.1 is 1/10; null when not finite. */
function decimalFraction(value: number): Fraction | null {
  if (!Number.isFinite(value)) return null;
  const [mantissa = "0", exponent = "0"] = String(Math.abs(value)).split("e");
  const [whole = "0", part = ""] = mantissa.split(".");
  const digits = BigInt(`${whole}${part}`) * (value < 0 ? -1n : 1n);
  const scale = part.length - Number(exponent);
  return scale >= 0 ? fraction(digits, 10n ** BigInt(scale)) : fraction(digits * 10n ** BigInt(-scale));
}

const isWritten = (q: Fraction): boolean => q.numerator <= LARGEST_WRITTEN && -q.numerator <= LARGEST_WRITTEN && q.denominator <= LARGEST_WRITTEN;

/** The ratio, or null past MAX_DEGREE or with a coefficient the engine could not hold as written. */
const bounded = (ratio: Ratio): Ratio | null =>
  ratio.top.length - 1 > MAX_DEGREE || ratio.bottom.length - 1 > MAX_DEGREE || !ratio.top.every(isWritten) || !ratio.bottom.every(isWritten) ? null : ratio;

const sameCoefficients = (a: RationalPolynomial, b: RationalPolynomial): boolean =>
  a.length === b.length && a.every((q, k) => q.numerator === b[k]?.numerator && q.denominator === b[k]?.denominator);

/** a/b + c/d, over b alone when b and d are the same. */
function sum(a: Ratio, b: Ratio): Ratio | null {
  if (sameCoefficients(a.bottom, b.bottom)) return bounded({ top: polyAdd(a.top, b.top), bottom: a.bottom });
  return bounded({ top: polyAdd(polyMultiply(a.top, b.bottom), polyMultiply(b.top, a.bottom)), bottom: polyMultiply(a.bottom, b.bottom) });
}

const negated = (a: Ratio): Ratio => ({ top: polyScale(a.top, MINUS_ONE), bottom: a.bottom });

/** a/b ÷ c/d, null when c/d is 0. */
const quotient = (a: Ratio, b: Ratio): Ratio | null =>
  b.top.length === 0 ? null : bounded({ top: polyMultiply(a.top, b.bottom), bottom: polyMultiply(a.bottom, b.top) });

/** A part with x read as a constant that no identity shows to be one, which no rule may build a text from. */
const DISAGREES = "disagrees";

/** A part's reading: a ratio, null where it is none, or DISAGREES. */
type Read = Ratio | null | typeof DISAGREES;

type Reader = (node: Expr) => Read;

/** The one constant a ratio is (its top a constant times its bottom, so 0 over anything and x/x too), else null. */
function constantOf(ratio: Ratio): Fraction | null {
  if (ratio.top.length === 0) return ZERO;
  const { quotient, remainder } = polyDivide(ratio.top, ratio.bottom);
  return remainder.length === 0 && quotient.length <= 1 ? (quotient[0] ?? ZERO) : null;
}

/** The whole number a constant ratio exactly is, else null. */
function wholeValue(ratio: Ratio): bigint | null {
  const [top = fraction(0n)] = ratio.top;
  const [bottom] = ratio.bottom;
  if (ratio.top.length > 1 || ratio.bottom.length !== 1 || bottom === undefined) return null;
  const value = divide(top, bottom);
  return value.denominator === 1n ? value.numerator : null;
}

/** (a/b)ⁿ for a whole n with |n| ≤ MAX_DEGREE, null for 0⁰ and a negative power of 0, which the engine answers #NUM! or #DIV/0!. */
function wholePower(base: Ratio, exponent: Ratio): Ratio | null {
  const n = wholeValue(exponent);
  if (n === null || n > MAX_POWER || n < -MAX_POWER || (n === 0n && base.top.length === 0)) return null;
  const magnitude = Number(n < 0n ? -n : n);
  const degreeAfter = (p: RationalPolynomial): number => Math.max(p.length - 1, 0) * magnitude;
  if (degreeAfter(base.top) > MAX_DEGREE || degreeAfter(base.bottom) > MAX_DEGREE) return null;
  const raised = { top: polyPower(base.top, magnitude), bottom: polyPower(base.bottom, magnitude) };
  if (n >= 0n) return bounded(raised);
  return base.top.length === 0 ? null : bounded({ top: raised.bottom, bottom: raised.top });
}

/** A pass of the reader: the symbolic one checks a whole exponent against the engine; the exact one, under a numeric
 *  part the symbolic pass checks against the engine as a whole, does not. */
interface Pass {
  read: Reader;
  checksWhole: boolean;
}

/** Two parts read and combined; a part that disagrees makes the whole disagree. */
function bothRead(read: Reader, left: Expr, right: Expr, combine: (a: Ratio, b: Ratio) => Ratio | null): Read {
  const [a, b] = [read(left), read(right)];
  if (a === DISAGREES || b === DISAGREES) return DISAGREES;
  return a === null || b === null ? null : combine(a, b);
}

/** base^exponent read, for ^ and POWER alike; in the symbolic pass only where a whole exponent is whole to the engine too. */
const powerOf = ({ read, checksWhole }: Pass, base: Expr, exponent: Expr): Read =>
  bothRead(read, base, exponent, (left, right) => {
    const n = checksWhole ? wholeValue(right) : null;
    return n !== null && !keepsWhole(fraction(n), floatOf(exponent)) ? null : wholePower(left, right);
  });

/** Both sides of a binary node read and combined. */
function combined(pass: Pass, node: Arithmetic): Read {
  if (node.operator === "^") return powerOf(pass, node.left, node.right);
  return bothRead(pass.read, node.left, node.right, (left, right) => {
    if (node.operator === "+") return sum(left, right);
    if (node.operator === "-") return sum(left, negated(right));
    if (node.operator === "*") return bounded({ top: polyMultiply(left.top, right.top), bottom: polyMultiply(left.bottom, right.bottom) });
    return quotient(left, right);
  });
}

/** POWER(base, exponent) read as base^exponent; any other call is no ratio. */
function callRatio(pass: Pass, node: Expr & { kind: "call" }): Read {
  const [base, exponent] = node.args;
  const isPower = node.name.toUpperCase() === "POWER" && node.args.length === 2;
  return isPower && base !== undefined && exponent !== undefined ? powerOf(pass, base, exponent) : null;
}

/**
 * Whether the exact reading of a constant part agrees with the engine's own steps: (0.1 + 0.2 − 0.3)·2⁵⁴ reads exactly
 * as 0 but the engine computes 1, and integrating 0 would answer for another body. 0 over x agrees with 0.
 */
function agreesAsConstant(ratio: Ratio, value: number): boolean {
  const q = constantOf(ratio);
  return q !== null && agreesWithEngine(q, value);
}

/**
 * A part the engine has one constant for wherever it has a value: its exact reading where that is a constant that
 * agrees; else null for a part written from numbers alone, which the rules keep as written, and DISAGREES for a part
 * with x read otherwise (a ratio with x too), which they do not.
 */
function agreedConstant(ratio: Read, value: number, hasX: boolean): Read {
  if (ratio === null || ratio === DISAGREES) return ratio;
  if (agreesAsConstant(ratio, value)) return ratio;
  return hasX ? DISAGREES : null;
}

/** One step of reading a node, its parts read by the pass's `read`. */
const readStep =
  (isX: (node: Expr) => boolean, pass: Pass): Reader =>
  (node) => {
    const { read } = pass;
    if (node.kind === "number") {
      const value = decimalFraction(node.value);
      return value === null ? null : bounded({ top: trim([value]), bottom: [ONE] });
    }
    if (node.kind === "variable") return isX(node) ? { top: X, bottom: [ONE] } : null;
    if (node.kind === "negate") {
      const operand = read(node.operand);
      return operand === null || operand === DISAGREES ? operand : negated(operand);
    }
    if (node.kind === "call") return callRatio(pass, node);
    return node.kind === "arithmetic" ? combined(pass, node) : null;
  };

// Nodes are interned, so each is read once however often the rules ask for it.
function memoised<T>(readOnce: (node: Expr) => T): (node: Expr) => T {
  const memo = new Map<Expr, T>();
  return (node) => {
    const known = memo.get(node);
    if (known !== undefined) return known;
    const ratio = readOnce(node);
    memo.set(node, ratio);
    return ratio;
  };
}

const isSum = (node: Expr): boolean => node.kind === "arithmetic" && (node.operator === "+" || node.operator === "-");

/**
 * A sum with x read as a constant and no identity behind it: its terms may not cancel in the engine as they do on
 * paper. A product or quotient need not be shown constant by an identity, but where the engine has one constant for it the two must still agree (#404 holds what is left).
 */
const unprovenConstant = (read: Read): Read => (read !== null && read !== DISAGREES && constantOf(read) !== null ? DISAGREES : read);

/**
 * The ratio reader for the rules, which reads a part only where its ratio's reduced divisor keeps every point the part is
 * an error at (symbolic-ratio-restriction.ts); the exact ratio wherever it is one, for telling a part that is 0
 * wherever it has a value; and which parts hold a part with x read as a constant that no identity shows to be one.
 */
export interface RatioReading {
  // A ratio only where its reduced divisor keeps every point the part is an error at; the other reads any exact ratio.
  read: RatioReader;
  readUnrestricted: RatioReader;
  // A part holding a sum with x read as a constant that no identity the engine keeps shows to be one: no text may use it.
  disagrees: (node: Expr) => boolean;
  // The exact-remainder work left to the restriction checks, shared by every part one reading reads.
  budget: RemainderBudget;
}

/** Whether the node reads exactly with a constant divisor, the shape a constant or a polynomial needs before its proof. */
export const hasConstantDivisor = (read: RatioReader, node: Expr): boolean => read(node)?.bottom.length === 1;

const wholeExponentOf =
  (read: RatioReader) =>
  (exponent: Expr): bigint | null => {
    const ratio = read(exponent);
    return ratio === null ? null : wholeValue(ratio);
  };

/** The reader that declines a ratio whose reduced divisor drops a point where the part is an error. */
function restricted(readUnrestricted: RatioReader, hasX: (node: Expr) => boolean, maxDegree: number, budget: RemainderBudget): RatioReader {
  const reading = { isVarying: hasX, read: readUnrestricted, wholeExponent: wholeExponentOf(readUnrestricted), maxDegree };
  const restriction = restrictionOf(reading, childrenOf);
  return memoised((node) => {
    const ratio = readUnrestricted(node);
    return ratio === null || !keepsRestriction(ratio, restriction(node), budget) ? null : ratio;
  });
}

/**
 * The reader of nodes as ratios of polynomials in the variable `isX` names. A whole part from numbers alone is read
 * exactly and then checked once against the value the engine computes for it, so a step inside it may cancel as long
 * as the part as a whole agrees; a part with x the engine has one constant for is read through its parts and checked
 * the same way. A part the engine answers an error for is read as nothing. The restricted reading declines a part
 * holding a divisor or power base past `maxDivisorDegree`, the largest a rule integrates.
 */
export function ratioReading(isX: (node: Expr) => boolean, maxDivisorDegree: number): RatioReading {
  const hasX = memoised((node: Expr): boolean => isX(node) || childrenOf(node).some(hasX));
  const exact: Reader = memoised((node) => readStep(isX, { read: exact, checksWhole: false })(node));
  const read: Reader = memoised((node) => {
    const value = node.kind === "number" ? null : constantValue(node);
    if (value === STEP_ERROR) return null;
    // A part with x is read through its parts' own checks; one from numbers alone is checked once, as a whole.
    if (value !== null)
      return hasX(node) ? agreedConstant(readStep(isX, { read, checksWhole: true })(node), value, true) : agreedConstant(exact(node), value, false);
    const step = readStep(isX, { read, checksWhole: true })(node);
    return hasX(node) && isSum(node) ? unprovenConstant(step) : step;
  });
  const disagrees = memoised((node: Expr): boolean => read(node) === DISAGREES || childrenOf(node).some(disagrees));
  const readUnrestricted = (node: Expr): Ratio | null => {
    const result = read(node);
    return result === DISAGREES ? null : result;
  };
  const budget = remainderBudget();
  return { read: restricted(readUnrestricted, hasX, maxDivisorDegree, budget), readUnrestricted, disagrees, budget };
}
