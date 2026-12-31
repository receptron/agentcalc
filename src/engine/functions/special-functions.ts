/**
 * The special functions the t and normal distributions are built from: log gamma,
 * log beta, and the regularized incomplete beta and gamma functions. Pure numerics,
 * no spreadsheet types; accurate to a relative error near 1e-15 in the ranges the
 * distribution functions use, which tests/engine/test_distributions.ts checks
 * against values computed at 50 digits.
 */

import { SMALLEST_NORMAL } from "../decimalText";
import { coefficientsFor } from "./beta-fraction-coefficients-math";
import { betaFractionHugeFirstShape } from "./beta-fraction-huge-shape-math";
import { betaFractionNearOne, takesFractionFromComplement } from "./beta-fraction-near-one-math";
import { ROUND_UP_ROOM, lowerAnswerLift, lowerScaleLift, lowerTailFromFront } from "./beta-lower-front-math";
import { takesPowerSeries } from "./beta-series-route-math";
import { inversePowerRiseOverB, smallShapePastTurn, takesSmallShapePastTurn } from "./small-shape-past-turn-math";
import { type BetaFront, stirlingLogFront, takesStirlingFront } from "./beta-front-math";
import { exactLambda } from "./exactLambda";
import { log1pmx } from "./log1pmx";
import { betaNearMean, isNearBetaMean } from "./largeShapeBeta";
import { isNearMean, poissonAsymptotic } from "./largeShapeGamma";
import { tinyShapeTail } from "./tinyShapeBeta";
import { scaledExp } from "./subnormal-target-math";

const LN_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);
const EPSILON = 1e-16;
const TINY = 1e-300;
const MAX_ITERATIONS = 2000;

/** Lentz's guard: a denominator that reaches 0 is moved off it. */
const clamp = (value: number): number => (Math.abs(value) < TINY ? TINY : value);
export const STIRLING_FROM = 10;
// Below this, ln Γ(x + 1) − ln x is the more accurate; from it up the Lanczos sum alone is.
const HALF = 0.5;

// Lanczos approximation, g = 7, n = 9.
const LANCZOS_G = 7;
const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012,
  9.9843695780195716e-6, 1.5056327351493116e-7,
];

// Stirling series B(2k) / (2k (2k - 1)), the terms of ln Γ(x) - Stirling's formula.
const STIRLING_TERMS = [1 / 12, -1 / 360, 1 / 1260, -1 / 1680, 1 / 1188, -691 / 360360, 1 / 156, -3617 / 122400];

/** ln Γ(x) minus Stirling's formula, for x >= 10. */
export function stirlingCorrection(x: number): number {
  const inverseSquare = 1 / (x * x);
  return STIRLING_TERMS.reduceRight((sum, term) => sum * inverseSquare + term, 0) / x;
}

/** (stirlingCorrection(x + b) − stirlingCorrection(x)) / b for x ≥ 10 and b ≥ 0, each power's change taken over b, so a small b keeps its digits. */
export function stirlingCorrectionRiseOverB(x: number, b: number): number {
  return STIRLING_TERMS.reduce((sum, term, k) => sum + term * inversePowerRiseOverB(2 * k + 1, x, b), 0);
}

function lanczosLogGamma(x: number): number {
  const shifted = x - 1;
  const series = LANCZOS.slice(1).reduce((sum, coefficient, index) => sum + coefficient / (shifted + index + 1), LANCZOS[0] ?? 1);
  const t = shifted + LANCZOS_G + 0.5;
  return LN_SQRT_2PI + (shifted + 0.5) * Math.log(t) - t + Math.log(series);
}

/** ln Γ(x) for x > 0. Below ½ it is ln Γ(x + 1) − ln x: Γ(x) grows like 1/x there, and the Lanczos
 *  sum, dominated by its 1/x term, loses digits as x nears 0 and overflows below about 1e-17. */
export function logGamma(x: number): number {
  if (x >= STIRLING_FROM) return LN_SQRT_2PI + (x - 0.5) * Math.log(x) - x + stirlingCorrection(x);
  if (x < HALF) return lanczosLogGamma(x + 1) - Math.log(x);
  return lanczosLogGamma(x);
}

/** ln Γ(x) minus Stirling's formula for x > 0: below STIRLING_FROM, where the truncated series loses digits, from ln Γ itself. */
export const stirlingRemainder = (x: number): number =>
  x >= STIRLING_FROM ? stirlingCorrection(x) : logGamma(x) - (LN_SQRT_2PI + (x - HALF) * Math.log(x) - x);

/** ln B(a, b) for a, b > 0. With the smaller shape below 10 and the larger from it (the t distribution's df / 2 beside ½)
 *  ln Γ(q) − ln Γ(p + q) is split by Stirling's series (as SLATEC's DLBETA does): the two cancel once both are large and alike. */
export function logBeta(a: number, b: number): number {
  const p = Math.min(a, b);
  const q = Math.max(a, b);
  if (p >= STIRLING_FROM) return logBetaOfLargeShapes(p, q);
  if (q >= STIRLING_FROM) {
    const correction = stirlingCorrection(q) - stirlingCorrection(p + q);
    return logGamma(p) + correction + p - p * Math.log(p + q) + (q - 0.5) * Math.log1p(-p / (p + q));
  }
  return logGamma(p) + logGamma(q) - logGamma(p + q);
}

/** ln B(p, q) for 10 ≤ p ≤ q by Stirling's form for all three gammas, each logarithm of a ratio taken through log1p:
 *  ln √2π + δ(p) + δ(q) − δ(p+q) − ½ ln p − p·ln(1 + q/p) − (q − ½)·ln(1 + p/q). Its large terms share one sign, so it
 *  keeps a few ulps of ln B, where ln Γ(p) − p·ln(p + q) keeps only a few of ln Γ(p); p + q is formed only inside δ,
 *  which is 0 where it overflows. */
function logBetaOfLargeShapes(p: number, q: number): number {
  const remainders = stirlingCorrection(p) + stirlingCorrection(q) - stirlingCorrection(p + q);
  return LN_SQRT_2PI + remainders - HALF * Math.log(p) - p * Math.log1p(q / p) - (q - HALF) * Math.log1p(p / q);
}

// ln of the smallest positive double: a front below e to this is 0.
const LOG_SMALLEST = Math.log(Number.MIN_VALUE);
// The rounding of a sum of three terms, each to half an ulp, with room for ln B's own error.
const LOG_FRONT_ROUNDING = 8 * Number.EPSILON;

/** (a + 1) / (a + b + 2), where the fraction switches sides; for shapes whose sum is past the largest
 *  number, as 1 / (1 + (b + 1)/(a + 1)), which does not overflow. */
function turningPoint(a: number, b: number): number {
  const total = a + b + 2;
  return Number.isFinite(total) ? (a + 1) / total : 1 / (1 + (b + 1) / (a + 1));
}

// Past this, 1 − turn keeps fewer than half its digits in turn, and 1 − x fewer in x.
const REFLECTED_TURN_LIMIT = Math.sqrt(Number.EPSILON);

/** Whether x is below the turning point. Where the turn lies within REFLECTED_TURN_LIMIT of 1 the side is read from
 *  1 − x against 1 − turn, which keep the digits x and turn lose there, unless 1 − x is NaN; a NaN x is never below. */
function isBelowTurn(x: number, complement: number, a: number, b: number): boolean {
  if (Number.isNaN(x)) return false;
  const reflectedTurn = turningPoint(b, a);
  if (reflectedTurn >= REFLECTED_TURN_LIMIT || Number.isNaN(complement)) return x < turningPoint(a, b);
  return complement > reflectedTurn;
}

/** Whether the continued fraction's front x^a (1−x)^b / B(a, b), times e^lift, is below the smallest double even
 *  allowing for the rounding of the terms it was summed from. Far from the mean with shapes near the largest
 *  number it is, and the fraction's own terms overflow to NaN, so the answer is the limit. Where the terms
 *  cancel, their rounding can be larger than the front, and this is not trusted. */
function frontVanishes({ log, parts }: BetaFront, lift = 0): boolean {
  const logFront = log + lift;
  // A term past the largest number in magnitude (a·ln x for a near it) leaves the front past the smallest.
  if (!Number.isFinite(logFront)) return logFront === Number.NEGATIVE_INFINITY;
  // Each term is scaled before the sum, which itself could pass the largest number for shapes near it.
  const rounding = parts.reduce((sum, term) => sum + LOG_FRONT_ROUNDING * Math.abs(term), 0);
  return logFront + rounding < LOG_SMALLEST;
}

/** Whether the front vanishes by Stirling's form, ½·ln(ab / 2π(a+b)) − f − δ, when the direct one is
 *  NaN: for both shapes near the largest number ln B is itself below −the largest number (−Infinity),
 *  and a·ln x + b·ln(1−x) − ln B is then −Infinity + Infinity. f, the distance from the mean through λ
 *  and log1pmx, has no such cancellation; this is only reached away from the mean, where it is vast. */
function stirlingFrontVanishes(logFront: number, x: number, complement: number, a: number, b: number): boolean {
  if (!Number.isNaN(logFront)) return false;
  const lambda = exactLambda(a, b, x, complement);
  const f = -a * log1pmx(-lambda / a) - b * log1pmx(lambda / b);
  const logRoot = HALF * Math.log(b / (1 + b / a) / (2 * Math.PI));
  const remainders = stirlingCorrection(a) + stirlingCorrection(b) - stirlingCorrection(a + b);
  return logRoot - f - remainders + LOG_FRONT_ROUNDING * Math.abs(f) < LOG_SMALLEST;
}

// Past the square root of the largest double (whose own square is still finite) the shape's products overflow and,
// with x above ½, the even coefficients, of order 1 / a², fall below the smallest double yet still count; up to it
// main's fraction is kept bit for bit.
const HUGE_FIRST_SHAPE = Math.sqrt(Number.MAX_VALUE);

/** Lentz's evaluation of the incomplete beta continued fraction. */
function betaContinuedFraction(x: number, complement: number, a: number, b: number): number {
  if (a > HUGE_FIRST_SHAPE && x > HALF) return betaFractionHugeFirstShape(x, complement, a, b);
  if (takesFractionFromComplement(x, complement, a, b)) return betaFractionNearOne(x, complement, a, b);
  const coefficients = coefficientsFor(x > turningPoint(a, b));
  const state = { c: 1, d: 1 / clamp(1 - ((a + b) * x) / (a + 1)), result: 0 };
  state.result = state.d;
  for (let m = 1; m <= MAX_ITERATIONS; m += 1) {
    const even = coefficients.even(m, x, a, b);
    state.d = 1 / clamp(1 + even * state.d);
    state.c = clamp(1 + even / state.c);
    state.result *= state.d * state.c;
    const odd = coefficients.odd(m, x, a, b);
    state.d = 1 / clamp(1 + odd * state.d);
    state.c = clamp(1 + odd / state.c);
    const step = state.d * state.c;
    state.result *= step;
    if (Math.abs(step - 1) < EPSILON) return state.result;
  }
  return state.result;
}

/** I_y(p, q) by the series y^p (1 − y)^q / (p B(p, q)) · Σ (p + q)_n / (p + 1)_n · yⁿ, given ln of that front. Every
 *  term is positive, so nothing cancels; it converges once n passes (p + q) y. */
function betaPowerSeries(y: number, logFront: number, p: number, q: number): number {
  const state = { term: 1, sum: 1 };
  for (let n = 0; n < MAX_ITERATIONS && state.term > state.sum * EPSILON; n += 1) {
    state.term *= ((p + q + n) / (p + 1 + n)) * y;
    state.sum += state.term;
  }
  return (Math.exp(logFront) / p) * state.sum;
}

/** ln(x^a (1 − x)^b / B(a, b)), the same for I_x(a, b) and I_(1−x)(b, a). */
export function betaFront(logX: number, logComplement: number, x: number, complement: number, a: number, b: number): BetaFront {
  if (takesStirlingFront(a, b)) {
    return stirlingLogFront({ logX, logComplement, a, b, lambda: exactLambda(a, b, x, complement), remainders: stirlingDifference(a, b) });
  }
  const parts = [a * logX, b * logComplement, -logBeta(a, b)];
  return { log: parts.reduce((sum, part) => sum + part, 0), parts };
}

/** scale · I_x(a, b) from ln x and ln(1 − x). Taking logs lets a caller pass an x, or a 1 − x, too small
 *  for a double (t above 1e154 in the t distribution) without the front factor collapsing to 0. The scale is a power
 *  of 2, so it is exact: ½ or 1 for a t tail, or a subnormal target's scale above 1. Every route whose answer can be
 *  subnormal applies it before that answer is rounded, so a caller's ½ does not round it twice and a target's scale
 *  keeps the digits below the subnormal grid; the routes whose answer is near 1 multiply their rounded answer. The
 *  lower side's vanishing test is lifted by a scale above 1, so a doubled tail of about a unit is not sent to 0.
 *  `logComplementLow`, what ln(1 − x) left out where the caller keeps it, is read only by the small-shape route. */
export function regularizedBetaFromLogs(logX: number, logComplement: number, a: number, b: number, scale = 1, logComplementLow?: number): number {
  if (logX === -Infinity) return 0;
  if (logComplement === -Infinity) return scale;
  const x = Math.exp(logX);
  const complement = Math.exp(logComplement);
  const belowTurn = isBelowTurn(x, complement, a, b);
  const bySeries = takesPowerSeries(complement, a, b, belowTurn);
  // Asked as "not past", so a NaN ln x keeps out of a route that never reads x.
  if (takesSmallShapePastTurn(complement, a, b, Number.isNaN(x) || belowTurn))
    return smallShapePastTurn(complement, logComplement, a, b, stirlingCorrectionRiseOverB, { scale, logYLow: logComplementLow });
  const tail = tinyShapeTail(complement, logComplement, a, b, !belowTurn, scale);
  if (tail !== null) return tail;
  // A tiny a by symmetry, I_x(a, b) = 1 − I_(1−x)(b, a): the fraction below loses about −ln a ulps in its front.
  // The narrow reach: at the wide one, the expansion's own truncation shows in answers the fraction rounds correctly.
  const head = belowTurn ? tinyShapeTail(x, logX, b, a, false) : null;
  if (head !== null) return scale * (1 - head);
  const nearMean = betaNearItsMean(x, complement, a, b, scale);
  if (nearMean !== null) return nearMean;
  const front = betaFront(logX, logComplement, x, complement, a, b);
  if (bySeries) return scale * (1 - betaPowerSeries(complement, front.log, b, a));
  const lift = belowTurn ? lowerAnswerLift(logComplement, a, b) + ROUND_UP_ROOM + lowerScaleLift(scale) : 0;
  if (frontVanishes(front, lift) || stirlingFrontVanishes(front.log, x, complement, a, b)) return belowTurn ? 0 : scale;
  if (belowTurn) {
    const lower = lowerTailFromFront(front.log, betaContinuedFraction(x, complement, a, b), a, scale);
    // The fraction's bound can be vast for shapes near the largest number, whose fraction then overflows; a front
    // that vanished by the test without the lift then keeps that answer.
    return Number.isNaN(lower) && frontVanishes(front) ? 0 : lower;
  }
  return scale * (1 - (Math.exp(front.log) * betaContinuedFraction(complement, x, b, a)) / b);
}

const stirlingDifference = (p: number, q: number): number => stirlingCorrection(p) + stirlingCorrection(q) - stirlingCorrection(p + q);

/** scale · I_x(a, b) by Temme's expansion when both shapes are large and x near the mean, or null. Past the
 *  mean (λ < 0) the expansion is taken for I_y(b, a) instead. */
function betaNearItsMean(x: number, complement: number, a: number, b: number, scale: number): number | null {
  const lambda = exactLambda(a, b, x, complement);
  if (!isNearBetaMean(a, b, lambda)) return null;
  if (lambda >= 0) return betaNearMean(a, b, lambda, stirlingDifference(a, b), scaledErfc, scale);
  return scale * (1 - betaNearMean(b, a, -lambda, stirlingDifference(a, b), scaledErfc));
}

/** scale · P(a, x) by its power series, accurate for x < a + 1. */
function lowerGammaSeries(a: number, x: number, scale = 1): number {
  const state = { term: 1 / a, sum: 1 / a };
  for (let n = 1; n <= MAX_ITERATIONS && Math.abs(state.term) >= Math.abs(state.sum) * EPSILON; n += 1) {
    state.term *= x / (a + n);
    state.sum += state.term;
  }
  return timesExp(state.sum, -x + a * Math.log(x) - logGamma(a), scale);
}

// ln 2 split as fdlibm splits it: the high part has its low bits clear, so a multiple of it adds to an exponent exactly.
const LN2_HIGH = 6.9314718036912381649e-1;
const LN2_LOW = 1.90821492927058770002e-10;
// A shift by 2^this lifts every subnormal front, and a product far below them, into the normal range.
const SUBNORMAL_SHIFT_BITS = 128;
// The lifted product's own rounding error, in units in the last place of the product: the exponential, the
// two multiplications and the low part of ln 2.
const LIFT_ERROR_ULPS = 2;

/** factor · e^logFront, rounded into the subnormals once where that is estimated to be the more accurate way.
 *  The plain product rounds twice where e^logFront is itself subnormal (half a unit, times the factor, and then
 *  half a unit again): a tail of half a unit could round up to the smallest subnormal. The product formed
 *  2^SUBNORMAL_SHIFT_BITS higher, in the normal range, and scaled down rounds once into the subnormals but
 *  carries a few ulps of its own, which near the normal boundary are more than the plain product's error.
 *  So the lift is taken only where the product is below the smallest normal (rounded zero included) and the
 *  lift's estimated error is the smaller (an estimate: near a halfway point either way can be a unit off); a factor of 1
 *  leaves one rounding already. A scale above 1 (a subnormal target's) is taken into the exponential instead. */
function timesExp(factor: number, logFront: number, scale = 1): number {
  if (scale > 1) return factor * scaledExp(logFront, scale);
  const front = Math.exp(logFront);
  const product = factor * front;
  if (Math.abs(product) >= SMALLEST_NORMAL || front >= SMALLEST_NORMAL || factor === 1 || !liftIsCloser(factor, product)) return product;
  const lifted = factor * Math.exp(logFront + SUBNORMAL_SHIFT_BITS * LN2_HIGH) * Math.exp(SUBNORMAL_SHIFT_BITS * LN2_LOW);
  return lifted * 2 ** -SUBNORMAL_SHIFT_BITS;
}

/** Whether the lift's estimated rounding error is below the plain product's first rounding (half a unit times the factor),
 *  both in units of the smallest subnormal; the lift's side is taken in units so that it does not underflow. */
function liftIsCloser(factor: number, product: number): boolean {
  return LIFT_ERROR_ULPS * (Math.abs(product) / Number.MIN_VALUE) * Number.EPSILON < HALF * Math.abs(factor);
}

/** scale · Q(a, x) by Lentz's continued fraction, accurate for x >= a + 1. */
function upperGammaFraction(a: number, x: number, scale = 1): number {
  return timesExp(upperGammaFractionSum(a, x), -x + a * Math.log(x) - logGamma(a), scale);
}

/** Q(a, x) · eˣ / (xᵃ / Γ(a)): the continued fraction alone, which does not underflow for a large x. */
function upperGammaFractionSum(a: number, x: number): number {
  const state = { b: x + 1 - a, c: 1 / TINY, d: 0, result: 0 };
  state.d = 1 / clamp(state.b);
  state.result = state.d;
  for (let n = 1; n <= MAX_ITERATIONS; n += 1) {
    const an = -n * (n - a);
    state.b += 2;
    state.d = 1 / clamp(an * state.d + state.b);
    state.c = clamp(state.b + an / state.c);
    const step = state.d * state.c;
    state.result *= step;
    if (Math.abs(step - 1) < EPSILON) break;
  }
  return state.result;
}

const ERFC_SHAPE = 0.5;
// Below this z² the scaled erfc is e^(z²)·Q(½, z²) as it stands; from it up, the fraction alone.
const SCALED_ERFC_FROM = 1.5;

/** e^(z²)·erfc(z) for z ≥ 0, without erfc's underflow for a large z (erfc(z) = Q(½, z²)). */
function scaledErfc(z: number): number {
  const square = z * z;
  if (square < SCALED_ERFC_FROM) return Math.exp(square) * regularizedGammaUpper(ERFC_SHAPE, square);
  return Math.exp(ERFC_SHAPE * Math.log(square) - logGamma(ERFC_SHAPE)) * upperGammaFractionSum(ERFC_SHAPE, square);
}

/** scale · P(Z > z), the standard normal's upper tail erfc(z / √2) / 2. */
function normalUpper(z: number, scale = 1): number {
  const half = HALF * regularizedGammaUpper(ERFC_SHAPE, HALF * z * z, scale);
  return z >= 0 ? half : scale - half;
}

/** scale · Q(a, x), Q = Γ(a, x) / Γ(a) the regularized upper incomplete gamma function. The scale is a power of 2,
 *  applied before a subnormal answer is rounded. */
export function regularizedGammaUpper(a: number, x: number, scale = 1): number {
  if (x <= 0) return scale;
  // Past the largest number (a normal tail's z² for z near it) nothing is left above x.
  if (x === Number.POSITIVE_INFINITY) return 0;
  if (isNearMean(a, x)) return poissonAsymptotic(a - 1, x, false, normalUpper, scale);
  return x < a + 1 ? scale * (1 - lowerGammaSeries(a, x)) : upperGammaFraction(a, x, scale);
}

/** scale · P(a, x), P = γ(a, x) / Γ(a) the regularized lower incomplete gamma function: each side from the
 *  expansion that is accurate there, so a small P is not 1 − Q's cancellation. The scale is as the upper one's. */
export function regularizedGammaLower(a: number, x: number, scale = 1): number {
  if (x <= 0) return 0;
  if (x === Number.POSITIVE_INFINITY) return scale;
  if (isNearMean(a, x)) return poissonAsymptotic(a - 1, x, true, normalUpper, scale);
  return x < a + 1 ? lowerGammaSeries(a, x, scale) : scale * (1 - upperGammaFraction(a, x));
}
