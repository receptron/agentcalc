/**
 * A LAMBDA body read as a ratio of two polynomials in x with exact rational coefficients, for INTEG.TEXT's
 * partial fractions: numbers, x, negation, +, −, *, / and whole powers (negative ones too, by ^ or POWER). A number is read
 * as the decimal it is written as, so no coefficient moves. Anything else, or a degree past
 * MAX_DEGREE on either side, or a coefficient whose numerator or denominator reaches 10^15, is null.
 *
 * Each part is also read in doubles by the engine's own steps, and a coefficient is held where that double is the one
 * nearest its exact value. A part written from numbers alone that the engine does not hold is no usable ratio: the
 * rules keep it as written, so their text computes what the body does. A sum that cancels past rounding is read only
 * where its contributions and result are held; any other is reported as disagreeing, and no rule integrates it. Pure.
 */

import type { Fraction } from "./rational-math";
import { power } from "../math-ops";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { add, divide, fraction, multiply, ONE, polyMultiply, polyPower, polyScale, trim, type RationalPolynomial } from "./rational-polynomial-math";
import type { Expr } from "./symbolic-expression";
import { agreesWithEngine, numberTreeValue, STEP_ERROR } from "./symbolic-float";
import {
  cancelsPastRounding,
  fitted,
  floatAdd,
  floatDivide,
  floatMultiply,
  floatNegate,
  floatPower,
  floatSubtract,
  heldCoefficients,
  nearestDouble,
  productInputsHeld,
  type FloatPolynomial,
} from "./symbolic-float-polynomial";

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

const sameDoubles = (a: FloatPolynomial, b: FloatPolynomial): boolean => a.length === b.length && a.every((c, k) => c === b[k]);

/** A ratio over a constant is kept over 1, so its top is the polynomial the engine's quotients compute. */
const isConstant = (p: RationalPolynomial): boolean => p.length <= 1;

/** Which coefficients of a bottom are the doubles nearest their exact values. */
const bottomHeld = (r: Reading): boolean[] => r.exact.bottom.map((q, k) => r.float.bottom[k] === nearestDouble(q));

/**
 * How a reading may be used: written exactly into a text, or only as a factor such as an exponent or a slope, whose
 * rounding the text multiplies rather than cancels (a constant from numbers alone the engine computes up to rounding),
 * or not at all.
 */
type Use = "written" | "factor" | "none";

const USE_ORDER: readonly Use[] = ["none", "factor", "written"];

const weaker = (a: Use, b: Use): Use => (USE_ORDER.indexOf(a) <= USE_ORDER.indexOf(b) ? a : b);

/** A part's exact ratio beside its doubles from the engine's own steps, which top coefficients are held, and whether it may be written. */
interface Reading {
  exact: Ratio;
  float: { top: FloatPolynomial; bottom: FloatPolynomial };
  held: readonly boolean[];
  use: Use;
}

/** A part with x read as a sum that cancels past rounding where the engine's doubles do not: no rule may integrate it. */
const DISAGREES = "disagrees";

/** A part's reading, null where it is no ratio, or DISAGREES. */
type Read = Reading | null | typeof DISAGREES;

/** Whether a cancellation is checked: off inside a part written from numbers alone, which is checked once as a whole. */
type Mode = "checked" | "unchecked";

/** A reading from an exact ratio (null past the bounds) and its doubles, cut to the exact ratio's length. */
function reading(exact: Ratio | null, float: Reading["float"], inputsHeld: (k: number) => boolean, use: Use): Reading | null {
  const ratio = exact === null ? null : bounded(exact);
  if (ratio === null) return null;
  const top = fitted(float.top, ratio.top.length);
  return { exact: ratio, float: { top, bottom: fitted(float.bottom, ratio.bottom.length) }, held: heldCoefficients(ratio.top, top, inputsHeld), use };
}

const constant = (q: Fraction, value: number, inputsHeld: boolean, use: Use): Reading | null =>
  reading({ top: trim([q]), bottom: [ONE] }, { top: [value], bottom: [1] }, () => inputsHeld, use);

const negated = (a: Reading): Reading | null =>
  reading(
    { top: polyScale(a.exact.top, MINUS_ONE), bottom: a.exact.bottom },
    { top: floatNegate(a.float.top), bottom: a.float.bottom },
    (k) => a.held[k] === true,
    a.use,
  );

/** a·b, as polynomials over their bottoms. */
function product(a: Reading, b: Reading): Reading | null {
  const top = polyMultiply(a.exact.top, b.exact.top);
  const float = { top: floatMultiply(a.float.top, b.float.top), bottom: floatMultiply(a.float.bottom, b.float.bottom) };
  return reading(
    { top, bottom: polyMultiply(a.exact.bottom, b.exact.bottom) },
    float,
    productInputsHeld(a.exact.top, a.held, b.exact.top, b.held),
    weaker(a.use, b.use),
  );
}

/** a / b, dividing each coefficient by a constant b as the engine divides, else over b; null when b is 0. */
function quotient(a: Reading, b: Reading): Reading | null {
  if (b.exact.top.length === 0) return null;
  const use = weaker(a.use, b.use);
  const [divisor] = b.exact.top;
  if (isConstant(b.exact.top) && isConstant(b.exact.bottom) && divisor !== undefined) {
    const top = polyScale(a.exact.top, divide(ONE, divisor));
    const float = { top: floatDivide(a.float.top, b.float.top[0] ?? 1), bottom: a.float.bottom };
    return reading({ top, bottom: a.exact.bottom }, float, (k) => a.held[k] === true && b.held[0] === true, use);
  }
  const float = { top: floatMultiply(a.float.top, b.float.bottom), bottom: floatMultiply(a.float.bottom, b.float.top) };
  const exact = { top: polyMultiply(a.exact.top, b.exact.bottom), bottom: polyMultiply(a.exact.bottom, b.exact.top) };
  return reading(exact, float, productInputsHeld(a.exact.top, a.held, b.exact.bottom, bottomHeld(b)), use);
}

/** One side of a sum over the other's bottom: its top, the top's doubles and which of them are held. */
interface Term {
  top: RationalPolynomial;
  float: FloatPolynomial;
  held: (k: number) => boolean;
}

/** The side's top as it is, when both sides share a bottom. */
const asIs = (a: Reading): Term => ({ top: a.exact.top, float: a.float.top, held: (k) => a.held[k] ?? true });

/** The side's top multiplied by the other side's bottom. */
const across = (a: Reading, b: Reading): Term => ({
  top: polyMultiply(a.exact.top, b.exact.bottom),
  float: floatMultiply(a.float.top, b.float.bottom),
  held: productInputsHeld(a.exact.top, a.held, b.exact.bottom, bottomHeld(b)),
});

/** Whether a sum over the shared bottom adds what the engine adds: tops over 1, or the same bottom in doubles too. */
const sharesBottom = (a: Reading, b: Reading): boolean => sameCoefficients(a.exact.bottom, b.exact.bottom) && sameDoubles(a.float.bottom, b.float.bottom);

/** Whether the sum cancels past rounding at a degree where a contribution, or the result, is not held. */
function cancelsUnheld(left: Term, right: Term, top: RationalPolynomial, float: FloatPolynomial): boolean {
  const zero = fraction(0n);
  return Array.from({ length: Math.max(left.top.length, right.top.length) }).some((_, k) => {
    const [a = zero, b = zero, sum = zero] = [left.top[k], right.top[k], top[k]];
    return cancelsPastRounding(a, b, sum) && !(left.held(k) && right.held(k) && float[k] === nearestDouble(sum));
  });
}

/** a ± b: over the shared bottom, else across; DISAGREES where it cancels past rounding unheld and `mode` checks. */
function sum(mode: Mode, a: Reading, b: Reading, subtract: boolean): Read {
  const shared = sharesBottom(a, b);
  const [left, signed] = shared ? [asIs(a), asIs(b)] : [across(a, b), across(b, a)];
  const right = subtract ? { ...signed, top: polyScale(signed.top, MINUS_ONE) } : signed;
  const top = trim(
    Array.from({ length: Math.max(left.top.length, right.top.length) }, (_, k) => add(left.top[k] ?? fraction(0n), right.top[k] ?? fraction(0n))),
  );
  const float = (subtract ? floatSubtract : floatAdd)(left.float, signed.float);
  if (mode === "checked" && cancelsUnheld(left, right, top, float)) return DISAGREES;
  const bottom = shared ? a.exact.bottom : polyMultiply(a.exact.bottom, b.exact.bottom);
  const floatBottom = shared ? a.float.bottom : floatMultiply(a.float.bottom, b.float.bottom);
  // Over a shared bottom with x the engine adds two quotients, not two tops, so a coefficient both give is not held.
  const bothGive = (k: number): boolean => !isConstant(bottom) && (left.top[k]?.numerator ?? 0n) !== 0n && (right.top[k]?.numerator ?? 0n) !== 0n;
  return reading({ top, bottom }, { top: float, bottom: floatBottom }, (k) => left.held(k) && right.held(k) && !bothGive(k), weaker(a.use, b.use));
}

/** The whole number a held constant reading is, else null. */
function wholeValue(exponent: Reading): bigint | null {
  const { top, bottom } = exponent.exact;
  const [value = fraction(0n)] = top;
  if (exponent.use === "none" || top.length > 1 || !isConstant(bottom) || exponent.held.some((held) => !held)) return null;
  const whole = divide(value, bottom[0] ?? ONE);
  return whole.denominator === 1n ? whole.numerator : null;
}

/** cⁿ of a constant c, its double by the engine's own power; null where the engine's is an error. */
function constantPower(base: Reading, n: number): Reading | null {
  const [q = fraction(0n)] = base.exact.top;
  const value = power(base.float.top[0] ?? 0, n);
  if (isSpreadsheetErrorValue(value) || !Number.isFinite(value)) return null;
  const raised = Array.from({ length: Math.abs(n) }).reduce<Fraction>((product) => multiply(product, q), ONE);
  const exact = n < 0 ? divide(ONE, raised) : raised;
  return constant(exact, value, base.held.every(Boolean), base.use);
}

/** (a/b)ⁿ of a polynomial ratio with x, |n| ≤ MAX_DEGREE; a negative n swaps top and bottom. */
function polynomialPower(base: Reading, n: number): Reading | null {
  const magnitude = Math.abs(n);
  const degreeAfter = (p: RationalPolynomial): number => Math.max(p.length - 1, 0) * magnitude;
  if (degreeAfter(base.exact.top) > MAX_DEGREE || degreeAfter(base.exact.bottom) > MAX_DEGREE) return null;
  const top = { exact: polyPower(base.exact.top, magnitude), float: floatPower(base.float.top, magnitude) };
  const bottom = { exact: polyPower(base.exact.bottom, magnitude), float: floatPower(base.float.bottom, magnitude) };
  const [over, under] = n >= 0 ? [top, bottom] : [bottom, top];
  const allHeld = base.held.every(Boolean) && bottomHeld(base).every(Boolean);
  return reading({ top: over.exact, bottom: under.exact }, { top: over.float, bottom: under.float }, () => allHeld, base.use);
}

/** baseⁿ for a whole n with |n| ≤ MAX_DEGREE; null for 0⁰ and a negative power of 0, which the engine answers #NUM! or #DIV/0!. */
function wholePower(base: Reading, exponent: Reading): Reading | null {
  const n = wholeValue(exponent);
  if (n === null || n > MAX_POWER || n < -MAX_POWER || (n <= 0n && base.exact.top.length === 0)) return null;
  const isConstantBase = isConstant(base.exact.top) && isConstant(base.exact.bottom);
  return isConstantBase ? constantPower(base, Number(n)) : polynomialPower(base, Number(n));
}

type ReadingReader = (node: Expr) => Read;

/** Two parts read and combined; a part that disagrees makes the whole disagree. */
function bothRead(read: ReadingReader, left: Expr, right: Expr, combine: (a: Reading, b: Reading) => Read): Read {
  const [a, b] = [read(left), read(right)];
  if (a === DISAGREES || b === DISAGREES) return DISAGREES;
  return a === null || b === null ? null : combine(a, b);
}

/** base^exponent read, for ^ and POWER alike. */
const powerOf = (read: ReadingReader, base: Expr, exponent: Expr): Read => bothRead(read, base, exponent, wholePower);

/** Both sides of a binary node read and combined. */
function combined(read: ReadingReader, mode: Mode, node: Arithmetic): Read {
  const { operator } = node;
  if (operator === "^") return powerOf(read, node.left, node.right);
  return bothRead(read, node.left, node.right, (left, right) => {
    if (operator === "+" || operator === "-") return sum(mode, left, right, operator === "-");
    return operator === "*" ? product(left, right) : quotient(left, right);
  });
}

/** POWER(base, exponent) read as base^exponent; any other call is no ratio. */
function callReading(read: ReadingReader, node: Expr & { kind: "call" }): Read {
  const [base, exponent] = node.args;
  const isPower = node.name.toUpperCase() === "POWER" && node.args.length === 2;
  return isPower && base !== undefined && exponent !== undefined ? powerOf(read, base, exponent) : null;
}

/** A number as written: its decimal, and the double it is, which is always the one nearest that decimal. */
function numberReading(value: number): Reading | null {
  const q = decimalFraction(value);
  return q === null ? null : constant(q, value, true, "written");
}

/** One step of reading a node, its parts read by `read`. */
const readStep =
  (isX: (node: Expr) => boolean, read: ReadingReader, mode: Mode): ReadingReader =>
  (node) => {
    if (node.kind === "number") return numberReading(node.value);
    if (node.kind === "variable") return isX(node) ? reading({ top: X, bottom: [ONE] }, { top: [0, 1], bottom: [1] }, () => true, "written") : null;
    if (node.kind === "negate") {
      const operand = read(node.operand);
      return operand === null || operand === DISAGREES ? operand : negated(operand);
    }
    if (node.kind === "call") return callReading(read, node);
    return node.kind === "arithmetic" ? combined(read, mode, node) : null;
  };

/**
 * A part written from numbers alone, read exactly as a whole beside the value the engine computes for it: usable only
 * where that value is the double nearest the exact one, so (0.1 + 0.2)·x is written with 0.1 + 0.2 as the body has it.
 */
function wholeConstant(whole: Read, value: number): Reading | null {
  const ratio = whole === null || whole === DISAGREES ? null : whole.exact;
  const [top = fraction(0n)] = ratio?.top ?? [];
  if (ratio === null || !isConstant(ratio.top) || !isConstant(ratio.bottom)) return null;
  const q = divide(top, ratio.bottom[0] ?? ONE);
  if (value === nearestDouble(q)) return constant(q, value, true, "written");
  return constant(q, value, true, agreesWithEngine(q, value) ? "factor" : "none");
}

// Nodes are interned, so each is read once however often the rules ask for it.
function memoised(readOnce: ReadingReader): ReadingReader {
  const memo = new Map<Expr, Read>();
  return (node) => {
    const known = memo.get(node);
    if (known !== undefined) return known;
    const result = readOnce(node);
    memo.set(node, result);
    return result;
  };
}

/** The ratio reader, and which parts with x it reads as a sum that cancels where the engine's doubles do not. */
export interface RatioReading {
  read: RatioReader;
  /** The reader for an exponent or a slope, which also takes a constant from numbers alone the engine computes up to rounding. */
  readFactor: RatioReader;
  disagrees: (node: Expr) => boolean;
}

/**
 * The reader of nodes as ratios of polynomials in the variable `isX` names. A whole part written from numbers alone is
 * read exactly and then checked once against the value the engine computes for it, so a step inside it may cancel as
 * long as the part as a whole is held. A part the engine answers an error for is read as nothing.
 */
export function ratioReading(isX: (node: Expr) => boolean): RatioReading {
  const exact: ReadingReader = memoised((node) => readStep(isX, exact, "unchecked")(node));
  const read: ReadingReader = memoised((node) => {
    const value = node.kind === "number" ? null : numberTreeValue(node);
    if (value === STEP_ERROR) return null;
    return value === null ? readStep(isX, read, "checked")(node) : wholeConstant(exact(node), value);
  });
  const readAs =
    (least: Use): RatioReader =>
    (node) => {
      const result = read(node);
      if (result === null || result === DISAGREES || weaker(result.use, least) !== least) return null;
      // x cancelled from a constant: no whole-part check reaches it, so it is read only where its double is held.
      const isCheckedConstant = numberTreeValue(node) !== null || !isConstant(result.exact.top) || !isConstant(result.exact.bottom);
      return isCheckedConstant || result.held.every(Boolean) ? result.exact : null;
    };
  return { read: readAs("written"), readFactor: readAs("factor"), disagrees: (node) => read(node) === DISAGREES };
}

/** A constant ratio as one fraction below 10^15 in numerator and denominator, else null. */
export function ratioConstant(ratio: Ratio | null): Fraction | null {
  const [top = fraction(0n)] = ratio?.top ?? [];
  const [bottom] = ratio?.bottom ?? [];
  if (ratio === null || bottom === undefined || ratio.top.length > 1 || ratio.bottom.length !== 1) return null;
  const value = divide(top, bottom);
  return isWritten(value) ? value : null;
}

/** A ratio over a constant as a polynomial whose coefficients are each below 10^15 in numerator and denominator, else null. */
export function ratioPolynomial(ratio: Ratio | null): RationalPolynomial | null {
  const [divisor] = ratio?.bottom ?? [];
  if (ratio === null || divisor === undefined || ratio.bottom.length !== 1) return null;
  const polynomial = polyScale(ratio.top, divide(ONE, divisor));
  return polynomial.every(isWritten) ? polynomial : null;
}
