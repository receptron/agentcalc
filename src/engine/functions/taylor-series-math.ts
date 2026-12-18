/**
 * Arithmetic on truncated Taylor series: coefficient k of a series is f⁽ᵏ⁾(x0)/k!, all series of one length.
 * The recurrences are the standard ones of Taylor-mode automatic differentiation (Griewank & Walther,
 * "Evaluating Derivatives", ch. 13), each exact to rounding. null marks a point where the function is not
 * analytic or not defined (a division by a series starting at 0, LN of a non-positive start, a fractional
 * power of 0), which the caller answers as #NUM!. Pure.
 */

import { twoProduct, twoSum } from "./double-double-math";
import { productPieces, scaledOf, scaledSum } from "./exact-residual-math";
import { plainValue, scaledExpOfNegative, timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";
import { exact, rangeKeptParts, rangeKeptRecurrence, rounded, type Bounded, type ScaledTerms } from "./rangeKeptRecurrence";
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
  (a: Series): ScaledTerms =>
  (e, k) =>
    k === 0
      ? { products: [[rounded(scaledExpOfNegative(-at(a, 0)), EXP_ROUNDING)]], divisors: [] }
      : { products: indices(k).map((i) => [exact(i + 1), exactAt(a, i + 1), e(k - i - 1)]), divisors: [k] };

/** exp(a): e_k = (1/k) Σ_{j=1}^{k} j a_j e_{k−j}. */
export const expSeries = (a: Series): Series =>
  isNormal(Math.exp(at(a, 0))) ? rangeKept([a], a.length, expStep(a), expTerms(a)) : recurrence(a.length, expStep(a));

/** ln(a) for a_0 > 0: l_k = (a_k − (1/k) Σ_{j=1}^{k−1} j l_j a_{k−j}) / a_0, worked scaled as
 *  (k a_k − Σ j l_j a_{k−j}) / k / a_0. */
export function lnSeries(a: Series): Series | null {
  const a0 = at(a, 0);
  if (!(a0 > 0)) return null;
  return rangeKept(
    [a],
    a.length,
    (l, k) => (k === 0 ? Math.log(a0) : (at(a, k) - sum(1, k - 1, (j) => j * at(l, j) * at(a, k - j)) / k) / a0),
    (l, k) =>
      k === 0
        ? { products: [[rounded(scaledOf(Math.log(a0)), Number.EPSILON)]], divisors: [] }
        : { products: [[exact(k), exactAt(a, k)], ...indices(k - 1).map((i) => [exact(-(i + 1)), l(i + 1), exactAt(a, k - i - 1)])], divisors: [k, a0] },
  );
}

// Below this a^r's start has left the normal numbers, and the scaled route is not taken.
const SMALLEST_NORMAL = 2.2250738585072014e-308;
// The scaled route answers only when each coefficient it forms has an error bound below this fraction of itself.
const SCALED_ERROR_LIMIT = 2 ** -40;
const ROUNDING = Number.EPSILON;
const ZERO: ScaledNumber = { mantissa: 0, exponent: 0 };

/** A coefficient of a^r with a bound on its absolute error, both scaled apart from their exponents, and whether the
 *  plain recurrence formed it. */
interface PowerTerm {
  readonly value: ScaledNumber;
  readonly uncertainty: ScaledNumber;
  readonly plain: boolean;
}

/** A weight of the recurrence with a bound on its absolute error. */
interface Weight {
  readonly value: ScaledNumber;
  readonly uncertainty: ScaledNumber;
}

/** a^r for a constant r with a_0 ≠ 0: p_k = (1/(k a_0)) Σ_{j=1}^{k} ((r+1) j − k) a_j p_{k−j}. Where every step
 *  of that keeps its precision it is the answer, bit for bit; where one overflows, loses bits to a product
 *  rounded below the normal numbers, or has weights off r·j + (j − k) by more than the limit of its terms' sizes
 *  (r + 1 keeps none of a tiny r's digits), the scaled route answers where every one of its terms passes its error
 *  bound, each order taking the scaled value where it is a normal number or 0 and the plain answer where it is not;
 *  where a term fails its bound the plain answers stand. Where a weight was lost and the scaled route, every step
 *  scaled, passes its bounds, each order keeps main's answer where it lies within that route's bound and takes the
 *  scaled one, as above, where it does not. */
function powerFromNonzero(a: Series, r: number): Series | null {
  const p0 = at(a, 0) ** r;
  if (!Number.isFinite(p0)) return null;
  const plain = plainPower(a, r, p0);
  if (!plain.reachesLoss && !plain.weightLost) return plain.series;
  const mainAnswer = plain.reachesLoss ? eachVouchedOr(scaledPower(a, r, p0, true), plain.series) : plain.series;
  const corrected = plain.weightLost ? vouchedTerms(a, r, p0, false) : null;
  if (corrected === null) return mainAnswer;
  return mainAnswer.map((value, k) => {
    const term = corrected.terms[k];
    return term !== undefined && !withinBound(value, term) ? (corrected.answers[k] ?? value) : value;
  });
}

/** Whether a double lies within a scaled coefficient's error bound, with room for the coefficient's own rounding to a
 *  double; false for a value that is not finite. Where main's answer lies inside the bound it is as good as the scaled
 *  route can vouch for, and stays. */
function withinBound(value: number, term: PowerTerm): boolean {
  const answer = plainValue(term.value);
  return Math.abs(value - answer) <= plainValue(term.uncertainty) + ROUNDING * Math.abs(answer);
}

/** The plain recurrence; whether a step of it left the range or lost bits to a product below the normal numbers; and
 *  whether a step before that lost a weight. A quotient by k·a_0 that loses bits does not by itself send the series to
 *  the scaled route; once a product does, the scaled route checks every quotient too. */
function plainPower(a: Series, r: number, p0: number): { series: Series; reachesLoss: boolean; weightLost: boolean } {
  const steps = recurrence(a.length, (p, k) => (k === 0 ? p0 : plainStep(a, p, k, r)));
  const orders = indices(a.length - 1).map((i) => i + 1);
  const keeps = (k: number): boolean => {
    const inRange = Number.isFinite(plainSum(a, steps, k, r)) && Number.isFinite(k * at(a, 0));
    return inRange && !lostBitsBelowNormal(a, steps, k, r);
  };
  const firstLoss = orders.findIndex((k) => !keeps(k));
  // Steps from the first that loses precision another way are not judged: their sums may not be numbers.
  const judged = firstLoss === -1 ? orders : orders.slice(0, firstLoss);
  return { series: steps, reachesLoss: firstLoss !== -1, weightLost: judged.some((k) => !weightsKeepPrecision(a, steps, k, r)) };
}

/** Whether a product of the plain step for p_k, w·a_j or (w·a_j)·p_{k−j}, landed below the normal numbers and lost
 *  bits there. Only a step with none keeps the plain answer: the rule permits exact underflow and nothing else, so
 *  any loss, however small, takes the scaled route, which vouches for what it answers. */
function lostBitsBelowNormal(a: Series, p: readonly number[], k: number, r: number): boolean {
  return indices(k).some((i) => {
    const j = i + 1;
    const [weight, term, earlier] = [shiftedWeight(r, j, k), at(a, j), at(p, k - j)];
    return inexactBelowNormal(weight, term) || inexactBelowNormal(weight * term, earlier);
  });
}

/** Whether u·v, rounded, lies below the normal numbers and differs from the exact product. Tininess is judged after
 *  rounding: a product rounded up to the smallest normal is off by at most the rounding unit, as a normal one is. */
function inexactBelowNormal(u: number, v: number): boolean {
  const product = u * v;
  if (Math.abs(product) >= SMALLEST_NORMAL || u === 0 || v === 0) return false;
  return scaledSum([...productPieces(scaledOf(u), scaledOf(v)), [-product, 0]]).mantissa !== 0;
}

/** The weight r·j + (j − k) as the plain recurrence forms it. */
const shiftedWeight = (r: number, j: number, k: number): number => (r + 1) * j - k;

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
  return withinLimit({ value: scale, uncertainty: moved });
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

const plainSum = (a: Series, p: readonly number[], k: number, r: number): number => sum(1, k, (j) => shiftedWeight(r, j, k) * at(a, j) * at(p, k - j));
const plainStep = (a: Series, p: readonly number[], k: number, r: number): number => plainSum(a, p, k, r) / (k * at(a, 0));

/** The series with every step from the first whose products or quotient do not all keep their precision taken in
 *  scaled arithmetic, or null where that route is not sound: a
 *  start whose power is not a normal number, a term that is not finite, or a coefficient it cannot bound. */
function vouchedTerms(a: Series, r: number, p0: number, plainFirst: boolean): { terms: PowerTerm[]; answers: Vouched } | null {
  if (Math.abs(p0) < SMALLEST_NORMAL || !a.every(Number.isFinite)) return null;
  const first: PowerTerm = { value: scaledOf(p0), uncertainty: scaledOf(2 * ROUNDING * Math.abs(p0)), plain: true };
  const terms = indices(a.length - 1).reduce<PowerTerm[] | null>(
    (built, i) => {
      const next = built === null ? null : powerCoefficient(a, built, i + 1, r, plainFirst);
      return built === null || next === null ? null : [...built, next];
    },
    [first],
  );
  return terms === null || !terms.every(withinLimit) ? null : { terms, answers: vouchedAnswers(terms) };
}

/** Each coefficient the scaled route vouches for, as a double; null for one it does not. */
type Vouched = (number | null)[];

/** The coefficients the scaled route vouches for, as doubles. */
const scaledPower = (a: Series, r: number, p0: number, plainFirst: boolean): Vouched | null => vouchedTerms(a, r, p0, plainFirst)?.answers ?? null;

/** Each coefficient as a double, or null where a nonzero one is not a normal number: rounded a second time below them
 *  it would keep few digits or none, and past them it is not an answer. A coefficient is judged alone, so one that
 *  leaves the normal numbers does not take the others' answers with it. */
const vouchedAnswers = (terms: readonly PowerTerm[]): Vouched =>
  terms.map((term) => {
    const answer = plainValue(term.value);
    return term.value.mantissa === 0 || isNormal(answer) ? answer : null;
  });

/** Each vouched coefficient, and `fallback`'s where none is vouched for or the route answered nothing. */
const eachVouchedOr = (vouched: Vouched | null, fallback: Series): Series => fallback.map((value, k) => vouched?.[k] ?? value);

/** p_k by the plain formula, where `plainFirst` allows it, while every step so far stayed in range and kept its
 *  precision, so it keeps its rounding; by the scaled one after, or null where the scaled one's error bound is not
 *  below the limit. */
function powerCoefficient(a: Series, built: readonly PowerTerm[], k: number, r: number, plainFirst: boolean): PowerTerm | null {
  const values = built.map((term) => plainValue(term.value));
  const plain = plainSum(a, values, k, r);
  const denominator = k * at(a, 0);
  const inRange = Number.isFinite(plain) && Number.isFinite(denominator);
  if (plainFirst && built.every((term) => term.plain) && inRange && plainStepKeepsPrecision(a, values, k, r)) {
    const term = bounded(a, built, k, finiteScaledOf(plain / denominator), (j) => plainWeight(r, j, k), (3 + k) * ROUNDING);
    return { ...term, plain: true };
  }
  const term = scaledPowerCoefficient(a, built, k, r);
  return withinLimit(term) ? term : null;
}

/** Whether every rounding of the plain step for p_k kept its relative error, which the bound assumes: each product,
 *  and the quotient by k·a_0, is 0 only where a factor is 0 and otherwise a normal number. A sum needs no check: one
 *  that lands below the normal numbers is exact. */
function plainStepKeepsPrecision(a: Series, p: readonly number[], k: number, r: number): boolean {
  const products = indices(k).map((i) => {
    const [weight, term, earlier] = [shiftedWeight(r, i + 1, k), at(a, i + 1), at(p, k - i - 1)];
    return { weighted: weight * term, factors: [weight, term], earlier };
  });
  const kept = products.every(({ weighted, factors, earlier }) => keptProduct(factors, weighted) && keptProduct([weighted, earlier], weighted * earlier));
  const total = plainSum(a, p, k, r);
  return kept && keptProduct([total, k * at(a, 0)], total / (k * at(a, 0)));
}

const isNormal = (value: number): boolean => Number.isFinite(value) && Math.abs(value) >= SMALLEST_NORMAL;
const keptProduct = (operands: readonly number[], result: number): boolean => (result === 0 ? operands.includes(0) : isNormal(result));

const finiteScaledOf = (value: number): ScaledNumber => (Number.isFinite(value) ? scaledOf(value) : { mantissa: Number.NaN, exponent: 0 });

/** The plain weight (r+1)·j − k, whose error is its distance from r·j + (j − k) as rounded once. */
function plainWeight(r: number, j: number, k: number): Weight {
  const exact = powerWeight(r, j, k);
  const distance = scaledSum([
    [shiftedWeight(r, j, k), 0],
    [-exact.mantissa, exact.exponent],
  ]);
  return {
    value: finiteScaledOf(shiftedWeight(r, j, k)),
    uncertainty: scaledSum([
      [Math.abs(distance.mantissa), distance.exponent],
      [ROUNDING * Math.abs(exact.mantissa), exact.exponent],
    ]),
  };
}

/** p_k = Σ_{j=1}^{k} (r·j + j − k) · a_j · p_{k−j} / (k·a_0), every product exact and the sum rounded once, so a
 *  weight or a sum that is exactly 0 for the represented factors stays 0. a^1 copies a. */
function scaledPowerCoefficient(a: Series, built: readonly PowerTerm[], k: number, r: number): PowerTerm {
  if (r === 1) return { value: scaledOf(at(a, k)), uncertainty: ZERO, plain: false };
  const weightOf = (j: number): Weight => {
    const value = powerWeight(r, j, k);
    return { value, uncertainty: { mantissa: ROUNDING * Math.abs(value.mantissa), exponent: value.exponent } };
  };
  const pieces = indices(k).flatMap((i) => {
    const j = i + 1;
    const weighted = productPieces(weightOf(j).value, scaledOf(at(a, j)));
    return weighted.flatMap(([value, power]) => productPieces(scaledOf(value, power), built[k - j]?.value ?? ZERO));
  });
  return bounded(a, built, k, overStart(scaledSum(pieces), a, k), weightOf, 2 * ROUNDING);
}

/** r·j + (j − k) rounded once: never (r+1)·j − k, which overflows for a large r and loses a small one. */
const powerWeight = (r: number, j: number, k: number): ScaledNumber => scaledSum([...productPieces(scaledOf(r), scaledOf(j)), [j - k, 0]]);

/** `numerator` / (k·a_0). */
function overStart(numerator: ScaledNumber, a: Series, k: number): ScaledNumber {
  const start = scaledOf(at(a, 0));
  return scaledOf(numerator.mantissa / (k * start.mantissa), numerator.exponent - start.exponent);
}

/** p_k with a bound on its error: Σ_j |a_j|·(Δw_j·|p_{k−j}| + |w_j|·Δp_{k−j}) over |k·a_0|, plus `rounding` of each
 *  term's size and of p_k. An uncertain zero, in a weight or an earlier coefficient, still counts. */
function bounded(a: Series, built: readonly PowerTerm[], k: number, value: ScaledNumber, weightOf: (j: number) => Weight, rounding: number): PowerTerm {
  const pieces = indices(k).flatMap((i) => {
    const j = i + 1;
    const weight = weightOf(j);
    const earlier = built[k - j] ?? { value: ZERO, uncertainty: ZERO, plain: true };
    const term = scaledOf(Math.abs(at(a, j)));
    return [
      timesAll([term, weight.uncertainty, absolute(earlier.value)]),
      timesAll([term, absolute(weight.value), earlier.uncertainty]),
      timesAll([term, weight.uncertainty, earlier.uncertainty]),
      timesAll([term, absolute(weight.value), absolute(earlier.value)], rounding),
    ];
  });
  const spread = absolute(overStart(scaledSum(pieces), a, k));
  const own = { mantissa: 2 * ROUNDING * Math.abs(value.mantissa), exponent: value.exponent };
  return {
    plain: false,
    value,
    uncertainty: absolute(
      scaledSum([
        [spread.mantissa, spread.exponent],
        [own.mantissa, own.exponent],
      ]),
    ),
  };
}

const absolute = (scaled: ScaledNumber): ScaledNumber => ({ mantissa: Math.abs(scaled.mantissa), exponent: scaled.exponent });

/** The product of scaled factors times `by`, as a piece. */
function timesAll(factors: readonly ScaledNumber[], by = 1): [number, number] {
  return factors.reduce<[number, number]>(([mantissa, exponent], factor) => [mantissa * factor.mantissa, exponent + factor.exponent], [by, 0]);
}

/** Whether a coefficient's error bound is finite and below the limit times its size; an exact 0 passes. */
function withinLimit(term: Weight): boolean {
  const { value, uncertainty } = term;
  if (!Number.isFinite(value.mantissa) || !Number.isFinite(uncertainty.mantissa)) return false;
  if (uncertainty.mantissa === 0) return true;
  if (value.mantissa === 0) return false;
  return timesPowerOfTwo(uncertainty.mantissa / Math.abs(value.mantissa), uncertainty.exponent - value.exponent) <= SCALED_ERROR_LIMIT;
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

/** sin(a) and cos(a) together: s_k = (1/k) Σ j a_j c_{k−j}, c_k = −(1/k) Σ j a_j s_{k−j}. Where j·a_j or a product
 *  passes the largest double, each series is recovered on its own from the scaled route of both, interleaved. */
export function sineCosine(a: Series, hyperbolic: boolean): SineCosine {
  const plain = plainSineCosine(a, hyperbolic);
  if (!a.every(Number.isFinite)) return plain;
  const interleaved = indices(2 * a.length).map((m) => at(m % 2 === 0 ? plain.sine : plain.cosine, Math.floor(m / 2)));
  const positions = (parity: number): number[] => indices(a.length).map((k) => 2 * k + parity);
  const kept = rangeKeptParts(interleaved, sineCosineTerms(a, hyperbolic), [positions(0), positions(1)]);
  return { sine: positions(0).map((m) => at(kept, m)), cosine: positions(1).map((m) => at(kept, m)) };
}

// Math.sin, Math.cos, Math.sinh and Math.cosh are within an ulp or two of the exact value.
const SINE_COSINE_ROUNDING = 4 * Number.EPSILON;

/** Step m of the interleaved recurrence: s_k at m = 2k, c_k at m = 2k + 1. */
const sineCosineTerms =
  (a: Series, hyperbolic: boolean): ScaledTerms =>
  (coefficient, m) => {
    const [k, isCosine] = [Math.floor(m / 2), m % 2 === 1];
    if (k === 0) return { products: [[rounded(scaledOf(startOf(at(a, 0), hyperbolic, isCosine)), SINE_COSINE_ROUNDING)]], divisors: [] };
    const sign = isCosine && !hyperbolic ? -1 : 1;
    const partner = isCosine ? 0 : 1;
    return { products: indices(k).map((i) => [exact(sign * (i + 1)), exactAt(a, i + 1), coefficient(2 * (k - i - 1) + partner)]), divisors: [k] };
  };

function startOf(a0: number, hyperbolic: boolean, isCosine: boolean): number {
  if (hyperbolic) return isCosine ? Math.cosh(a0) : Math.sinh(a0);
  return isCosine ? Math.cos(a0) : Math.sin(a0);
}

function plainSineCosine(a: Series, hyperbolic: boolean): SineCosine {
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

/** The series whose derivative is a′·f and whose value at x0 is `start`: c_k = (1/k) Σ_{j=1}^{k} j a_j f_{k−j}. Formed
 *  as the integral of a′ times f, whose (k+1)·a_{k+1} can pass the largest double though c_k, k times smaller, does
 *  not; a coefficient lost so is taken from the scaled route of that sum. The last of f is never read. */
export function integratedProduct(start: number, a: Series, factor: Series): Series {
  const plain = integratedSeries(start, multiplySeries(derivedSeries(a), factor));
  if (![start, ...a, ...factor.slice(0, -1)].every(Number.isFinite)) return plain;
  return rangeKeptRecurrence(plain, (_, k) =>
    k === 0
      ? { products: [[exact(start)]], divisors: [] }
      : { products: indices(k).map((i) => [exact(i + 1), exactAt(a, i + 1), exactAt(factor, k - i - 1)]), divisors: [k] },
  );
}

/** a′ as a series: d_k = (k+1) a_{k+1}, the last coefficient 0. */
export const derivedSeries = (a: Series): Series => a.map((_, k) => (k + 1) * at(a, k + 1));
