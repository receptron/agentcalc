/**
 * TAYLOR's rational arithmetic (+, −, ·, /, whole powers) kept from underflow. The plain recurrences take every
 * coefficient they read as exact, so a coefficient or term below the normal doubles keeps 0 or a subnormal with few
 * digits, and a later division or large factor lifts that loss: x·x at 1E−200 keeps 0 for its constant 1E−400, and x·x/x
 * answered 0, 2, −1E200. Where the plain recurrence read such a value, the coefficient is worked again on bounded series
 * (rangeKeptRecurrence's scaled value with an error bound, which neither underflows nor overflows) and rounded once,
 * unless the bound cannot show the plain value off by more than the limit: that one keeps its rounding. Pure.
 */

import { scaledOf, scaledSum, type Piece } from "./exact-residual-math";
import { boundedStep, exact, withinLimit, type Bounded } from "./rangeKeptRecurrence";
import { plainValue } from "./scaledNumber";
import { constantSeries, lostBitsBelowNormal, multiplySeries, powerStepSum, type Series } from "./taylor-series-math";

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
// A normal plain coefficient is replaced only where the bound shows it farther than this, relatively, from the truth.
const PLAIN_KEPT_LIMIT = 2 ** -40;
// The reciprocal's bound is worked in rounded arithmetic; this keeps it above what it bounds.
const BOUND_MARGIN = 1 + 2 ** -30;

const ZERO: Bounded = exact(0);
const indices = (length: number): number[] => Array.from({ length }, (_, k) => k);
const at = (series: BoundedSeries, k: number): Bounded => series[k] ?? ZERO;
const plainAt = (series: Series, k: number): number => series[k] ?? 0;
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

/** Whether every value a bound allows is at most half the smallest subnormal, so rounds to 0 (a tie to the even 0). */
function roundsToZero({ value, uncertainty }: Bounded): boolean {
  const beyondHalf = scaledSum([
    [Math.abs(value.mantissa), value.exponent],
    [uncertainty.mantissa, uncertainty.exponent],
    [-1, HALF_SMALLEST_POWER],
  ]);
  return beyondHalf.mantissa <= 0;
}

/** Whether a coefficient answered from the bounded route may be taken as the plain route takes it: a normal double, or
 *  the bounded value itself, known exactly. A 0 or subnormal rounded from a bound is not: a factor can lift its loss. */
const isExactlyKept = (value: number, bounded: Bounded): boolean =>
  Math.abs(value) >= SMALLEST_NORMAL || (bounded.uncertainty.mantissa === 0 && value === plainValue(bounded.value));

/** A coefficient rounded once where the route vouches for it: within the limit of itself, or bounded within half the
 *  smallest subnormal of 0 (answered 0); null otherwise. */
function vouched(coefficient: Bounded): number | null {
  if ((coefficient.value.mantissa === 0 && coefficient.uncertainty.mantissa === 0) || withinLimit(coefficient)) return plainValue(coefficient.value);
  return roundsToZero(coefficient) ? 0 : null;
}

/** Whether the bound shows the plain coefficient off: farther from every value it allows than the limit of itself, or,
 *  below the normal doubles, than half a step of their grid, which a correct rounding stays within. */
function plainShownOff(plainCoefficient: number, { value, uncertainty }: Bounded): boolean {
  if (!Number.isFinite(plainCoefficient)) return true;
  const offset = scaledSum([
    [plainCoefficient, 0],
    [-value.mantissa, value.exponent],
  ]);
  const tolerance: Piece = Math.abs(plainCoefficient) >= SMALLEST_NORMAL ? [PLAIN_KEPT_LIMIT * Math.abs(plainCoefficient), 0] : [1, HALF_SMALLEST_POWER];
  const margin = scaledSum([
    [Math.abs(offset.mantissa), offset.exponent],
    [-uncertainty.mantissa, uncertainty.exponent],
    [-tolerance[0], tolerance[1]],
  ]);
  return margin.mantissa > 0;
}

/** A tainted coefficient's answer: #NUM! (null) where the bound cannot vouch, the bound rounded once where it shows the
 *  plain coefficient off, and the plain one otherwise. */
function taintedAnswer(plainCoefficient: number, bounded: Bounded): number | null {
  const rounded = vouched(bounded);
  if (rounded === null) return null;
  return plainShownOff(plainCoefficient, bounded) ? rounded : plainCoefficient;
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
 *  with it, each untainted one carried as its plain value. */
function carriedRecurrence(plain: Series, tainted: readonly boolean[], step: Step): { series: BoundedSeries; tainted: boolean[] } {
  return plain.reduce<{ series: BoundedSeries; tainted: boolean[] }>(
    (carried, value, k) => {
      const bounded = step(carried.series, k);
      const lost = tainted[k] === true || carried.tainted[k - 1] === true;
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

/** The answer and view from per-coefficient taint and bounded values: an untainted coefficient is the plain one, carried
 *  as exact where it is read exactly and as its bound otherwise; a tainted one is `taintedAnswer`. */
function keptFrom(plain: Series, tainted: readonly boolean[], bounded: () => BoundedSeries, readExactly: readonly boolean[] = []): RangeKept {
  const exactly = (k: number): boolean => tainted[k] !== true && readExactly[k] !== false;
  const answer = plain.map((value, k) => (tainted[k] === true ? taintedAnswer(value, at(bounded(), k)) : value));
  if (!answer.every((value): value is number => value !== null && Number.isFinite(value))) return { answer: null, view: plainView(plain) };
  const trusted = answer.map((value, k) => exactly(k) || (tainted[k] === true && isExactlyKept(value, at(bounded(), k))));
  const carried = (): BoundedSeries => plain.map((value, k) => (exactly(k) ? exact(value) : at(bounded(), k)));
  return { answer, view: { plain: answer, trusted, bounds: carried } };
}

/** A thunk working its series once, on first call. */
function once(work: () => BoundedSeries): () => BoundedSeries {
  const memory: BoundedSeries[] = [];
  return () => {
    if (memory.length === 0) memory.push(work());
    return memory[0] ?? [];
  };
}

function boundedOperation(operator: RationalOperator, plain: Series, operands: readonly SeriesView[], tainted: readonly boolean[]): RangeKept {
  const [a, b] = [operands[0]?.bounds() ?? [], operands[1]?.bounds() ?? []];
  if (operator !== "/") {
    const bounded = operator === "*" ? boundedProduct(a, b) : boundedSum(a, b, operator === "+" ? 1 : -1);
    return keptFrom(plain, tainted, () => bounded);
  }
  const step = quotientStep(a, b);
  if (step === null) return { answer: null, view: plainView(plain) };
  const quotient = carriedRecurrence(plain, tainted, step);
  return keptFrom(plain, quotient.tainted, () => quotient.series);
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

/** Per coefficient of base^n from a nonzero start, whether it is read exactly: a nonzero one, or a 0 that is the plain
 *  route's own cancellation, past p₀ (a nonzero a₀^n), where its step formed every product without losing bits below
 *  the normal doubles, summed them to exactly 0 and read only earlier coefficients themselves read exactly. */
function exactlyReadPower(base: Series, power: Series, n: number): boolean[] {
  return power.reduce<boolean[]>((read, value, k) => {
    const readEarlier = (): boolean => indices(k).every((i) => plainAt(base, i + 1) === 0 || read[k - i - 1] === true);
    const cancelled = (): boolean => k > 0 && !lostBitsBelowNormal(base, power, k, n) && powerStepSum(base, power, k, n) === 0 && readEarlier();
    return [...read, value !== 0 || cancelled()];
  }, []);
}

/** base^n for a whole n kept from underflow, read as a recurrence over every base coefficient up to its own and its own
 *  earlier coefficients. A coefficient is lost, with every later one, where a base coefficient up to it is not trusted,
 *  where it is below the normal doubles, or (from a start of 0) where a product of the repeated squaring was; it is
 *  then answered from the bounded power. From a nonzero start, a 0 that is not the plain route's own cancellation
 *  stands for a value the doubles cannot hold: it is answered as 0 and read through its bound. Every other coefficient
 *  is the plain one, read exactly. */
export function rangeKeptPower(plain: Series, base: SeriesView, n: number): RangeKept {
  const intact = plain.map((_, k) => base.trusted[k] !== false);
  const fromZero = plainAt(base.plain, 0) === 0;
  const squaring = fromZero ? squaringLosses(base.plain, n).lost : [];
  const lostHere = taintedAt(
    true,
    intact,
    plain.map((value, k) => isBelowNormal(value) || squaring[k] === true),
  );
  const tainted = lostHere.map((_, k) => lostUpTo(lostHere, k));
  const exactlyRead = fromZero ? [] : exactlyReadPower(base.plain, plain, n);
  const readExactly = plain.map((_, k) => fromZero || tainted[k] === true || exactlyRead[k] === true);
  if (!tainted.includes(true) && !readExactly.includes(false)) return { answer: plain, view: plainView(plain) };
  return keptFrom(
    plain,
    tainted,
    once(() => boundedWholePower(base.bounds(), n)),
    readExactly,
  );
}
