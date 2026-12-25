/**
 * TAYLOR's rational arithmetic (+, −, ·, /, whole powers) kept from underflow. The plain recurrences take every
 * coefficient they read as exact, so a coefficient or term below the normal doubles keeps 0 or a subnormal with few
 * digits, and a later division or large factor lifts that loss: x·x at 1E−200 keeps 0 for its constant 1E−400, and x·x/x
 * answered 0, 2, −1E200. Where the plain recurrence read such a value, the coefficient is worked again on bounded series
 * (rangeKeptRecurrence's scaled value with an error bound, which neither underflows nor overflows) and rounded once. Pure.
 */

import { scaledOf, scaledSum, type Piece } from "./exact-residual-math";
import { boundedStep, exact, withinLimit, type Bounded } from "./rangeKeptRecurrence";
import { plainValue, type ScaledNumber } from "./scaledNumber";
import { constantSeries, multiplySeries, type Series } from "./taylor-series-math";

export type BoundedSeries = readonly Bounded[];

/** What a consumer reads of a node: its answered coefficients, which of them it may take as the plain route takes them,
 *  and its bounded series, worked only when asked for. */
export interface SeriesView {
  plain: Series;
  trusted: readonly boolean[];
  bounds: () => BoundedSeries;
}

/** An operation's answer (null for #NUM!) and what consumers read of it. */
export interface RangeKept {
  answer: Series | null;
  view: SeriesView;
}

export type RationalOperator = "+" | "-" | "*" | "/";

type Step = (series: BoundedSeries, k: number) => Bounded;

const SMALLEST_NORMAL = 2 ** -1022;
// Below half the smallest subnormal a value rounds to 0, whatever its bound within it.
const HALF_SMALLEST_POWER = -1075;
const ROUNDING = Number.EPSILON;
// The reciprocal's bound is worked in rounded arithmetic; this keeps it above what it bounds.
const BOUND_MARGIN = 1 + 2 ** -30;

const ZERO: Bounded = exact(0);
const indices = (length: number): number[] => Array.from({ length }, (_, k) => k);
const at = (series: BoundedSeries, k: number): Bounded => series[k] ?? ZERO;
const plainAt = (series: Series, k: number): number => series[k] ?? 0;
const log2Of = ({ mantissa, exponent }: ScaledNumber): number => Math.log2(Math.abs(mantissa)) + exponent;
const negated = ({ value, uncertainty }: Bounded): Bounded => ({ value: { mantissa: -value.mantissa, exponent: value.exponent }, uncertainty });
const isBelowNormal = (value: number): boolean => value !== 0 && Math.abs(value) < SMALLEST_NORMAL;
// A product of two nonzero doubles below the normal doubles kept 0 or few digits in the plain recurrence.
const termUnderflows = (u: number, v: number): boolean => u !== 0 && v !== 0 && Math.abs(u * v) < SMALLEST_NORMAL;
const termsUnderflow = (u: Series, v: Series, k: number): boolean => indices(k + 1).some((j) => termUnderflows(plainAt(u, j), plainAt(v, k - j)));
const earlierTermUnderflows = (factor: Series, own: Series, k: number): boolean =>
  indices(k).some((i) => termUnderflows(plainAt(factor, i + 1), plainAt(own, k - i - 1)));
const lostUpTo = (lost: readonly boolean[], k: number): boolean => lost.slice(0, k + 1).includes(true);

/** The series of plain coefficients taken as exact, as the plain recurrences take them. */
export const exactSeries = (series: Series): BoundedSeries => series.map(exact);

export const negatedSeries = (series: BoundedSeries): BoundedSeries => series.map(negated);

/** A node no rational operation forms: its coefficients trusted and taken as exact. */
export const plainView = (plain: Series): SeriesView => ({ plain, trusted: plain.map(() => true), bounds: () => exactSeries(plain) });

const boundedSum = (a: BoundedSeries, b: BoundedSeries, sign: number): BoundedSeries =>
  a.map((ak, k) => boundedStep({ products: [[ak], [sign > 0 ? at(b, k) : negated(at(b, k))]], divisors: [] }));

const boundedProduct = (a: BoundedSeries, b: BoundedSeries): BoundedSeries =>
  a.map((_, k) => boundedStep({ products: indices(k + 1).map((j) => [at(a, j), at(b, k - j)]), divisors: [] }));

/** a^n for a whole n by repeated squaring. */
export function boundedWholePower(a: BoundedSeries, n: number): BoundedSeries {
  if (n === 0) return a.map((_, k) => (k === 0 ? exact(1) : ZERO));
  const half = boundedWholePower(a, Math.floor(n / 2));
  const square = boundedProduct(half, half);
  return n % 2 === 0 ? square : boundedProduct(square, a);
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

/** Whether `plain` lies within `bounded`'s bound of its value. */
function isWithinBound(plain: number, bounded: Bounded): boolean {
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

/** Whether a bound lies wholly below the normal doubles. */
function liesBelowNormal({ value, uncertainty }: Bounded): boolean {
  const largest = scaledSum([
    [Math.abs(value.mantissa), value.exponent],
    [uncertainty.mantissa, uncertainty.exponent],
  ]);
  return Number.isFinite(largest.mantissa) && (largest.mantissa === 0 || log2Of(largest) < Math.log2(SMALLEST_NORMAL));
}

/** Whether a plain 0 or subnormal lies outside a bound below the normal doubles: the step that formed it underflowed
 *  whole. A bound reaching the normal doubles makes it an ordinary cancellation, which keeps its plain rounding. */
const underflowedWhole = (plain: number, bounded: Bounded): boolean =>
  (plain === 0 || isBelowNormal(plain)) && !isWithinBound(plain, bounded) && liesBelowNormal(bounded);

/** Whether a coefficient answered from the bounded route may be taken as the plain route takes it: a normal double, or
 *  the bounded value itself, known exactly. A 0 or subnormal rounded from a bound is not: a factor can lift its loss. */
const isExactlyKept = (value: number, bounded: Bounded): boolean =>
  Math.abs(value) >= SMALLEST_NORMAL || (bounded.uncertainty.mantissa === 0 && value === plainValue(bounded.value));

/** A coefficient rounded once where the route vouches for it: within the limit of itself, or bounded within half the
 *  smallest subnormal of 0 (answered 0); null otherwise. */
function vouched(coefficient: Bounded): number | null {
  if ((coefficient.value.mantissa === 0 && coefficient.uncertainty.mantissa === 0) || withinLimit(coefficient)) return plainValue(coefficient.value);
  const largest = scaledSum([
    [Math.abs(coefficient.value.mantissa), coefficient.value.exponent],
    [coefficient.uncertainty.mantissa, coefficient.uncertainty.exponent],
  ]);
  return Number.isFinite(largest.mantissa) && log2Of(largest) < HALF_SMALLEST_POWER ? 0 : null;
}

/** a_k − Σ_{j≥1} b_j q_{k−j}, summed in divideSeries's order. */
const plainNumerator = (a: Series, b: Series, q: Series, k: number): number =>
  plainAt(a, k) - indices(k).reduce((total, i) => total + plainAt(b, i + 1) * plainAt(q, k - i - 1), 0);

/** Per coefficient, whether the plain recurrence formed a term below the normal doubles for it, or (a quotient) answered
 *  one there, divided a nonzero numerator to 0 or read one of its own coefficients there. */
function plainLossAt(operator: RationalOperator, [a, b]: readonly Series[], answer: Series): boolean[] {
  const [left, right] = [a ?? [], b ?? []];
  if (operator === "+" || operator === "-") return answer.map(() => false);
  if (operator === "*") return answer.map((_, k) => termsUnderflow(left, right, k));
  const lostWhole = (qk: number, k: number): boolean => isBelowNormal(qk) || (qk === 0 && plainNumerator(left, right, answer, k) !== 0);
  return answer.map((qk, k) => lostWhole(qk, k) || earlierTermUnderflows(right, answer, k));
}

/** Per coefficient, whether the plain recurrence read an operand coefficient not trusted or lost a term for it: a sum
 *  reads its own index, a product, quotient or power every index up to it. A quotient's or power's reading of its own
 *  earlier coefficients is carriedRecurrence's. */
const taintedAt = (readsEarlier: boolean, intact: readonly boolean[], lost: readonly boolean[]): boolean[] =>
  intact.map((_, k) => (readsEarlier ? intact.slice(0, k + 1).includes(false) : intact[k] === false) || lost[k] === true);

/** A recurrence reading its own earlier coefficients, worked on bounds: each tainted step bounded and every later one
 *  with it, each untainted one carried as its plain value, and a plain 0 or subnormal its bound excludes tainted. */
function carriedRecurrence(plain: Series, tainted: readonly boolean[], step: Step): { series: BoundedSeries; tainted: boolean[] } {
  return plain.reduce<{ series: BoundedSeries; tainted: boolean[] }>(
    (carried, value, k) => {
      const bounded = step(carried.series, k);
      const lost = tainted[k] === true || carried.tainted[k - 1] === true || underflowedWhole(value, bounded);
      return { series: [...carried.series, lost ? bounded : exact(value)], tainted: [...carried.tainted, lost] };
    },
    { series: [], tainted: [] },
  );
}

/** a/b's bounded steps, q_k = (a_k − Σ_{j≥1} b_j q_{k−j}) · (1/b₀), or null where b₀'s bound reaches 0. */
function quotientStep(a: BoundedSeries, b: BoundedSeries): Step | null {
  const inverse = reciprocal(at(b, 0));
  if (inverse === null) return null;
  return (series, k) =>
    boundedStep({ products: [[at(a, k), inverse], ...indices(k).map((i) => [negated(at(b, i + 1)), at(series, k - i - 1), inverse])], divisors: [] });
}

/** The answer and view from per-coefficient taint and bounded values: an untainted coefficient is the plain one and is
 *  carried as exact; a tainted one is the bounded one rounded once where vouched for, else the answer is #NUM!. */
function keptFrom(plain: Series, tainted: readonly boolean[], bounded: BoundedSeries): RangeKept {
  const carried = plain.map((value, k) => (tainted[k] === true ? at(bounded, k) : exact(value)));
  const answer = plain.map((value, k) => (tainted[k] === true ? vouched(at(carried, k)) : value));
  if (!answer.every((value): value is number => value !== null && Number.isFinite(value))) return { answer: null, view: plainView(plain) };
  const trusted = answer.map((value, k) => tainted[k] !== true || isExactlyKept(value, at(carried, k)));
  return { answer, view: { plain: answer, trusted, bounds: () => carried } };
}

function boundedOperation(operator: RationalOperator, plain: Series, operands: readonly SeriesView[], tainted: readonly boolean[]): RangeKept {
  const [a, b] = [operands[0]?.bounds() ?? [], operands[1]?.bounds() ?? []];
  if (operator !== "/") return keptFrom(plain, tainted, operator === "*" ? boundedProduct(a, b) : boundedSum(a, b, operator === "+" ? 1 : -1));
  const step = quotientStep(a, b);
  if (step === null) return { answer: null, view: plainView(plain) };
  const quotient = carriedRecurrence(plain, tainted, step);
  return keptFrom(plain, quotient.tainted, quotient.series);
}

/** +, −, · or / kept from underflow: the plain answer where no coefficient read a value lost to underflow, otherwise
 *  each such coefficient bounded. */
export function rangeKeptOperation(operator: RationalOperator, plain: Series, operands: readonly SeriesView[]): RangeKept {
  const intact = plain.map((_, k) => operands.every(({ trusted }) => trusted[k] !== false));
  const plainOperands = operands.map((operand) => operand.plain);
  const tainted = taintedAt(operator === "*" || operator === "/", intact, plainLossAt(operator, plainOperands, plain));
  return tainted.includes(true) ? boundedOperation(operator, plain, operands, tainted) : { answer: plain, view: plainView(plain) };
}

interface PlainPower {
  series: Series;
  lost: readonly boolean[];
}

/** u·v as multiplySeries forms it, with per coefficient whether a factor up to it or a product it formed was lost. */
function productLosses(u: PlainPower, v: PlainPower): PlainPower {
  const series = multiplySeries(u.series, v.series);
  return { series, lost: series.map((_, k) => lostUpTo(u.lost, k) || lostUpTo(v.lost, k) || termsUnderflow(u.series, v.series, k)) };
}

/** base^n as powerSeries forms it from a start of 0, by repeated squaring, with the losses of every product on the way. */
function squaringLosses(base: Series, n: number): PlainPower {
  if (n === 0) return { series: constantSeries(1, base.length), lost: base.map(() => false) };
  const half = squaringLosses(base, Math.floor(n / 2));
  const squared = productLosses(half, half);
  return n % 2 === 0 ? squared : productLosses(squared, { series: base, lost: base.map(() => false) });
}

/** Whether p_k of base^n, for a base starting off 0, is 0 by its form: past n times the base's highest nonzero index
 *  (the power of a polynomial), or, past p₀, every term base_j·p_{k−j} of its step 0. */
function isStructuralZero(base: Series, power: Series, n: number, k: number): boolean {
  const highest = base.reduce((last, value, j) => (value === 0 ? last : j), 0);
  return k > n * highest || (k > 0 && indices(k).every((i) => plainAt(base, i + 1) === 0 || plainAt(power, k - i - 1) === 0));
}

/** base^n for a whole n kept from underflow, read as a recurrence over every base coefficient up to its own and its own
 *  earlier coefficients. From a start of 0 a coefficient is lost where a product of the repeated squaring was; from any
 *  other start powerSeries takes the exact route past a lost product, so only a subnormal, or a 0 but by its form whose
 *  bound shows an underflow, was. The plain answer where nothing is lost and every base coefficient is trusted;
 *  otherwise each coefficient is checked on the bounded power. */
export function rangeKeptPower(plain: Series, base: SeriesView, n: number): RangeKept {
  const intact = plain.map((_, k) => base.trusted[k] !== false);
  const fromZero = plainAt(base.plain, 0) === 0;
  const squaring = fromZero ? squaringLosses(base.plain, n).lost : [];
  const lost = plain.map((value, k) => isBelowNormal(value) || squaring[k] === true);
  const tainted = taintedAt(true, intact, lost);
  const zerosByForm = fromZero || plain.every((value, k) => value !== 0 || isStructuralZero(base.plain, plain, n, k));
  if (!tainted.includes(true) && zerosByForm) return { answer: plain, view: plainView(plain) };
  const bounded = boundedWholePower(base.bounds(), n);
  return keptFrom(plain, carriedRecurrence(plain, tainted, (_, k) => at(bounded, k)).tainted, bounded);
}
