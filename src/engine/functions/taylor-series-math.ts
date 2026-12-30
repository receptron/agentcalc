/**
 * Arithmetic on truncated Taylor series: coefficient k of a series is f⁽ᵏ⁾(x0)/k!, all series of one length.
 * The recurrences are the standard ones of Taylor-mode automatic differentiation (Griewank & Walther,
 * "Evaluating Derivatives", ch. 13), each carrying the rounding of its inputs and of the terms it sums, so in the plain
 * recurrence a coefficient whose terms nearly cancel keeps only their absolute accuracy. null marks a point where the
 * function is not analytic or not defined (a division by a series starting at 0, LN of a non-positive start, a
 * fractional power of 0), or where a power's start overflows, which the caller answers as #NUM!. Pure.
 */

import { twoProduct, twoSum } from "./double-double-math";
import { exactPowerSeries, startPowerIsExact } from "./exact-power-series-math";
import { productPieces, scaledOf, scaledSum } from "./exact-residual-math";
import { isWithinRelativeLimit, scaledExpOfNegative, timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";
import {
  boundedRecurrence,
  exact,
  lossKeptRecurrence,
  rangeKeptParts,
  rangeKeptRecurrence,
  rounded,
  scaledRecurrence,
  type Bounded,
  type ScaledTerms,
} from "./rangeKeptRecurrence";
import { fromSignedLog, signedLogSum, signedLogTimes, toSignedLog, ZERO_LOG, type SignedLog } from "./signed-log-math";

export type Series = readonly number[];

const indices = (length: number): number[] => Array.from({ length }, (_, k) => k);

export const constantSeries = (value: number, length: number): Series => indices(length).map((k) => (k === 0 ? value : 0));

export const variableSeries = (x0: number, length: number): Series => indices(length).map((k) => (k === 0 ? x0 : k === 1 ? 1 : 0));

export const isConstantSeries = (series: Series): boolean => series.every((coefficient, k) => k === 0 || coefficient === 0);

const at = (series: Series, k: number): number => series[k] ?? 0;

export const addSeries = (a: Series, b: Series): Series => a.map((value, k) => value + at(b, k));
export const subtractSeries = (a: Series, b: Series): Series => a.map((value, k) => value - at(b, k));
export const negateSeries = (a: Series): Series => a.map((value) => -value);
export const scaleSeries = (a: Series, factor: number): Series => a.map((value) => value * factor);

/** Σ_{j=from}^{to} term(j). */
const sum = (from: number, to: number, term: (j: number) => number): number =>
  indices(Math.max(0, to - from + 1)).reduce((total, i) => total + term(from + i), 0);

/** Coefficients built one by one, each from the ones before it. */
function recurrence(length: number, next: (built: number[], k: number) => number): Series {
  return indices(length).reduce<number[]>((built, k) => {
    built.push(next(built, k));
    return built;
  }, []);
}

const exactAt = (series: Series, k: number): Bounded => exact(at(series, k));

/** An argument's coefficient a_k as a recurrence's factor reads it. */
type ArgumentTail = (k: number) => Bounded;
const exactTail =
  (a: Series): ArgumentTail =>
  (k) =>
    exactAt(a, k);
/** The argument's bounded coefficients where given, its plain ones taken as exact otherwise. */
const boundedTail = (a: Series, argument: readonly Bounded[] | undefined): ArgumentTail =>
  argument === undefined ? exactTail(a) : (k) => argument[k] ?? exactAt(a, k);
// Math.exp(−r) is within an ulp, and the reduction, whose q·LN2_LOW part rounds, adds less than another.
const EXP_ROUNDING = 4 * Number.EPSILON;

/** The plain recurrence, with each coefficient past the number range taken from the scaled route of `terms` where
 *  that route vouches for it. Inputs past the number range are left to the plain recurrence: nothing scales them. */
const rangeKept = (inputs: readonly Series[], length: number, next: (built: number[], k: number) => number, terms: ScaledTerms): Series => {
  const plain = recurrence(length, next);
  return inputs.every((series) => series.every(Number.isFinite)) ? rangeKeptRecurrence(plain, terms) : plain;
};

/** The Cauchy product. */
export const multiplySeries = (a: Series, b: Series): Series =>
  rangeKept(
    [a, b],
    a.length,
    (_, k) => sum(0, k, (j) => at(a, j) * at(b, k - j)),
    (_, k) => ({ products: indices(k + 1).map((j) => [exactAt(a, j), exactAt(b, k - j)]), divisors: [] }),
  );

/** a/b: q_k = (a_k − Σ_{j≥1} b_j q_{k−j}) / b_0. */
export function divideSeries(a: Series, b: Series): Series | null {
  const b0 = at(b, 0);
  if (b0 === 0) return null;
  return rangeKept(
    [a, b],
    a.length,
    (q, k) => (at(a, k) - sum(1, k, (j) => at(b, j) * at(q, k - j))) / b0,
    (q, k) => ({ products: [[exactAt(a, k)], ...indices(k).map((i) => [exact(-at(b, i + 1)), q(k - i - 1)])], divisors: [b0] }),
  );
}

// Every coefficient of exp(a) carries e^{a_0}, so where that is no normal double the plain series keeps a start the
// scaled route cannot vouch for, and none is taken; past it the exact sums would only grow, by about |a_0|/ln 2 bits.

const expStep =
  (a: Series) =>
  (e: number[], k: number): number =>
    k === 0 ? Math.exp(at(a, 0)) : sum(1, k, (j) => j * at(a, j) * at(e, k - j)) / k;
const expTerms =
  (a: Series, tail: ArgumentTail = exactTail(a)): ScaledTerms =>
  (e, k) =>
    k === 0
      ? { products: [[rounded(scaledExpOfNegative(-at(a, 0)), EXP_ROUNDING)]], divisors: [] }
      : { products: indices(k).map((i) => [exact(i + 1), tail(i + 1), e(k - i - 1)]), divisors: [k] };

/** exp(a): e_k = (1/k) Σ_{j=1}^{k} j a_j e_{k−j}. */
export const expSeries = (a: Series): Series =>
  isNormal(Math.exp(at(a, 0))) ? rangeKept([a], a.length, expStep(a), expTerms(a)) : recurrence(a.length, expStep(a));

/** exp(a) worked wholly on the scaled route, each coefficient rounded once, where e^{a_0} is below the normal doubles
 *  and the route vouches for every coefficient; null otherwise, and for a start past what the exact reduction holds,
 *  which would read as an exact 0. A coefficient below the doubles rounds to its subnormal or 0, which only TAYLOR's
 *  answer may show (scaledRecurrence). */
export function underflowedExpSeries(a: Series): Series | null {
  const a0 = at(a, 0);
  const isBelowNormal = Math.exp(a0) < SMALLEST_NORMAL && a.every(Number.isFinite);
  if (!isBelowNormal || scaledExpOfNegative(-a0).mantissa === 0) return null;
  return scaledRecurrence(a.length, expTerms(a));
}

/** exp(a)'s coefficients worked scaled with their bounds, a₁, a₂, … read from `argument` where given (a₀ stays a's own);
 *  null where an input is no finite number or the start is past what the exact reduction holds, which would read as an exact 0. */
export function boundedExpSeries(a: Series, argument?: readonly Bounded[]): Bounded[] | null {
  const isSupported = a.every(Number.isFinite) && scaledExpOfNegative(-at(a, 0)).mantissa !== 0;
  return isSupported ? boundedRecurrence(a.length, expTerms(a, boundedTail(a, argument))) : null;
}

const lnStep =
  (a: Series) =>
  (l: number[], k: number): number =>
    k === 0 ? Math.log(at(a, 0)) : (at(a, k) - lnStepSum(a, l, k) / k) / at(a, 0);

const lnStepSum = (a: Series, l: readonly number[], k: number): number => sum(1, k - 1, (j) => j * at(l, j) * at(a, k - j));

const lnTerms =
  (a: Series): ScaledTerms =>
  (l, k) =>
    k === 0
      ? { products: [[rounded(scaledOf(Math.log(at(a, 0))), Number.EPSILON)]], divisors: [] }
      : { products: [[exact(k), exactAt(a, k)], ...indices(k - 1).map((i) => [exact(-(i + 1)), l(i + 1), exactAt(a, k - i - 1)])], divisors: [k, at(a, 0)] };

/** Whether step k of LN's plain recurrence lost digits below the normal numbers: in a product j·l_j·a_{k−j}, in the
 *  quotient by k, or in the quotient by a_0. */
function lnStepLoses(a: Series, l: readonly number[], k: number): boolean {
  const products = indices(k - 1).some((i) => inexactBelowNormal((i + 1) * at(l, i + 1), at(a, k - i - 1)));
  const stepSum = lnStepSum(a, l, k);
  return products || inexactQuotientBelowNormal(stepSum, k) || inexactQuotientBelowNormal(at(a, k) - stepSum / k, at(a, 0));
}

/** ln(a) for a_0 > 0: l_k = (a_k − (1/k) Σ_{j=1}^{k−1} j l_j a_{k−j}) / a_0, worked scaled as
 *  (k a_k − Σ j l_j a_{k−j}) / k / a_0. From a step that lost digits below the normal numbers on, a coefficient the
 *  scaled route does not show within its limit is that route's answer, or NaN where it vouches for none. */
export function lnSeries(a: Series): Series | null {
  if (!(at(a, 0) > 0)) return null;
  const plain = recurrence(a.length, lnStep(a));
  if (!a.every(Number.isFinite)) return plain;
  // A step past a coefficient that left the doubles reads it, so shows no loss of its own.
  const firstOff = plain.findIndex((value) => !Number.isFinite(value));
  const firstLost = indices(firstOff < 0 ? a.length : firstOff + 1).findIndex((k) => k > 0 && lnStepLoses(a, plain, k));
  return lossKeptRecurrence(plain, lnTerms(a), firstLost < 0 ? a.length : firstLost);
}

/** ln(a)'s coefficients worked scaled with their bounds; null where LN is not defined or an input is no finite number. */
export const boundedLnSeries = (a: Series): Bounded[] | null => (at(a, 0) > 0 && a.every(Number.isFinite) ? boundedRecurrence(a.length, lnTerms(a)) : null);

/** ln(a) wholly on the scaled route, each coefficient rounded once and one below the normal numbers kept
 *  (scaledRecurrence), where the route vouches for every coefficient; null otherwise. Only for TAYLOR's answer: a later
 *  step would lift a coefficient's lost digits. */
export function scaledLnSeries(a: Series): Series | null {
  return at(a, 0) > 0 && a.every(Number.isFinite) ? scaledRecurrence(a.length, lnTerms(a)) : null;
}

// Below this a product has left the normal numbers and carries few of its digits.
const SMALLEST_NORMAL = 2.2250738585072014e-308;
// A plain weight may move its step by at most this fraction of the step's size.
const SCALED_ERROR_LIMIT = 2 ** -40;
const ROUNDING = Number.EPSILON;
const ZERO: ScaledNumber = { mantissa: 0, exponent: 0 };

/** a^r for a constant r with a_0 ≠ 0: p_k = (1/(k a_0)) Σ_{j=1}^{k} ((r+1) j − k) a_j p_{k−j}. Where every step
 *  of that keeps its precision, each coefficient within the limit of a finite exact one stands bit for bit, and any
 *  other takes the exact one (keptOrExact), where the exact series can be formed. Where one overflows, loses bits to a product rounded
 *  below the normal numbers, or has weights off r·j + (j − k) by more than the limit of its terms' sizes (r + 1 keeps
 *  none of a tiny r's digits), the whole series is worked exactly from the doubles given and p_0, and each coefficient
 *  rounded once: rounding before such a loss can also have cancelled away an earlier coefficient's digits. A start whose
 *  power is not finite answers null; one whose power rounds to 0 takes exactPowerSeries at once, or is 0 throughout where no
 *  coefficient can reach the doubles (`mayReachDoubles`). A term that is not finite leaves the plain series; a start
 *  whose power is below the normal numbers and not formed exactly (`startPowerIsExact`) takes `keptBeforeLoss`. */
function powerFromNonzero(a: Series, r: number): Series | null {
  const p0 = at(a, 0) ** r;
  if (!Number.isFinite(p0)) return null;
  const workable = Number.isFinite(r) && a.every(Number.isFinite);
  // Every plain coefficient is a multiple of p_0, so a p_0 lost to 0 would answer 0 for each, representable or not.
  if (p0 === 0 && workable) return mayReachDoubles(a, r) ? exactPowerSeries(a, r) : a.map(() => 0);
  const plain = plainPower(a, r, p0);
  if (!workable) return plain.series;
  if (!isNormal(p0) && !startPowerIsExact(at(a, 0), r)) return keptBeforeLoss(plain, exactPowerSeries(a, r));
  return plain.firstLost < a.length ? exactPowerSeries(a, r) : keptOrExact(plain.series, exactPowerSeries(a, r));
}

/** keptOrExact up to the first lost step, the exact series from it on. Where a_0^r is carried as a pair, a plain
 *  coefficient within the limit stands, as the pair can round one near a tie the wrong way; a subnormal p_0 kept few
 *  digits, so a coefficient it scaled past the limit takes the exact one. */
const keptBeforeLoss = ({ series, firstLost }: PlainPower, exact: Series): Series => [
  ...keptOrExact(series.slice(0, firstLost), exact),
  ...exact.slice(firstLost),
];

/** Each plain coefficient where the exact one is finite and the plain one within the limit of it, else the exact one.
 *  Miller's weights carry both signs, so a step can cancel terms far larger than its answer, and each cancellation
 *  carries the errors of the steps it reads; checking against the exact series bounds what no estimate of that did. */
const keptOrExact = (plain: Series, exact: Series): Series =>
  plain.map((value, k) => {
    const reference = at(exact, k);
    return Number.isFinite(reference) && Math.abs(value - reference) / SCALED_ERROR_LIMIT <= Math.abs(reference) ? value : reference;
  });

// 2^SMALLEST_EXPONENT is half the smallest double: a value below it rounds to 0.
const SMALLEST_EXPONENT = -1075;

/** Whether some coefficient of a^r could round to a nonzero double: p_k / p_0 is the x^k coefficient of
 *  (1 + Σ_j (a_j/a_0)·x^j)^r, at most k·2^k·((|r| + k)·M)^k in size for M the largest |a_j/a_0| (at least 1). Past that
 *  every coefficient rounds to 0, and the exact route's integers stay within this reach. */
function mayReachDoubles(a: Series, r: number): boolean {
  const k = a.length - 1;
  const log2Start = Math.log2(Math.abs(at(a, 0)));
  const ratioBits = Math.max(0, ...a.slice(1).map((value) => (value === 0 ? 0 : Math.log2(Math.abs(value)) - log2Start)));
  const growthBits = k === 0 ? 0 : Math.log2(k) + k + k * (Math.log2(Math.abs(r) + k) + ratioBits);
  return r * log2Start + growthBits >= SMALLEST_EXPONENT;
}

interface PlainPower {
  series: Series;
  /** The first step that left the range, lost bits to a product below the normal numbers or lost a weight; the
   *  series' length where none did. */
  firstLost: number;
}

/** The plain recurrence and its first lost step. A quotient by k·a_0 that loses bits does not by itself count. */
function plainPower(a: Series, r: number, p0: number): PlainPower {
  const steps = recurrence(a.length, (p, k) => (k === 0 ? p0 : plainStep(a, p, k, r)));
  const orders = indices(a.length - 1).map((i) => i + 1);
  const keeps = (k: number): boolean => {
    const inRange = Number.isFinite(powerStepSum(a, steps, k, r)) && Number.isFinite(k * at(a, 0));
    return inRange && !lostBitsBelowNormal(a, steps, k, r);
  };
  const offRange = orders.find((k) => !keeps(k)) ?? a.length;
  // Weights are judged only before a step that left the range: past it, sums may not be numbers.
  const weightLost = orders.find((k) => k < offRange && !weightsKeepPrecision(a, steps, k, r));
  return { series: steps, firstLost: weightLost ?? offRange };
}

/** The smallest nonzero magnitude in a series, Infinity where it has none. */
export const smallestMagnitude = (series: readonly number[]): number => Math.min(...series.filter((value) => value !== 0).map(Math.abs));

/** Whether no product of a power step can fall below the normal numbers: for a whole r each nonzero weight is at least
 *  1, so each product is at least the smallest nonzero |a_j|, and that times the smallest nonzero |p_i|. */
const stepProductsStayNormal = (a: Series, p: readonly number[], r: number): boolean =>
  Number.isInteger(r) && smallestMagnitude(a) >= SMALLEST_NORMAL && smallestMagnitude(a) * smallestMagnitude(p) >= SMALLEST_NORMAL;

/** a_k's step sum with each term whose earlier coefficient is 0 left out, so a weighted term past the doubles that a 0
 *  multiplies does not make it NaN; it equals powerStepSum wherever that is a number. */
export const powerStepSumOverNonzero = (a: Series, p: readonly number[], k: number, r: number): number =>
  sum(1, k, (j) => (at(p, k - j) === 0 ? 0 : shiftedWeight(r, j, k) * at(a, j) * at(p, k - j)));

/** Whether a product of the plain step for p_k, w·a_j or (w·a_j)·p_{k−j}, landed below the normal numbers and lost
 *  bits there. Only a step with none keeps the plain answer: the rule permits exact underflow and nothing else, so
 *  any loss, however small, takes the exact route. */
export function lostBitsBelowNormal(a: Series, p: readonly number[], k: number, r: number): boolean {
  if (stepProductsStayNormal(a, p, r)) return false;
  return indices(k).some((i) => {
    const j = i + 1;
    const [weight, term, earlier] = [shiftedWeight(r, j, k), at(a, j), at(p, k - j)];
    return inexactBelowNormal(weight, term) || inexactBelowNormal(weight * term, earlier);
  });
}

/** Whether u·v, rounded, lies below the normal numbers and differs from the exact product. Tininess is judged after
 *  rounding: a product rounded up to the smallest normal is off by at most the rounding unit, as a normal one is. */
export function inexactBelowNormal(u: number, v: number): boolean {
  const product = u * v;
  if (Math.abs(product) >= SMALLEST_NORMAL || u === 0 || v === 0) return false;
  return scaledSum([...productPieces(scaledOf(u), scaledOf(v)), [-product, 0]]).mantissa !== 0;
}

/** Whether s/d, rounded, lies below the normal numbers and differs from the exact quotient. */
export function inexactQuotientBelowNormal(s: number, d: number): boolean {
  const quotient = s / d;
  if (!Number.isFinite(quotient) || Math.abs(quotient) >= SMALLEST_NORMAL || s === 0) return false;
  return scaledSum([...productPieces(scaledOf(quotient), scaledOf(d)), [-s, 0]]).mantissa !== 0;
}

/** The weight r·j + (j − k) as the plain recurrence forms it. */
export const shiftedWeight = (r: number, j: number, k: number): number => (r + 1) * j - k;

// Dekker's product is exact for operands inside this range (double-double-math.ts), and 0.
const EXACT_PRODUCT_RANGE = 2 ** 500;

const insideExactProduct = (value: number): boolean => value === 0 || (Math.abs(value) < EXACT_PRODUCT_RANGE && Math.abs(value) > 1 / EXACT_PRODUCT_RANGE);

/** Where Dekker's product is not exact, a bound on the plain weight's distance from its three roundings, each at most
 *  one rounding unit of what it rounds (r + 1, then times j, then less k), with room for this bound's own; null where
 *  it is not finite. */
function outsideExactProduct(shifted: number, j: number, k: number): number | null {
  const size = Math.abs(shifted) * j + k;
  const bound = WEIGHT_ROUNDINGS * ROUNDING * size;
  return Number.isFinite(bound) ? bound : null;
}

/** The roundings that bound counts: three, and one for the bound itself. */
const WEIGHT_ROUNDINGS = 4;

/** A bound on the distance of the plain weight (r + 1)·j − k from r·j + (j − k): the exact errors of its three roundings
 *  (Knuth's and Dekker's), summed with room for that sum's own rounding, so 0 only where the plain weight is exact.
 *  Outside the range where Dekker's product is exact, a bound from its parts' roundings; null only where that is not finite. */
function roundingDistance(r: number, j: number, k: number): number | null {
  const [shifted, shiftError] = twoSum(r, 1);
  if (!insideExactProduct(shifted)) return outsideExactProduct(shifted, j, k);
  const [scaled, productError] = twoProduct(shifted, j);
  const [, differenceError] = twoSum(scaled, -k);
  const errors = [shiftError * j, productError, differenceError];
  const size = errors.reduce((total, error) => total + Math.abs(error), 0);
  return Math.abs(errors.reduce((total, error) => total + error, 0)) + ROUNDING * size;
}

/** The same bound as a scaled number; where it is not finite, the exact difference measured in scaled arithmetic. */
function weightDistance(r: number, j: number, k: number): ScaledNumber {
  const distance = roundingDistance(r, j, k);
  if (distance !== null) return scaledOf(distance);
  const off = scaledSum([...productPieces(scaledOf(r), scaledOf(j)), [j - k, 0], [-shiftedWeight(r, j, k), 0]]);
  return { mantissa: Math.abs(off.mantissa) * (1 + ROUNDING), exponent: off.exponent };
}

/** The sum of scaled numbers of one sign, each brought to the largest's power. */
function sameSignSum(terms: readonly ScaledNumber[]): ScaledNumber {
  if (terms.length === 0) return ZERO;
  const power = terms.reduce((largest, term) => Math.max(largest, term.exponent), -Infinity);
  return { mantissa: terms.reduce((total, term) => total + timesPowerOfTwo(term.mantissa, term.exponent - power), 0), exponent: power };
}

/** A step's weights as they bear on it: for each term a_j·p_{k−j} with no factor 0, its size, the plain weight's size
 *  and its distance. */
interface StepWeight {
  readonly j: number;
  readonly term: number;
  readonly weight: number;
  readonly distance: number | null;
}

const stepWeights = (a: Series, p: readonly number[], k: number, r: number): StepWeight[] =>
  indices(k)
    .map((i) => i + 1)
    .filter((j) => at(a, j) !== 0 && at(p, k - j) !== 0)
    .map((j) => ({ j, term: Math.abs(at(a, j) * at(p, k - j)), weight: Math.abs(shiftedWeight(r, j, k)), distance: roundingDistance(r, j, k) }));

/** The binade the largest term of a step is shifted to: high, so the step's smaller terms stay normal, with room above
 *  it for weights up to 2^60 and the sum of their products; a step that still leaves the doubles is compared scaled. */
const HEADROOM_EXPONENT = 960;

/** The comparison in doubles, every term shifted by the one power of two that brings the largest to 2^HEADROOM_EXPONENT
 *  (both sides scale alike), a term the shift takes below the normal numbers bounded by movedBy; null where a term is
 *  not normal before the shift, a distance is unknown, or the sums leave the doubles. */
function plainComparison(weights: readonly StepWeight[]): boolean | null {
  if (!weights.every(({ term, distance }) => isNormal(term) && distance !== null)) return null;
  const shift = HEADROOM_EXPONENT - Math.floor(Math.log2(weights.reduce((largest, { term }) => Math.max(largest, term), 0)));
  const terms = weights.map(({ term }) => timesPowerOfTwo(term, shift));
  const moves = weights.map(({ distance }, index) => movedBy(distance ?? Number.NaN, terms[index] ?? 0));
  const scale = weights.reduce((total, { weight }, index) => total + (isNormal(terms[index] ?? 0) ? weight * (terms[index] ?? 0) : 0), 0);
  if (!moves.every(Number.isFinite) || !isNormal(scale)) return null;
  return moves.reduce((total, move) => total + move, 0) <= SCALED_ERROR_LIMIT * scale;
}

/** A bound on distance·term for a shifted term: below the normal numbers a term and its product keep no relative
 *  precision, so the term is taken at the smallest normal and the product at one smallest subnormal more, while the
 *  term's share of the step's size, which only helps the step pass, is left out. */
const movedBy = (distance: number, term: number): number =>
  distance === 0 ? 0 : distance * Math.max(term, SMALLEST_NORMAL) + (isNormal(distance * term) ? 0 : Number.MIN_VALUE);

/** The same comparison in scaled arithmetic, where nothing underflows or overflows. */
function scaledComparison(a: Series, p: readonly number[], k: number, r: number, weights: readonly StepWeight[]): boolean {
  const sized = (factor: ScaledNumber, j: number): ScaledNumber => {
    const [mantissa, exponent] = timesAll([factor, scaledOf(Math.abs(at(a, j))), scaledOf(Math.abs(at(p, k - j)))]);
    return { mantissa, exponent };
  };
  const moved = sameSignSum(weights.map(({ j }) => sized(weightDistance(r, j, k), j)).filter((move) => move.mantissa !== 0));
  const scale = sameSignSum(weights.filter(({ weight }) => weight !== 0).map(({ j, weight }) => sized(scaledOf(weight), j)));
  return isWithinRelativeLimit(scale, moved, SCALED_ERROR_LIMIT);
}

/** Whether the plain step for p_k's weights, each off r·j + (j − k), stay within the limit of the step's own size, the
 *  sum of its terms' sizes Σ |w_j·a_j·p_{k−j}|: the plain step's rounding is in proportion to that size, so a weight
 *  that moves the step by less is tolerated, as main tolerates it. One off by more has lost the digits of r it carries
 *  (r + 1 keeps none of a tiny r's). A step whose every weight is within the limit of its own size passes at once, as
 *  the sum then is; the rest are worked in doubles where the shifted sums stay in them, else in scaled
 *  arithmetic, each a comparison to within a few roundings, which the limit's size makes immaterial. */
function weightsKeepPrecision(a: Series, p: readonly number[], k: number, r: number): boolean {
  const weights = stepWeights(a, p, k, r);
  if (weights.every(({ weight, distance }) => distance !== null && distance <= SCALED_ERROR_LIMIT * weight)) return true;
  return plainComparison(weights) ?? scaledComparison(a, p, k, r, weights);
}

export const powerStepSum = (a: Series, p: readonly number[], k: number, r: number): number =>
  sum(1, k, (j) => shiftedWeight(r, j, k) * at(a, j) * at(p, k - j));
const plainStep = (a: Series, p: readonly number[], k: number, r: number): number => powerStepSum(a, p, k, r) / (k * at(a, 0));

const isNormal = (value: number): boolean => Number.isFinite(value) && Math.abs(value) >= SMALLEST_NORMAL;

/** The product of scaled factors times `by`, as a piece. */
function timesAll(factors: readonly ScaledNumber[], by = 1): [number, number] {
  return factors.reduce<[number, number]>(([mantissa, exponent], factor) => [mantissa * factor.mantissa, exponent + factor.exponent], [by, 0]);
}

/** a^n for a whole n ≥ 0 by repeated squaring, which needs no a_0 ≠ 0. */
function wholePower(a: Series, n: number): Series {
  if (n === 0) return constantSeries(1, a.length);
  const half = wholePower(a, Math.floor(n / 2));
  const squared = multiplySeries(half, half);
  return n % 2 === 0 ? squared : multiplySeries(squared, a);
}

/**
 * a^r for a constant exponent; null where Excel's ^ fails (a negative base to a fractional power) or a^r may not
 * be analytic: a base starting at 0 under any exponent but a whole positive one (0^0 is #NUM! in Excel, and a
 * truncated a cannot tell 0 from x^(2m)).
 */
export function powerSeries(a: Series, r: number): Series | null {
  if (at(a, 0) !== 0) return powerFromNonzero(a, r);
  return Number.isInteger(r) && r > 0 ? wholePower(a, r) : null;
}

interface SineCosine {
  sine: Series;
  cosine: Series;
}

/** `sineCosine` with each series' coefficients that j·a_j or a product took past the largest double recovered on its
 *  own from the scaled route of both, interleaved. For a sine or cosine that is TAYLOR's answer alone: a recovered
 *  coefficient is vouched for only to the limit of itself, which a later quotient or difference can consume. */
export function recoveredSineCosine(a: Series, hyperbolic: boolean): SineCosine {
  const plain = sineCosine(a, hyperbolic);
  if (!a.every(Number.isFinite)) return plain;
  const interleaved = indices(2 * a.length).map((m) => at(m % 2 === 0 ? plain.sine : plain.cosine, Math.floor(m / 2)));
  const positions = (parity: number): number[] => indices(a.length).map((k) => 2 * k + parity);
  const kept = rangeKeptParts(interleaved, sineCosineTerms(a, hyperbolic), [positions(0), positions(1)]);
  return { sine: positions(0).map((m) => at(kept, m)), cosine: positions(1).map((m) => at(kept, m)) };
}

/** sin(a) and cos(a), or their hyperbolic pair, worked scaled with their bounds, a₁, a₂, … read from `argument` where
 *  given; null where an input is no finite number. */
export function boundedSineCosine(a: Series, hyperbolic: boolean, argument?: readonly Bounded[]): { sine: Bounded[]; cosine: Bounded[] } | null {
  if (!a.every(Number.isFinite)) return null;
  const interleaved = boundedRecurrence(2 * a.length, sineCosineTerms(a, hyperbolic, boundedTail(a, argument)));
  return { sine: interleaved.filter((_, m) => m % 2 === 0), cosine: interleaved.filter((_, m) => m % 2 === 1) };
}

// Math.sin, Math.cos, Math.sinh and Math.cosh are within an ulp or two of the exact value.
const SINE_COSINE_ROUNDING = 4 * Number.EPSILON;

/** Step m of the interleaved recurrence: s_k at m = 2k, c_k at m = 2k + 1. */
const sineCosineTerms =
  (a: Series, hyperbolic: boolean, tail: ArgumentTail = exactTail(a)): ScaledTerms =>
  (coefficient, m) => {
    const [k, isCosine] = [Math.floor(m / 2), m % 2 === 1];
    if (k === 0) return { products: [[rounded(scaledOf(startOf(at(a, 0), hyperbolic, isCosine)), SINE_COSINE_ROUNDING)]], divisors: [] };
    const sign = isCosine && !hyperbolic ? -1 : 1;
    const partner = isCosine ? 0 : 1;
    return { products: indices(k).map((i) => [exact(sign * (i + 1)), tail(i + 1), coefficient(2 * (k - i - 1) + partner)]), divisors: [k] };
  };

function startOf(a0: number, hyperbolic: boolean, isCosine: boolean): number {
  if (hyperbolic) return isCosine ? Math.cosh(a0) : Math.sinh(a0);
  return isCosine ? Math.cos(a0) : Math.sin(a0);
}

/** sin(a) and cos(a) together: s_k = (1/k) Σ j a_j c_{k−j}, c_k = −(1/k) Σ j a_j s_{k−j}. */
export function sineCosine(a: Series, hyperbolic: boolean): SineCosine {
  const sign = hyperbolic ? 1 : -1;
  const first = [startOf(at(a, 0), hyperbolic, false), startOf(at(a, 0), hyperbolic, true)];
  const pairs = indices(a.length).reduce<{ sine: number[]; cosine: number[] }>(
    ({ sine, cosine }, k) => {
      if (k === 0) return { sine: [first[0] ?? 0], cosine: [first[1] ?? 0] };
      const s = sum(1, k, (j) => j * at(a, j) * at(cosine, k - j)) / k;
      const c = (sign * sum(1, k, (j) => j * at(a, j) * at(sine, k - j))) / k;
      return { sine: [...sine, s], cosine: [...cosine, c] };
    },
    { sine: [], cosine: [] },
  );
  return pairs;
}

/** ln sech²(x), formed without 1 − tanh²(x), which cancels to 0 once tanh rounds to ±1. */
const logSechSquared = (x: number): number => Math.log(4) - 2 * Math.abs(x) - 2 * Math.log1p(Math.exp(-2 * Math.abs(x)));

const negated = (value: SignedLog): SignedLog => ({ sign: -value.sign, log: value.log });

/**
 * tanh(a) by t′ = u·a′ with u = 1 − t², u₀ = sech²(a₀): t_k = Σ (j/k) a_j u_{k−j}, u_m = −Σ t_i t_{m−i}. Run in signed
 * logs, so a coefficient is non-finite only when it is itself past double range, as tanh's value never is.
 */
export function tanhSeries(a: Series): Series {
  const logSlope = logSechSquared(at(a, 0));
  const slope: SignedLog = logSlope === Number.NEGATIVE_INFINITY ? ZERO_LOG : { sign: 1, log: logSlope };
  const tanh = indices(a.length).reduce<SignedLog[]>((sofar, k) => {
    if (k === 0) return [toSignedLog(Math.tanh(at(a, 0)))];
    const term = (m: number): SignedLog => sofar[m] ?? ZERO_LOG;
    const u = (m: number): SignedLog => (m === 0 ? slope : negated(signedLogSum(indices(m + 1).map((i) => signedLogTimes(term(i), term(m - i))))));
    return [...sofar, signedLogSum(indices(k).map((i) => signedLogTimes(signedLogTimes(toSignedLog(at(a, i + 1)), toSignedLog((i + 1) / k)), u(k - i - 1))))];
  }, []);
  return tanh.map(fromSignedLog);
}

/** The series whose derivative is `derivative` and whose value at x0 is `start`: c_k = d_{k−1}/k. */
export const integratedSeries = (start: number, derivative: Series): Series => derivative.map((_, k) => (k === 0 ? start : at(derivative, k - 1) / k));

/** a′ as a series: d_k = (k+1) a_{k+1}, the last coefficient 0. */
export const derivedSeries = (a: Series): Series => a.map((_, k) => (k + 1) * at(a, k + 1));
