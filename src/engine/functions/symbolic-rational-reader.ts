/**
 * A LAMBDA body read as a ratio of two polynomials in x with exact rational coefficients, for INTEG.TEXT's
 * partial fractions: numbers, x, negation, +, −, *, / and whole powers (negative ones too, by ^ or POWER). A number is read
 * as the decimal it is written as, so no coefficient moves. Anything else, or a degree past
 * MAX_DEGREE on either side, or a coefficient whose numerator or denominator reaches 10^15, is null, and so is a part
 * written from numbers alone whose exact value disagrees with the value the engine computes for it. A part with x is
 * also read in doubles by the engine's own steps, coefficient by coefficient, and one whose exact coefficients disagree
 * with those is reported as disagreeing: its terms do not cancel in the engine as they do on paper. Pure.
 */

import type { Fraction } from "./rational-math";
import { divide, fraction, ONE, polyAdd, polyMultiply, polyPower, polyScale, trim, type RationalPolynomial } from "./rational-polynomial-math";
import type { Expr } from "./symbolic-expression";
import { agreesWithEngine, numberTreeValue, STEP_ERROR } from "./symbolic-float";
import { coefficientsAgree, floatAdd, floatMultiply, floatNegate, floatPower, floatSubtract, type FloatPolynomial } from "./symbolic-float-polynomial";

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

interface FloatRatio {
  top: FloatPolynomial;
  bottom: FloatPolynomial;
}

/** A part's exact ratio beside the one the engine's own steps reach, coefficient by coefficient. */
interface Reading {
  exact: Ratio;
  float: FloatRatio;
}

/** A part with x whose exact ratio the engine's own steps do not reach: no rule may integrate it, whole or term by term. */
const DISAGREES = "disagrees";

/** A part's reading, null where it is no ratio, or DISAGREES. */
type Read = Reading | null | typeof DISAGREES;

/** Turns a combined exact ratio and its double counterpart into a reading. */
type Keep = (exact: Ratio | null, float: FloatRatio) => Read;

/** Keeps a reading only where every exact coefficient agrees with the engine's, so no cancellation is read that it does not make. */
function agreed(exact: Ratio | null, float: FloatRatio): Read {
  if (exact === null) return null;
  return coefficientsAgree(exact.top, float.top) && coefficientsAgree(exact.bottom, float.bottom) ? { exact, float } : DISAGREES;
}

/** Keeps any reading: for the steps inside a part written from numbers alone, which is checked once as a whole. */
const unchecked: Keep = (exact, float) => (exact === null ? null : { exact, float });

type FloatStep = (a: FloatPolynomial, b: FloatPolynomial) => number[];

/** a/b ± c/d, over b alone when b and d are the same; `negate` says whether the second part is subtracted. */
function sum(keep: Keep, a: Reading, b: Reading, negate: boolean): Read {
  const second = negate ? negated(b.exact) : b.exact;
  const step: FloatStep = negate ? floatSubtract : floatAdd;
  if (sameCoefficients(a.exact.bottom, b.exact.bottom)) {
    return keep(bounded({ top: polyAdd(a.exact.top, second.top), bottom: a.exact.bottom }), { top: step(a.float.top, b.float.top), bottom: a.float.bottom });
  }
  const exact = {
    top: polyAdd(polyMultiply(a.exact.top, b.exact.bottom), polyMultiply(second.top, a.exact.bottom)),
    bottom: polyMultiply(a.exact.bottom, b.exact.bottom),
  };
  const float = {
    top: step(floatMultiply(a.float.top, b.float.bottom), floatMultiply(b.float.top, a.float.bottom)),
    bottom: floatMultiply(a.float.bottom, b.float.bottom),
  };
  return keep(bounded(exact), float);
}

const negated = (a: Ratio): Ratio => ({ top: polyScale(a.top, MINUS_ONE), bottom: a.bottom });

const negatedReading = (a: Reading): Reading => ({ exact: negated(a.exact), float: { top: floatNegate(a.float.top), bottom: a.float.bottom } });

/** a/b × c/d. */
const product = (keep: Keep, a: Reading, b: Reading): Read =>
  keep(bounded({ top: polyMultiply(a.exact.top, b.exact.top), bottom: polyMultiply(a.exact.bottom, b.exact.bottom) }), {
    top: floatMultiply(a.float.top, b.float.top),
    bottom: floatMultiply(a.float.bottom, b.float.bottom),
  });

/** a/b ÷ c/d, null when c/d is 0. */
const quotient = (keep: Keep, a: Reading, b: Reading): Read =>
  b.exact.top.length === 0
    ? null
    : keep(bounded({ top: polyMultiply(a.exact.top, b.exact.bottom), bottom: polyMultiply(a.exact.bottom, b.exact.top) }), {
        top: floatMultiply(a.float.top, b.float.bottom),
        bottom: floatMultiply(a.float.bottom, b.float.top),
      });

/** The whole number a constant ratio exactly is, else null. */
function wholeValue(ratio: Ratio): bigint | null {
  const [top = fraction(0n)] = ratio.top;
  const [bottom] = ratio.bottom;
  if (ratio.top.length > 1 || ratio.bottom.length !== 1 || bottom === undefined) return null;
  const value = divide(top, bottom);
  return value.denominator === 1n ? value.numerator : null;
}

/** (a/b)ⁿ for a whole n with |n| ≤ MAX_DEGREE, null for 0⁰ and a negative power of 0, which the engine answers #NUM! or #DIV/0!. */
function wholePower(keep: Keep, base: Reading, exponent: Ratio): Read {
  const n = wholeValue(exponent);
  if (n === null || n > MAX_POWER || n < -MAX_POWER || (n === 0n && base.exact.top.length === 0)) return null;
  const magnitude = Number(n < 0n ? -n : n);
  const degreeAfter = (p: RationalPolynomial): number => Math.max(p.length - 1, 0) * magnitude;
  if (degreeAfter(base.exact.top) > MAX_DEGREE || degreeAfter(base.exact.bottom) > MAX_DEGREE) return null;
  const raised = { top: polyPower(base.exact.top, magnitude), bottom: polyPower(base.exact.bottom, magnitude) };
  const floatRaised = { top: floatPower(base.float.top, magnitude), bottom: floatPower(base.float.bottom, magnitude) };
  if (n >= 0n) return keep(bounded(raised), floatRaised);
  if (base.exact.top.length === 0) return null;
  return keep(bounded({ top: raised.bottom, bottom: raised.top }), { top: floatRaised.bottom, bottom: floatRaised.top });
}

type ReadingReader = (node: Expr) => Read;

/** Two parts read and combined; a part that disagrees makes the whole disagree. */
function bothRead(read: ReadingReader, left: Expr, right: Expr, combine: (a: Reading, b: Reading) => Read): Read {
  const [a, b] = [read(left), read(right)];
  if (a === DISAGREES || b === DISAGREES) return DISAGREES;
  return a === null || b === null ? null : combine(a, b);
}

/** base^exponent read, for ^ and POWER alike. */
const powerOf = (read: ReadingReader, keep: Keep, base: Expr, exponent: Expr): Read =>
  bothRead(read, base, exponent, (left, right) => wholePower(keep, left, right.exact));

/** Both sides of a binary node read and combined. */
function combined(read: ReadingReader, keep: Keep, node: Arithmetic): Read {
  const { operator } = node;
  if (operator === "^") return powerOf(read, keep, node.left, node.right);
  return bothRead(read, node.left, node.right, (left, right) => {
    if (operator === "+" || operator === "-") return sum(keep, left, right, operator === "-");
    return operator === "*" ? product(keep, left, right) : quotient(keep, left, right);
  });
}

/** POWER(base, exponent) read as base^exponent; any other call is no ratio. */
function callReading(read: ReadingReader, keep: Keep, node: Expr & { kind: "call" }): Read {
  const [base, exponent] = node.args;
  const isPower = node.name.toUpperCase() === "POWER" && node.args.length === 2;
  return isPower && base !== undefined && exponent !== undefined ? powerOf(read, keep, base, exponent) : null;
}

/**
 * The exact reading of a part written from numbers alone, or null where the engine's own steps do not reach it:
 * (0.1 + 0.2 − 0.3)·2⁵⁴ reads exactly as 0 but the engine computes 1, and integrating 0 would answer for another body.
 */
function agreedConstant(reading: Read, value: number): Reading | null {
  const ratio = reading === null || reading === DISAGREES ? null : reading.exact;
  const [top = fraction(0n)] = ratio?.top ?? [];
  const [bottom] = ratio?.bottom ?? [];
  if (ratio === null || bottom === undefined || ratio.top.length > 1 || ratio.bottom.length !== 1) return null;
  if (!agreesWithEngine(divide(top, bottom), value)) return null;
  // The double ratio keeps the exact one's divisor, so the two stay coefficient for coefficient alike.
  const divisor = Number(bottom.numerator) / Number(bottom.denominator);
  return { exact: ratio, float: { top: [value * divisor], bottom: [divisor] } };
}

/** One step of reading a node, its parts read by `read` and each combination kept or not by `keep`. */
const readStep =
  (isX: (node: Expr) => boolean, read: ReadingReader, keep: Keep): ReadingReader =>
  (node) => {
    if (node.kind === "number") {
      const value = decimalFraction(node.value);
      return value === null ? null : keep(bounded({ top: trim([value]), bottom: [ONE] }), { top: [node.value], bottom: [1] });
    }
    if (node.kind === "variable") return isX(node) ? { exact: { top: X, bottom: [ONE] }, float: { top: [0, 1], bottom: [1] } } : null;
    if (node.kind === "negate") {
      const operand = read(node.operand);
      if (operand === null || operand === DISAGREES) return operand;
      const negative = negatedReading(operand);
      return keep(negative.exact, negative.float);
    }
    if (node.kind === "call") return callReading(read, keep, node);
    return node.kind === "arithmetic" ? combined(read, keep, node) : null;
  };

// Nodes are interned, so each is read once however often the rules ask for it.
function memoised(readOnce: ReadingReader): ReadingReader {
  const memo = new Map<Expr, Read>();
  return (node) => {
    const known = memo.get(node);
    if (known !== undefined) return known;
    const reading = readOnce(node);
    memo.set(node, reading);
    return reading;
  };
}

/** The ratio reader, and which parts with x it reads as a ratio the engine's own steps do not reach. */
export interface RatioReading {
  read: RatioReader;
  disagrees: (node: Expr) => boolean;
}

/**
 * The reader of nodes as ratios of polynomials in the variable `isX` names. A whole part written from numbers alone is
 * read exactly and then checked once against the value the engine computes for it, so a step inside it may cancel as
 * long as the part as a whole agrees; such a part that disagrees is no ratio, and is kept as written. A part with x is
 * checked at every step, coefficient by coefficient, and one that disagrees is reported as such. A part the engine
 * answers an error for is read as nothing.
 */
export function ratioReading(isX: (node: Expr) => boolean): RatioReading {
  const exact: ReadingReader = memoised((node) => readStep(isX, exact, unchecked)(node));
  const read: ReadingReader = memoised((node) => {
    const value = node.kind === "number" ? null : numberTreeValue(node);
    if (value === STEP_ERROR) return null;
    return value === null ? readStep(isX, read, agreed)(node) : agreedConstant(exact(node), value);
  });
  return {
    read: (node) => {
      const reading = read(node);
      return reading === null || reading === DISAGREES ? null : reading.exact;
    },
    disagrees: (node) => read(node) === DISAGREES,
  };
}
