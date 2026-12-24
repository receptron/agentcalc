/**
 * TAYLOR's rational arithmetic (+, −, ·, /, whole powers) on bounded series: each coefficient a scaled value with a bound
 * on its error (rangeKeptRecurrence's Bounded), so no step underflows or overflows. The walk keeps the plain series as
 * its answer wherever no coefficient it reads, and no term it forms, is below the normal doubles; elsewhere it answers
 * this route's coefficients rounded once, where the route vouches for them, since the plain one took a value lost to
 * underflow as exact: x·x at 1E−200 keeps 0 for its constant 1E−400, and x·x/x then answered 0, 2, −1E200. Pure.
 */

import { scaledOf, scaledSum, type Piece } from "./exact-residual-math";
import { boundedStep, exact, withinLimit, type Bounded } from "./rangeKeptRecurrence";
import { plainValue, type ScaledNumber } from "./scaledNumber";
import type { Series } from "./taylor-series-math";

export type BoundedSeries = readonly Bounded[];

/** A bounded result and, per coefficient, whether the plain recurrence read an operand coefficient not trusted or formed
 *  a term below the normal doubles for it. */
interface BoundedResult {
  series: BoundedSeries;
  tainted: readonly boolean[];
}

/** An operation's answer (null for #NUM!), the bounded series its consumers read, and which answered coefficients they
 *  may take as the plain route takes them. */
export interface RangeKept {
  answer: Series | null;
  bounds: BoundedSeries;
  trusted: readonly boolean[];
}

export type RationalOperator = "+" | "-" | "*" | "/";

const SMALLEST_NORMAL_POWER = -1022;
// A term this close above the normal doubles may still round below them in the plain route, whose values carry roundings.
const TERM_MARGIN_POWER = 1;
// Below half the smallest subnormal a value rounds to 0, whatever its bound within it.
const HALF_SMALLEST_POWER = -1075;
const ROUNDING = Number.EPSILON;
// The reciprocal's bound is worked in rounded arithmetic; this keeps it above what it bounds.
const BOUND_MARGIN = 1 + 2 ** -30;

const ZERO: Bounded = exact(0);
const indices = (length: number): number[] => Array.from({ length }, (_, k) => k);
const at = (series: BoundedSeries, k: number): Bounded => series[k] ?? ZERO;
const isZero = ({ value, uncertainty }: Bounded): boolean => value.mantissa === 0 && uncertainty.mantissa === 0;
const log2Of = ({ mantissa, exponent }: ScaledNumber): number => Math.log2(Math.abs(mantissa)) + exponent;
const negated = ({ value, uncertainty }: Bounded): Bounded => ({ value: { mantissa: -value.mantissa, exponent: value.exponent }, uncertainty });

/** Whether a nonzero product of these values lies below the normal doubles, or near enough to round there. */
const productUnderflows = (factors: readonly Bounded[]): boolean =>
  factors.every((factor) => factor.value.mantissa !== 0) &&
  factors.reduce((total, factor) => total + log2Of(factor.value), 0) < SMALLEST_NORMAL_POWER + TERM_MARGIN_POWER;

/** Whether a nonzero value lies below the normal doubles, or near enough to round there. */
const isBelowNormal = ({ value }: Bounded): boolean => value.mantissa !== 0 && log2Of(value) < SMALLEST_NORMAL_POWER + TERM_MARGIN_POWER;

/** The series of plain coefficients taken as exact, as the plain recurrences take them. */
export const exactSeries = (series: Series): BoundedSeries => series.map(exact);

export const negatedSeries = (series: BoundedSeries): BoundedSeries => series.map(negated);

function boundedSum(a: BoundedSeries, b: BoundedSeries, sign: number, intact: readonly boolean[]): BoundedResult {
  const signed = sign > 0 ? b : b.map(negated);
  return { series: a.map((ak, k) => boundedStep({ products: [[ak], [at(signed, k)]], divisors: [] })), tainted: intact.map((trusted) => !trusted) };
}

/** The Cauchy product: coefficient k reads every operand coefficient up to k. */
function boundedProduct(a: BoundedSeries, b: BoundedSeries, intact: readonly boolean[]): BoundedResult {
  const pairs = (k: number): Bounded[][] => indices(k + 1).map((j) => [at(a, j), at(b, k - j)]);
  return {
    series: a.map((_, k) => boundedStep({ products: pairs(k), divisors: [] })),
    tainted: a.map((_, k) => intact.slice(0, k + 1).includes(false) || pairs(k).some(productUnderflows)),
  };
}

/** 1/b within its bound, or null where b's bound reaches 0: |1/b − 1/b̃| ≤ δ/(|b|(|b| − δ)), plus the rounding. */
function reciprocal({ value, uncertainty }: Bounded): Bounded | null {
  const remainder = scaledSum([
    [Math.abs(value.mantissa), value.exponent],
    [-uncertainty.mantissa, uncertainty.exponent],
  ]);
  if (value.mantissa === 0 || !(remainder.mantissa > 0)) return null;
  const inverse = scaledOf(1 / value.mantissa, -value.exponent);
  const spreadMantissa = (BOUND_MARGIN * uncertainty.mantissa) / (Math.abs(value.mantissa) * remainder.mantissa);
  const pieces: Piece[] = [
    [spreadMantissa, uncertainty.exponent - value.exponent - remainder.exponent],
    [BOUND_MARGIN * ROUNDING * Math.abs(inverse.mantissa), inverse.exponent],
  ];
  return { value: inverse, uncertainty: scaledSum(pieces) };
}

/** a/b: q_k = (a_k − Σ_{j≥1} b_j q_{k−j}) · (1/b₀), or null where b₀'s bound reaches 0. Coefficient k reads every operand
 *  coefficient up to k and every earlier quotient coefficient, so once one is tainted the rest are; until then each is
 *  carried as its plain value, as the plain recurrence reads it. A term b_j q_{k−j}, or a q_k, below the normal doubles
 *  is one the plain recurrence rounded there and read on. */
function boundedQuotient(a: BoundedSeries, b: BoundedSeries, intact: readonly boolean[], plain: Series): BoundedResult | null {
  const inverse = reciprocal(at(b, 0));
  if (inverse === null) return null;
  return a.reduce<BoundedResult>(
    ({ series, tainted }, ak, k) => {
      const later = indices(k).map((i) => [negated(at(b, i + 1)), at(series, k - i - 1), inverse]);
      const qk = boundedStep({ products: [[ak, inverse], ...later], divisors: [] });
      const lost = later.some((factors) => productUnderflows(factors.slice(0, 2))) || isBelowNormal(qk);
      const taintedHere = tainted[k - 1] === true || intact.slice(0, k + 1).includes(false) || lost;
      return { series: [...series, taintedHere ? qk : exact(plain[k] ?? 0)], tainted: [...tainted, taintedHere] };
    },
    { series: [], tainted: [] },
  );
}

/** a^n for a whole n by repeated squaring: the plain power answers its own coefficients, so only the bounds are needed. */
export function boundedWholePower(a: BoundedSeries, n: number): BoundedSeries {
  if (n === 0) return a.map((_, k) => (k === 0 ? exact(1) : ZERO));
  const half = boundedWholePower(a, Math.floor(n / 2));
  const square = boundedProduct(half, half, []).series;
  return n % 2 === 0 ? square : boundedProduct(square, a, []).series;
}

/** Whether a coefficient may be taken as the plain route takes it: a normal double, or one its bounded value allows. A 0
 *  or a value below the normal doubles outside that bound has lost its value to underflow. */
export function isIntact(plain: number, bounded: Bounded): boolean {
  if (Math.abs(plain) >= 2 ** SMALLEST_NORMAL_POWER) return true;
  const miss = scaledSum([
    [plain, 0],
    [-bounded.value.mantissa, bounded.value.exponent],
  ]);
  const beyond = scaledSum([
    [Math.abs(miss.mantissa), miss.exponent],
    [-bounded.uncertainty.mantissa, bounded.uncertainty.exponent],
  ]);
  return beyond.mantissa <= 0;
}

/** A coefficient rounded once where the route vouches for it: within the limit of itself, or bounded within half the
 *  smallest subnormal of 0 (answered 0); null otherwise. */
function vouched(coefficient: Bounded): number | null {
  if (isZero(coefficient) || withinLimit(coefficient)) return plainValue(coefficient.value);
  const largest = scaledSum([
    [Math.abs(coefficient.value.mantissa), coefficient.value.exponent],
    [coefficient.uncertainty.mantissa, coefficient.uncertainty.exponent],
  ]);
  return Number.isFinite(largest.mantissa) && log2Of(largest) < HALF_SMALLEST_POWER ? 0 : null;
}

function boundedResult(operator: RationalOperator, a: BoundedSeries, b: BoundedSeries, intact: readonly boolean[], plain: Series): BoundedResult | null {
  if (operator === "+" || operator === "-") return boundedSum(a, b, operator === "+" ? 1 : -1, intact);
  return operator === "*" ? boundedProduct(a, b, intact) : boundedQuotient(a, b, intact, plain);
}

/** Each coefficient the plain recurrence formed from trusted operand coefficients without a lost term is kept as it is,
 *  carried as exact and trusted in turn, as the plain recurrences take any coefficient they are given; any other is the
 *  bounded one rounded once where the route vouches for it, trusted where that is intact, else the answer is #NUM!. */
export function rangeKeptOperation(
  operator: RationalOperator,
  plain: Series,
  operandTrust: readonly (readonly boolean[])[],
  bounds: readonly BoundedSeries[],
): RangeKept {
  const intact = plain.map((_, k) => operandTrust.every((trusted) => trusted[k] !== false));
  const result = boundedResult(operator, bounds[0] ?? [], bounds[1] ?? [], intact, plain);
  if (result === null) return { answer: intact.includes(false) ? null : plain, bounds: exactSeries(plain), trusted: plain.map(() => true) };
  const { tainted } = result;
  const carried = plain.map((value, k) => (tainted[k] === true ? at(result.series, k) : exact(value)));
  const answer = plain.map((value, k) => (tainted[k] === true ? vouched(at(carried, k)) : value));
  if (!answer.every((value): value is number => value !== null && Number.isFinite(value))) return { answer: null, bounds: carried, trusted: [] };
  return { answer, bounds: carried, trusted: answer.map((value, k) => tainted[k] !== true || isIntact(value, at(carried, k))) };
}
