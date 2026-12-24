/**
 * Student's t CDF P(T ≤ t) for t > 0 at an ordinary ν, carried in double-double pairs and rounded once. 1 − P(T > t)
 * keeps the incomplete beta's own error, its ln B and its continued fraction near the turn, which reaches many
 * units of the answer. Here the upper tail ½·I_y(ν/2, ½), or the mass ½·I_x(½, ν/2) between 0 and t, is a series of
 * positive terms, x^p (1 − x)^q / (p B(p, q)) · Σ (p + q)ₙ / (p + 1)ₙ xⁿ, whose front and terms are pairs; the one
 * in the smaller variable is summed. x = t² / (ν + t²) = r / (1 + r) and y = 1 − x, both read from ln r. Pure.
 */

import { ddAdd, ddDivide, ddMultiply, ddNegate, ddOf, ddValue, twoSum, type DoubleDouble } from "./double-double-math";
import { ddExp, ddLog, LN2_PAIR } from "./double-double-log-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";
import { preciseLogSquareRatio } from "./square-ratio-log-math";

const HALF = 0.5;
// ½ ln π as a pair.
const HALF_LOG_PI: DoubleDouble = { hi: 0.5723649429247001, lo: 5.132975581353913e-18 };
// From here up the first term the series below leaves out is far under a pair's last digit; from a lower z it is not.
const ASYMPTOTIC_FROM = 40;
// (2^(1−2k) − 2) B₂ₖ / (2k(2k − 1)) for k = 2, 3, …, the coefficients of z^−(2k−1) in ln Γ(z + ½) − ln Γ(z) − ½ ln z.
// Each a numerator and denominator, both exact doubles, so the coefficient is formed as a pair.
const HALF_RISE_TERMS: readonly (readonly [number, number])[] = [
  [1, 192],
  [-1, 640],
  [17, 14336],
  [-31, 18432],
  [691, 180224],
  [-5461, 425984],
  [929569, 15728640],
  [-3202291, 8912896],
  [221930581, 79691776],
];
// The k = 1 coefficient, −1/8, whose term is taken as a pair.
const FIRST_HALF_RISE_TERM = -0.125;
// A term below this share of the sum is past a pair's last digit.
const PAIR_EPSILON = 2 ** -110;
// ln of PAIR_EPSILON's inverse: a series whose ratio tends to ρ needs about this over −ln ρ terms past its peak.
const PAIR_DIGITS_LOG = 110 * Math.LN2;
// A bound on the terms either series is summed to; the one chosen below stays far under it.
const MAX_SERIES_TERMS = 2000;
// Below this, e^front is far past the answer's last digit: the tail leaves 1, the mass leaves ½.
const NEGLIGIBLE_LOG = -80;
// e^this times a series sum stays below 2^996, past which the double-double splitter itself overflows.
const RATIO_LOG_LIMIT = 680;

/** a + shift as a pair, exact: a and shift are doubles. */
const exactSum = (a: number, shift: number): DoubleDouble => {
  const [hi, lo] = twoSum(a, shift);
  return { hi, lo };
};

/** ln Π_{k<count} (a + k + ½) / (a + k), the steps Γ(z + 1) = z Γ(z) take ln Γ(a + ½) − ln Γ(a) up by; each product
 *  stays far inside a pair's range, since a factor is below ASYMPTOTIC_FROM + 1 and the smallest a this sees is not tiny. */
function shiftLog(a: number, count: number): DoubleDouble {
  const steps = Array.from({ length: count }, (_, k) => k);
  const product = (shift: number): DoubleDouble => steps.reduce<DoubleDouble>((sum, k) => ddMultiply(sum, exactSum(a, k + shift)), ddOf(1));
  return ddLog(ddDivide(product(HALF), product(0)));
}

/** The k ≥ 2 terms of the series as a pair: at a tiny ν the mass is a cancelled 1 − I, which keeps their rounding whole. */
function halfRiseRest(z: DoubleDouble): DoubleDouble {
  const inverse = ddDivide(ddOf(1), z);
  const inverseSquare = ddMultiply(inverse, inverse);
  const coefficient = ([numerator, denominator]: readonly [number, number]): DoubleDouble => ddDivide(ddOf(numerator), ddOf(denominator));
  const sum = HALF_RISE_TERMS.reduceRight<DoubleDouble>((partial, term) => ddAdd(ddMultiply(partial, inverseSquare), coefficient(term)), ddOf(0));
  return ddMultiply(sum, ddMultiply(inverseSquare, inverse));
}

/** ln Γ(z + ½) − ln Γ(z) for z ≥ ASYMPTOTIC_FROM, from its asymptotic series. */
function asymptoticHalfRise(z: DoubleDouble): DoubleDouble {
  const rest = halfRiseRest(z);
  const first = ddDivide(ddOf(FIRST_HALF_RISE_TERM), z);
  const halfLog = ddLog(z);
  return ddAdd(ddAdd({ hi: HALF * halfLog.hi, lo: HALF * halfLog.lo }, first), rest);
}

/** ln Γ(a + ½) − ln Γ(a) as a pair, for a > 0: a moved up to the asymptotic series. */
export function halfRiseLogGamma(a: number): DoubleDouble {
  const count = Math.max(0, Math.ceil(ASYMPTOTIC_FROM - a));
  return ddAdd(asymptoticHalfRise(exactSum(a, count)), ddNegate(shiftLog(a, count)));
}

/** ln B(a, ½) = ½ ln π − (ln Γ(a + ½) − ln Γ(a)). */
const logBetaHalf = (a: number): DoubleDouble => ddAdd(HALF_LOG_PI, ddNegate(halfRiseLogGamma(a)));

/** e^x for a pair x, within ddExp's domain. */
function expPair(x: DoubleDouble): DoubleDouble {
  const power = ddExp(x.hi);
  return ddAdd(power, ddOf(power.hi * x.lo));
}

/** x as a pair from ln x; below ddExp's domain x is so small that its own rounding is far under the sum's last digit. */
const seriesVariable = (logX: DoubleDouble): DoubleDouble => (logX.hi < NEGLIGIBLE_LOG ? ddOf(Math.exp(logX.hi)) : expPair(logX));

/** ln(1 + r) as a pair from ln r: past the pair's reach r is so large, or so small, that one term of log1p does. */
function logOnePlusRatio(logRatio: DoubleDouble): DoubleDouble {
  if (logRatio.hi > PAIR_DIGITS_LOG) return ddAdd(logRatio, ddOf(Math.exp(-logRatio.hi)));
  if (logRatio.hi < -PAIR_DIGITS_LOG) return ddOf(Math.exp(logRatio.hi));
  return ddLog(ddAdd(ddOf(1), expPair(logRatio)));
}

/** The shapes and ln x, ln(1 − x) of one of the two series; one shape is ½. */
interface SeriesSide {
  p: number;
  q: number;
  logX: DoubleDouble;
  logComplement: DoubleDouble;
}

/** The shape that is not ½ (ν/2), so that a sum with ½ + n is formed exactly. */
const otherShape = (p: number, q: number): number => (p === HALF ? q : p);

/** Σₙ (p + q)ₙ / (p + 1)ₙ xⁿ as a pair, its terms each a pair; x is e^(ln x). */
function hypergeometricSum({ p, q, logX }: SeriesSide): DoubleDouble {
  const x = seriesVariable(logX);
  const state = { term: ddOf(1), sum: ddOf(1) };
  for (let n = 0; n < MAX_SERIES_TERMS && state.term.hi > PAIR_EPSILON * state.sum.hi; n += 1) {
    state.term = ddMultiply(state.term, ddMultiply(x, ddDivide(exactSum(otherShape(p, q), HALF + n), exactSum(p, 1 + n))));
    state.sum = ddAdd(state.sum, state.term);
  }
  return state.sum;
}

/** ln(x^p (1 − x)^q / (p B(p, q))) for the two series, where one shape is ½. */
function logFront({ p, q, logX, logComplement }: SeriesSide): DoubleDouble {
  const logBeta = logBetaHalf(otherShape(p, q));
  const powers = ddAdd(ddMultiply(ddOf(p), logX), ddMultiply(ddOf(q), logComplement));
  return ddAdd(powers, ddNegate(ddAdd(ddLog(ddOf(p)), logBeta)));
}

/** I_x(p, q) as a pair by the series, or null where its front is negligible. */
function seriesBeta(side: SeriesSide): DoubleDouble | null {
  const front = logFront(side);
  if (front.hi < NEGLIGIBLE_LOG) return null;
  return ddMultiply(expPair(front), hypergeometricSum(side));
}

/** P(T ≤ t) for finite t > 0 and an ordinary ν, rounded once. */
export const studentCdfAboveMedian = (t: number, df: number): number => ddValue(studentCdfAboveMedianPair(t, df));

/** The two series at t, and whether the tail's is the one to sum. */
function seriesSides(t: number, df: number): { tail: SeriesSide; mass: SeriesSide; tailSummed: boolean } {
  const logRatio = preciseLogSquareRatio(t, df);
  const logOnePlus = logOnePlusRatio(logRatio);
  const logX = ddAdd(logRatio, ddNegate(logOnePlus));
  const logY = ddNegate(logOnePlus);
  const tail: SeriesSide = { p: df / 2, q: HALF, logX: logY, logComplement: logX };
  const mass: SeriesSide = { p: HALF, q: df / 2, logX, logComplement: logY };
  // Both series share p + q, so the smaller variable keeps the terms' limiting ratio at most ½; an x that rounds to 1 never converges.
  return { tail, mass, tailSummed: logY.hi <= logX.hi };
}

/** P(T ≤ t) for finite t > 0 and an ordinary ν as a pair; 1 where the tail is past the last digit of 1. */
export function studentCdfAboveMedianPair(t: number, df: number): DoubleDouble {
  const { tail, mass, tailSummed } = seriesSides(t, df);
  // The tail's front holds y^(ν/2) = (1 + r)^(−ν/2): below e^NEGLIGIBLE_LOG the tail is far under the last digit of 1.
  if ((df / 2) * -tail.logX.hi > -NEGLIGIBLE_LOG) return ddOf(1);
  return tailSummed ? complementOfHalf(seriesBeta(tail), 1) : complementOfHalf(seriesBeta(mass), -1);
}

/** ln x as a pair for a positive double x, taken from its binade: ddLog itself overflows below about 1e-300. */
function binadeLogOf(x: number): DoubleDouble {
  const exponent = scaleExponent([x]);
  return ddAdd(ddMultiply(ddOf(exponent), LN2_PAIR), ddLog(ddOf(timesPowerOfTwo(x, -exponent))));
}

/** measure/target − 1 from the measure's own series, through its log front, the target `scaled` / `scale`; past
 *  e^±RATIO_LOG_LIMIT its sign alone. */
function ownSeriesExcess(own: SeriesSide, scaled: number, scale: number): number {
  const logRatio = ddAdd(ddAdd(logFront(own), binadeLogOf(scale)), ddNegate(binadeLogOf(2 * scaled)));
  if (logRatio.hi > RATIO_LOG_LIMIT) return Number.POSITIVE_INFINITY;
  if (logRatio.hi < -RATIO_LOG_LIMIT) return -1;
  return ddValue(ddAdd(ddMultiply(expPair(logRatio), hypergeometricSum(own)), ddOf(-1)));
}

/** measure/target − 1, and the scale of its error near 0: the summed series' own relative error times errorScale
 *  bounds it there; a large excess also carries its own rounding, relative to itself, which no sign test needs. */
export interface MeasureExcess {
  excess: number;
  errorScale: number;
}

/** measure/target − 1 for the tail P(T > t) (falling) or the mass P(0 < T < t) at finite t > 0, the target > 0 given
 *  as `scaled` / `scale` for a power-of-two scale, so a subnormal one keeps its digits. Where the measure's own series
 *  is the one summed, the ratio is formed through its log front, so neither side underflows and its error is relative
 *  to the measure (errorScale 1); else the measure is ½ less the other series, whose error is relative to that series,
 *  at most ½, so over the target it scales by ½/target. */
export function measureRatioExcess(t: number, df: number, scaled: number, falling: boolean, scale = 1): MeasureExcess {
  const { tail, mass, tailSummed } = seriesSides(t, df);
  const own = falling ? tail : mass;
  if (tailSummed !== falling) {
    const other = ddAdd(complementOfHalf(seriesBeta(falling ? mass : tail), 1), ddOf(-HALF));
    const scaledOther = { hi: other.hi * scale, lo: other.lo * scale };
    return { excess: ddValue(ddAdd(scaledOther, ddOf(-scaled))) / scaled, errorScale: (HALF * scale) / scaled };
  }
  return { excess: ownSeriesExcess(own, scaled, scale), errorScale: 1 };
}

/** 1 − ½·I for the tail (sign 1), ½ + ½·I for the mass (sign −1), as a pair; a negligible I leaves 1 or ½. */
function complementOfHalf(beta: DoubleDouble | null, sign: number): DoubleDouble {
  const base = sign > 0 ? 1 : HALF;
  if (beta === null) return ddOf(base);
  return ddAdd(ddOf(base), { hi: -sign * HALF * beta.hi, lo: -sign * HALF * beta.lo });
}
