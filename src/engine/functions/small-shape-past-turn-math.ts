/**
 * I_x(a, b) past the turning point with a small b, y = 1 − x. There a small b keeps the answer small, and every other route
 * answers 1 − (the upper part), which cancels. Here the answer is −expm1(b·M) with M = ln I_y(b, a) / b,
 *   M = ln y − ln Γ(1 + b) / b + [ln Γ(a + b) − ln Γ(a)] / b + ln(1 + b S) / b,   S = Σₙ₌₁ (1 − a)ₙ yⁿ / (n! (n + b)),
 * each part formed over b without cancelling, so M keeps a few ulps of |ln y| and ln a, and b, even subnormal, is
 * multiplied in once at the end.
 */

import { ddAdd, ddDivideBy, ddMultiply, ddNegate, ddOf, ddValue, twoProduct, twoSum, type DoubleDouble } from "./double-double-math";
import { ddExp } from "./double-double-log-math";
import { farShapeDifference, SERIES_REACH } from "./far-shape-difference-math";

const EULER_GAMMA = 0.5772156649015329;
// ζ(k) − 1 for k = 2, 3, …: the terms of ln Γ(1 + b) + ln(1 + b) − (1 − γ) b, as (−b)^k (ζ(k) − 1) / k.
const ZETA_MINUS_ONE = [
  0.6449340668482264, 0.2020569031595943, 0.08232323371113819, 0.03692775514336993, 0.01734306198444914, 0.008349277381922827, 0.00407735619794434,
  0.0020083928260822143, 0.0009945751278180853, 0.0004941886041194645, 0.0002460865533080483, 0.00012271334757848915, 6.124813505870483e-5,
  3.058823630702049e-5, 1.528225940865187e-5, 7.637197637899763e-6, 3.81729326499984e-6, 1.908212716553939e-6, 9.539620338727962e-7,
];
const FIRST_ZETA_POWER = 2;
// The largest b taken: the ζ series' terms then fall by 8 each, so the table above reaches a double's digits.
export const SMALL_SHAPE = 0.25;
// Below this a, M grows like 1/a and its rounding can move the answer by an ulp; for comparable tiny shapes that
// answer sits near ½, where the subtraction this route avoids does not cancel, on a plateau BETA.INV bisects.
const SMALLEST_FIRST_SHAPE = 1e-3;
// Past the turning point a·y < 1 + b; the series' terms grow to about e^(a·y) before they fall.
const SPAN = 1 + SMALL_SHAPE;
const HALF = 0.5;
const STIRLING_FROM = 10;
const EPSILON = 1e-16;
const MAX_ITERATIONS = 200;
// Below it S ≈ y/2 is so small that its double's rounding falls under a pair's last digit of M, ln y being past thirty.
const FAR_Y = 2 ** -50;
// Below this −expm1(t) is −t to the last bit, though M itself is rounded first; above it the answer stays normal when
// halved, so halving it is exact.
const LINEAR_BELOW = 1e-300;
// Below it e^x − 1 as a pair is its Taylor series, whose terms past EXPM1_SERIES_TERMS fall under a pair's last digit;
// from it e^x − 1 is taken from e^x as a pair, the 1 it subtracts costing a pair at most this many bits.
const PAIRED_EXPM1_FROM = 2 ** -20;
const EXPM1_SERIES_TERMS = 7;
// e^x as a pair holds for |x| below this (double-double-log-math.ts); past it e^x is far below 1 or overflows.
const PAIRED_EXPM1_BELOW = 340;

/** (δ(x + b) − δ(x)) / b for δ the remainder of ln Γ past Stirling's formula, x ≥ 10. */
export type StirlingRiseOverB = (x: number, b: number) => number;

/** ln(1 + r) / r, 1 where r is below a double's digits. */
const relativeLog = (r: number): number => (Math.abs(r) < EPSILON ? 1 : Math.log1p(r) / r);

/** ((x + b)^−power − x^−power) / b, its limit −power / x^(power + 1) where b / x is below a double's digits. */
export function inversePowerRiseOverB(power: number, x: number, b: number): number {
  const ratio = b / x;
  // Powers of 1 / x, not of x: x^power can overflow where the answer is still a (subnormal) double.
  const inverse = 1 / x;
  if (ratio < EPSILON) return -power * inverse ** (power + 1);
  return (Math.expm1(-power * Math.log1p(ratio)) / b) * inverse ** power;
}

/** ln Γ(1 + b) / b for 0 ≤ b ≤ SMALL_SHAPE, its Taylor series about 1 with ln(1 + b) split off; −γ at b = 0. */
export function logGammaOnePlusOverB(b: number): number {
  const tail = ZETA_MINUS_ONE.reduceRight((sum, zeta, index) => sum * -b + zeta / (index + FIRST_ZETA_POWER), 0);
  return -relativeLog(b) + (1 - EULER_GAMMA) + b * tail;
}

/** −ln(1 + b/z) / b, one step of Γ(z + 1) = z Γ(z): over z below a ratio of 1, over b from it, and as a difference of
 *  logarithms only where b/z overflows, since that difference keeps only an ulp of ln z. */
function recurrenceStepOverB(z: number, b: number): number {
  const ratio = b / z;
  if (!Number.isFinite(ratio)) return (Math.log(z) - Math.log(z + b)) / b;
  return ratio >= 1 ? -Math.log1p(ratio) / b : -relativeLog(ratio) / z;
}

/** (ln Γ(a + b) − ln Γ(a)) / b for a > 0 and b ≥ 0, ψ(a) at b = 0: Γ(z + 1) = z Γ(z) moves a up to Stirling's
 *  form, whose remainder's rise over b is `stirlingRiseOverB`. */
export function logGammaRiseOverB(a: number, b: number, stirlingRiseOverB: StirlingRiseOverB): number {
  const { top, rest } = riseBesideLogTop(a, b, stirlingRiseOverB);
  return rest + Math.log(top + b);
}

/** The rise over b split as ln(top + b) and the rest, top being a moved up to Stirling's form. ln(top + b) is kept apart
 *  so a caller can first add it to the ln y it nearly cancels: past the turn a·y is near 1. */
function riseBesideLogTop(a: number, b: number, stirlingRiseOverB: StirlingRiseOverB): { top: number; rest: number } {
  const shift = { a, sum: 0 };
  for (; shift.a < STIRLING_FROM; shift.a += 1) shift.sum += recurrenceStepOverB(shift.a, b);
  const top = shift.a;
  return { top, rest: shift.sum + (1 - HALF / top) * relativeLog(b / top) - 1 + stirlingRiseOverB(top, b) };
}

/** S = Σₙ₌₁ (1 − a)ₙ yⁿ / (n! (n + b)). */
function riseSeries(y: number, a: number, b: number): number {
  const state = { term: 1, sum: 0 };
  for (let n = 1; n <= MAX_ITERATIONS; n += 1) {
    state.term *= ((n - a) * y) / n;
    const part = state.term / (n + b);
    state.sum += part;
    if (Math.abs(part) <= EPSILON * Math.max(1, Math.abs(state.sum))) break;
  }
  return state.sum;
}

/** Whether I_x(a, b) past the turning point is taken here: a small b, a not tiny, and y within the span and below ½. */
export function takesSmallShapePastTurn(y: number, a: number, b: number, belowTurn: boolean): boolean {
  return !belowTurn && b > 0 && b <= SMALL_SHAPE && a >= SMALLEST_FIRST_SHAPE && a * y <= SPAN && y <= HALF;
}

/** The parts summed left to right as a pair, not normalized: the double is the plain sum, and the low part holds each
 *  step's rounding. */
const compensatedSum = (parts: number[], low: number): DoubleDouble =>
  parts.slice(1).reduce<DoubleDouble>(
    (sum, part) => {
      const [hi, error] = twoSum(sum.hi, part);
      return { hi, lo: sum.lo + error };
    },
    { hi: parts[0] ?? 0, lo: low },
  );

/** M = ln I_y(b, a) / b, its parts summed left to right as doubles. */
function upperLogOverB(y: number, logY: number, a: number, b: number, stirlingRiseOverB: StirlingRiseOverB): number {
  // I_y(b, 1) = y^b: the parts cancel exactly, and summed they can land a subnormal answer on a rounding midpoint.
  if (a === 1) return logY;
  const series = riseSeries(y, a, b);
  const { top, rest } = riseBesideLogTop(a, b, stirlingRiseOverB);
  return logY + Math.log(top + b) - logGammaOnePlusOverB(b) + rest + relativeLog(b * series) * series;
}

/** M as a pair whose double is `upperLogOverB`'s sum, and whose low part holds what that sum's roundings and the
 *  caller's ln y (`logYLow`) left out: past the turn ln y runs to hundreds, and so does M. */
function pairedUpperLogOverB(y: number, logY: number, a: number, b: number, stirlingRiseOverB: StirlingRiseOverB, logYLow: number): DoubleDouble {
  // I_y(b, 1) = y^b: the parts cancel exactly, and summed they can land a subnormal answer on a rounding midpoint.
  if (a === 1) return { hi: logY, lo: logYLow };
  const series = riseSeries(y, a, b);
  const { top, rest } = riseBesideLogTop(a, b, stirlingRiseOverB);
  return compensatedSum([logY, Math.log(top + b), -logGammaOnePlusOverB(b), rest, relativeLog(b * series) * series], logYLow);
}

/** M for a = ½ and a y at most FAR_Y as a pair: ln y, the shape terms, which the far-tail series gives as one pair where
 *  separately rounded parts would leave M a few ulps of their own size off, and ln(1 + b S)/b, small enough as a double. */
function farUpperLogOverB(y: number, logY: number, b: number, logYLow: number): DoubleDouble {
  const series = riseSeries(y, HALF, b);
  return ddAdd(ddAdd({ hi: logY, lo: logYLow }, farShapeDifference(b)), ddOf(relativeLog(b * series) * series));
}

const takesFarForm = (y: number, a: number, b: number): boolean => a === HALF && b > 0 && b <= SERIES_REACH && y <= FAR_Y;

/** b·M as a pair, so the product b·M, near the answer's own size, is not rounded before e^(b·M) − 1 is taken. */
function exponentPair(b: number, logUpperOverB: DoubleDouble): DoubleDouble {
  const [product, error] = twoProduct(b, logUpperOverB.hi);
  // Veltkamp's split overflows for an M near the largest double, where the product's own rounding is then kept.
  const [hi, lo] = twoSum(product, (Number.isFinite(error) ? error : 0) + b * logUpperOverB.lo);
  return { hi, lo };
}

/** e^x − 1 for |x| below PAIRED_EXPM1_FROM as a pair: x(1 + x/2(1 + x/3(…))) by Horner's rule. */
const expm1SeriesPair = (x: DoubleDouble): DoubleDouble =>
  ddMultiply(
    x,
    Array.from({ length: EXPM1_SERIES_TERMS }, (_, index) => EXPM1_SERIES_TERMS - index).reduce<DoubleDouble>(
      (sum, n) => ddAdd(ddOf(1), ddMultiply(ddDivideBy(x, n + 1), sum)),
      ddOf(1),
    ),
  );

/** e^(hi + lo) − 1 as a pair: (e^hi − 1) + e^hi·(e^lo − 1), e^lo − 1 being lo to a pair's digits, from e^hi as a pair
 *  within its domain; past it e^x is far below 1 or overflows, and the double formula is kept. */
function expm1Pair(x: DoubleDouble): DoubleDouble {
  const size = Math.abs(x.hi);
  if (size < PAIRED_EXPM1_FROM) return expm1SeriesPair(x);
  if (!(size < PAIRED_EXPM1_BELOW)) return ddOf(Math.expm1(x.hi) + Math.exp(x.hi) * x.lo);
  const power = ddExp(x.hi);
  return ddAdd(ddAdd(power, ddOf(-1)), ddMultiply(power, ddOf(x.lo)));
}

/** I_x(½, b) = −(e^(b·M) − 1) as a pair, for a finite ln y and a y = 1 − x at most FAR_Y and a b within the far series' reach; undefined
 *  elsewhere. A caller deciding a comparison the rounded answer ties reads it. */
export function farHalfShapePair(y: number, logY: number, logYLow: number, b: number): DoubleDouble | undefined {
  if (!takesFarForm(y, HALF, b)) return undefined;
  return ddNegate(expm1Pair(exponentPair(b, farUpperLogOverB(y, logY, b, logYLow))));
}

/** −scale·(e^(b·M) − 1) with M and b·M each rounded to a double. */
function plainAnswer(b: number, logUpperOverB: number, scale: number): number {
  const exponent = b * logUpperOverB;
  // Scaling a subnormal answer would round it twice, so the scale goes into M first.
  if (Math.abs(exponent) < LINEAR_BELOW) return -(b * (scale * logUpperOverB));
  return -scale * Math.expm1(exponent);
}

/** −scale·(e^(b·M) − 1) with M and b·M carried as pairs. */
function pairedAnswer(b: number, logUpperOverB: DoubleDouble, scale: number): number {
  const exponent = exponentPair(b, logUpperOverB);
  if (Math.abs(exponent.hi) < LINEAR_BELOW) return -(b * (scale * ddValue(logUpperOverB)));
  // e^(hi + lo) − 1 = (e^hi − 1) + e^hi·(e^lo − 1), and e^lo − 1 is lo to a double's digits.
  return -scale * (Math.expm1(exponent.hi) + Math.exp(exponent.hi) * exponent.lo);
}

/** The answer's scale, a power of 2, and what the caller's ln y left out, where it keeps that. */
export interface PastTurnOptions {
  scale?: number;
  logYLow?: number;
}

/** scale · I_x(a, b) = scale · (1 − I_y(b, a)) for a small b, from y = 1 − x and ln y. A caller that keeps what its
 *  ln y left out passes it as `logYLow`, with a finite ln y, and gets M and b·M as pairs; for the others M's own parts
 *  are rounded about as much as their sum, and the pairs would only move answers by that rounding. */
export function smallShapePastTurn(
  y: number,
  logY: number,
  a: number,
  b: number,
  stirlingRiseOverB: StirlingRiseOverB,
  { scale = 1, logYLow }: PastTurnOptions = {},
): number {
  if (logYLow === undefined) return plainAnswer(b, upperLogOverB(y, logY, a, b, stirlingRiseOverB), scale);
  return pairedAnswer(b, pairedUpperLogOverB(y, logY, a, b, stirlingRiseOverB, logYLow), scale);
}
