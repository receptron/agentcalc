/**
 * TAYLOR's rational arithmetic (+, −, ·, /, whole powers) kept from underflow. The plain recurrences take every
 * coefficient they read as exact, so a coefficient or term below the normal doubles keeps 0 or a subnormal with few
 * digits, and a later division or large factor lifts that loss: x·x at 1E−200 keeps 0 for its constant 1E−400, and x·x/x
 * answered 0, 2, −1E200. Where the plain recurrence read such a value, the coefficient is worked again on bounded series
 * (rangeKeptRecurrence's scaled value with an error bound, which neither underflows nor overflows). The plain value
 * stands where that bound vouches for it, and the answer is #NUM! otherwise: no value is replaced, so every consumer
 * reads the plain value or the error. Pure.
 */

import { scaledOf, scaledSum, type Piece } from "./exact-residual-math";
import { boundedStep, boundKeepsPlain, exact, isSupportedFactor, reachBeyond, UNBOUNDED, type Bounded } from "./rangeKeptRecurrence";
import { plainValue } from "./scaledNumber";
import { finestBinaryPlace } from "./doubleBits";
import {
  constantSeries,
  inexactQuotientBelowNormal,
  lostBitsBelowNormal,
  multiplySeries,
  powerStepSumOverNonzero,
  shiftedWeight,
  smallestMagnitude,
  type Series,
} from "./taylor-series-math";

export type BoundedSeries = readonly Bounded[];

/** What a consumer reads of a node: its answered coefficients, which of them it may take as the plain route takes them,
 *  and its bounded series, worked only when asked for. `trusted` is #618's reading, which chooses the steps a consumer
 *  bounds and the bounds it carries; `vouched` (`trusted` where absent) chooses the steps it checks (#802). */
export interface SeriesView {
  plain: Series;
  trusted: readonly boolean[];
  vouched?: readonly boolean[];
  bounds: () => BoundedSeries;
}

/** An operation's answer (null for #NUM!), the answer a strict reader (a function, a comparison) reads, which is #618's
 *  and refuses whatever it refused, and what rational consumers read of it. */
export interface RangeKept {
  answer: Series | null;
  strictAnswer: Series | null;
  view: SeriesView;
}

export type RationalOperator = "+" | "-" | "*" | "/";

type Step = (series: BoundedSeries, k: number) => Bounded;

const SMALLEST_NORMAL_POWER = -1022;
const SMALLEST_NORMAL = 2 ** SMALLEST_NORMAL_POWER;
const ROUNDING = Number.EPSILON;
// A normal value is read as exact only where its bound holds it within this, relatively: its own rounding.
const TRUSTED_LIMIT = Number.EPSILON;
// The reciprocal's bound is worked in rounded arithmetic; this keeps it above what it bounds.
const BOUND_MARGIN = 1 + 2 ** -30;

const ZERO: Bounded = exact(0);
const indices = (length: number): number[] => Array.from({ length }, (_, k) => k);
const at = (series: BoundedSeries, k: number): Bounded => series[k] ?? ZERO;
const plainAt = (series: Series, k: number): number => series[k] ?? 0;
export const negated = ({ value, uncertainty }: Bounded): Bounded => ({ value: { mantissa: -value.mantissa, exponent: value.exponent }, uncertainty });
const isBelowNormal = (value: number): boolean => value !== 0 && Math.abs(value) < SMALLEST_NORMAL;
// A product of two nonzero doubles below the normal doubles kept 0 or few digits in the plain recurrence.
const termUnderflows = (u: number, v: number): boolean => u !== 0 && v !== 0 && Math.abs(u * v) < SMALLEST_NORMAL;
const termsUnderflow = (u: Series, v: Series, k: number): boolean => indices(k + 1).some((j) => termUnderflows(plainAt(u, j), plainAt(v, k - j)));
const earlierTermUnderflows = (factor: Series, own: Series, k: number): boolean =>
  indices(k).some((i) => termUnderflows(plainAt(factor, i + 1), plainAt(own, k - i - 1)));
/** Per index, whether any flag up to it is set. */
function anyUpTo(flags: readonly boolean[]): boolean[] {
  const seen = { any: false };
  return flags.map((flag) => {
    seen.any ||= flag;
    return seen.any;
  });
}
// Every product of a nonzero coefficient of each is at least the product of their smallest, so normal where that is.
const productsStayNormal = (u: Series, v: Series): boolean => smallestMagnitude(u) * smallestMagnitude(v) >= SMALLEST_NORMAL;

/** The series of plain coefficients taken as exact, as the plain recurrences take them. */
export const exactSeries = (series: Series): BoundedSeries => series.map(exact);

export const negatedSeries = (series: BoundedSeries): BoundedSeries => series.map(negated);

/** A node no rational operation forms: its coefficients trusted and taken as exact. */
export const plainView = (plain: Series): SeriesView => ({ plain, trusted: plain.map(() => true), bounds: () => exactSeries(plain) });

/** A refused node with no bound: nothing in it is trusted, and every later bound read through it is unbounded. */
const unboundedView = (plain: Series): SeriesView => ({ plain, trusted: plain.map(() => false), bounds: () => plain.map(() => UNBOUNDED) });

const vouchedOf = (view: SeriesView): readonly boolean[] => view.vouched ?? view.trusted;
const unchanged = (plain: Series): RangeKept => ({ answer: plain, strictAnswer: plain, view: plainView(plain) });
export const unbounded = (plain: Series): RangeKept => ({ answer: null, strictAnswer: null, view: unboundedView(plain) });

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
export function reciprocal({ value, uncertainty }: Bounded): Bounded | null {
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

/** Whether a coefficient answered from the bounded route may be taken as the plain route takes it: a normal double that
 *  is its bound's rounded centre, the bound holding it within its own rounding, or the bounded value itself, known
 *  exactly. Any other is read through its bound: a product or power can lift what it lost. */
const isExactlyKept = (value: number, bounded: Bounded): boolean =>
  (Math.abs(value) >= SMALLEST_NORMAL && value === plainValue(bounded.value) && reachBeyond(value, bounded, 1, [TRUSTED_LIMIT * Math.abs(value), 0]) <= 0) ||
  (bounded.uncertainty.mantissa === 0 && value === plainValue(bounded.value));

/** a_k − Σ_{j≥1} b_j q_{k−j}, summed in divideSeries's order. */
const plainNumerator = (a: Series, b: Series, q: Series, k: number): number =>
  plainAt(a, k) - indices(k).reduce((total, i) => total + plainAt(b, i + 1) * plainAt(q, k - i - 1), 0);

/** Per coefficient, whether the plain recurrence formed a term below the normal doubles for it, or (a quotient) answered
 *  one there, divided a nonzero numerator to 0 or read one of its own coefficients there. */
function plainLossAt(operator: RationalOperator, [a, b]: readonly Series[], answer: Series): boolean[] {
  const [left, right] = [a ?? [], b ?? []];
  if (operator === "+" || operator === "-") return answer.map(() => false);
  if (operator === "*") return productsStayNormal(left, right) ? answer.map(() => false) : answer.map((_, k) => termsUnderflow(left, right, k));
  const lostWhole = (qk: number, k: number): boolean => isBelowNormal(qk) || (qk === 0 && plainNumerator(left, right, answer, k) !== 0);
  const termsStayNormal = productsStayNormal(right, answer);
  return answer.map((qk, k) => lostWhole(qk, k) || (!termsStayNormal && earlierTermUnderflows(right, answer, k)));
}

/** Per coefficient, whether the plain recurrence read an operand coefficient not trusted or lost a term for it: a sum
 *  reads its own index, a product or power every index up to it. A quotient's taint is rangeKeptQuotient's. */
const taintedAt = (readsEarlier: boolean, intact: readonly boolean[], lost: readonly boolean[]): boolean[] =>
  anyUpTo(intact.map((value) => !value)).map((brokenUpTo, k) => (readsEarlier ? brokenUpTo : intact[k] === false) || lost[k] === true);

interface Carried {
  series: BoundedSeries;
  tainted: boolean[];
}

/** Whether step k reads a loss through its own earlier coefficients, given those carried so far. */
type ReadsCarried = (carried: Carried, k: number) => boolean;

/** A recurrence reading its own earlier coefficients: each step tainted where `own` marks it or it reads a loss through
 *  `readsCarried`. A step `bounded` marks is worked on bounds, any other carried as its plain value. */
function carriedRecurrence(plain: Series, own: readonly boolean[], bounded: readonly boolean[], step: Step, readsCarried: ReadsCarried): Carried {
  return plain.reduce<Carried>(
    (carried, value, k) => {
      const lost = own[k] === true || readsCarried(carried, k);
      const series = [...carried.series, bounded[k] === true ? step(carried.series, k) : exact(value)];
      return { series, tainted: [...carried.tainted, lost] };
    },
    { series: [], tainted: [] },
  );
}

/** A coefficient a term reads: its plain value, whether it may carry a loss, and whether its bound is one a step can
 *  work with. */
export interface Read {
  value: number;
  lost: boolean;
  bounded: boolean;
}

const isExactZero = ({ value, lost }: Read): boolean => !lost && value === 0;
// An exact 0 takes the other factor's loss to 0 exactly, but not a coefficient with no bound: 0 times that is undefined.
const absorbs = (zero: Read, other: Read): boolean => isExactZero(zero) && other.bounded;
/** Whether a term x·y reads a loss: a factor carries one that the other does not absorb. */
export const termReadsLoss = (x: Read, y: Read): boolean => (x.lost && !absorbs(y, x)) || (y.lost && !absorbs(x, y));

/** An operand's coefficients as terms read them, its bounds worked only for a coefficient it does not vouch for. */
function operandReads(view: SeriesView): (k: number) => Read {
  const bounds = once(() => view.bounds());
  return (k) => {
    const lost = vouchedOf(view)[k] === false;
    return { value: plainAt(view.plain, k), lost, bounded: !lost || isSupportedFactor(at(bounds(), k)) };
  };
}

/** Whether q_k reads a loss through a term b_j·q_{k−j}, its earlier coefficient read as carried. */
const quotientReadsCarried =
  (divisor: (k: number) => Read, quotient: Series): ReadsCarried =>
  ({ series, tainted }, k) =>
    indices(k).some((i) => {
      const earlier = k - i - 1;
      const lost = tainted[earlier] === true;
      return termReadsLoss(divisor(i + 1), { value: plainAt(quotient, earlier), lost, bounded: !lost || isSupportedFactor(at(series, earlier)) });
    });

/** a/b's bounded steps, q_k = (a_k − Σ_{j≥1} b_j q_{k−j}) · (1/b₀), or null where b₀'s bound reaches 0. */
function quotientStep(a: BoundedSeries, b: BoundedSeries): Step | null {
  const inverse = reciprocal(at(b, 0));
  if (inverse === null) return null;
  return (series, k) =>
    boundedStep({ products: [[at(a, k), inverse], ...indices(k).map((i) => [negated(at(b, i + 1)), at(series, k - i - 1), inverse])], divisors: [] });
}

/** a/b worked on bounded series in full, or null where b₀'s bound reaches 0. */
export function boundedQuotientSeries(a: BoundedSeries, b: BoundedSeries): BoundedSeries | null {
  const step = quotientStep(a, b);
  return step === null ? null : a.reduce<Bounded[]>((series, _, k) => [...series, step(series, k)], []);
}

interface Reading {
  kept: boolean;
  exact: boolean;
}

/** Per coefficient, with `checked` marking those checked against their bound: whether it is kept, and whether it is read
 *  as exact, where it is unchecked and read exactly, or checked, kept and exactly its bound. */
function readingOf(plain: Series, checked: readonly boolean[], bounded: () => BoundedSeries, readExactly: readonly boolean[]): Reading[] {
  return plain.map((value, k) => {
    if (checked[k] !== true) return { kept: true, exact: readExactly[k] !== false };
    const kept = boundKeepsPlain(value, at(bounded(), k));
    return { kept, exact: kept && isExactlyKept(value, at(bounded(), k)) };
  });
}

const allKept = (plain: Series, reading: readonly Reading[]): Series | null => (reading.every(({ kept }) => kept) ? plain : null);

/** The answers and view from per-coefficient taint and bounded values. Every coefficient keeps its plain value. #618's
 *  reading checks every tainted coefficient and carries its bound; the answer checks only those `checked` also marks.
 *  A coefficient read as exact is carried as its plain value, any other through its bound. */
export function keptFrom(
  plain: Series,
  tainted: readonly boolean[],
  bounded: () => BoundedSeries,
  readExactly: readonly boolean[] = [],
  checked = tainted,
): RangeKept {
  const strict = readingOf(plain, tainted, bounded, readExactly);
  const relaxed = readingOf(
    plain,
    plain.map((_, k) => checked[k] === true && tainted[k] === true),
    bounded,
    readExactly,
  );
  const exactly = (k: number): boolean => tainted[k] !== true && readExactly[k] !== false;
  const carried = (): BoundedSeries => plain.map((value, k) => (exactly(k) ? exact(value) : at(bounded(), k)));
  const view = { plain, trusted: strict.map(({ exact }) => exact), vouched: relaxed.map(({ exact }) => exact), bounds: carried };
  return { answer: allKept(plain, relaxed), strictAnswer: allKept(plain, strict), view };
}

/** A thunk working its value once, on first call. */
function once<T>(work: () => T): () => T {
  const memory: { value: T }[] = [];
  return () => {
    const known = memory[0] ?? { value: work() };
    if (memory.length === 0) memory.push(known);
    return known.value;
  };
}

/** Per coefficient, whether every operand marks it in `flags`. */
const intactIn = (plain: Series, operands: readonly SeriesView[], flags: (view: SeriesView) => readonly boolean[]): boolean[] =>
  plain.map((_, k) => operands.every((view) => flags(view)[k] !== false));

/** a/b kept from underflow. #618's prefix rule bounds every step from the first operand coefficient not trusted or lost
 *  term on, as before. Of those, q_k is checked only where it lost a term or quotient itself, a_k or b₀ is not vouched
 *  for, or a term b_j·q_{k−j} reads a loss. */
function rangeKeptQuotient(plain: Series, numerator: SeriesView, divisor: SeriesView): RangeKept {
  const lost = plainLossAt("/", [numerator.plain, divisor.plain], plain);
  const tainted = anyUpTo(
    taintedAt(
      true,
      intactIn(plain, [numerator, divisor], ({ trusted }) => trusted),
      lost,
    ),
  );
  if (!tainted.includes(true)) return unchanged(plain);
  const step = quotientStep(numerator.bounds(), divisor.bounds());
  if (step === null) return unbounded(plain);
  const [aVouched, bVouched] = [vouchedOf(numerator), vouchedOf(divisor)];
  const own = plain.map((_, k) => lost[k] === true || aVouched[k] === false || bVouched[0] === false);
  const quotient = carriedRecurrence(plain, own, tainted, step, quotientReadsCarried(operandReads(divisor), plain));
  return keptFrom(plain, tainted, () => quotient.series, [], quotient.tainted);
}

/** Per coefficient of a product, whether it lost a term itself or a term a_j·b_{k−j} reads a loss. */
function productReadsLoss(plain: Series, [left, right]: readonly SeriesView[], lost: readonly boolean[]): boolean[] {
  const [a, b] = [operandReads(left ?? plainView([])), operandReads(right ?? plainView([]))];
  return plain.map((_, k) => lost[k] === true || indices(k + 1).some((j) => termReadsLoss(a(j), b(k - j))));
}

/** +, −, · or / kept from underflow: the plain answer where no coefficient read a value lost to underflow, otherwise
 *  each such coefficient bounded. A sum checks those it would also taint from the coefficients vouched for; a product
 *  those that lost a term or read a loss through one. */
export function rangeKeptOperation(operator: RationalOperator, plain: Series, operands: readonly SeriesView[]): RangeKept {
  const [left, right] = [operands[0] ?? plainView([]), operands[1] ?? plainView([])];
  if (operator === "/") return rangeKeptQuotient(plain, left, right);
  const lost = plainLossAt(
    operator,
    operands.map((operand) => operand.plain),
    plain,
  );
  const tainted = taintedAt(
    operator === "*",
    intactIn(plain, operands, ({ trusted }) => trusted),
    lost,
  );
  const checked = operator === "*" ? productReadsLoss(plain, operands, lost) : taintedAt(false, intactIn(plain, operands, vouchedOf), lost);
  if (!tainted.includes(true)) return unchanged(plain);
  const [a, b] = [left.bounds(), right.bounds()];
  const bounded = operator === "*" ? boundedProduct(a, b) : boundedSum(a, b, operator === "+" ? 1 : -1);
  return keptFrom(plain, tainted, () => bounded, [], checked);
}

interface PlainPower {
  series: Series;
  lost: readonly boolean[];
}

/** u·v as multiplySeries forms it, with per coefficient whether a factor up to it or a product it formed was lost. */
function productLosses(u: PlainPower, v: PlainPower): PlainPower {
  const series = multiplySeries(u.series, v.series);
  const [uLost, vLost] = [anyUpTo(u.lost), anyUpTo(v.lost)];
  return { series, lost: series.map((_, k) => uLost[k] === true || vLost[k] === true || termsUnderflow(u.series, v.series, k)) };
}

/** Whether no product of base^n's repeated squaring can fall below the normal doubles: every coefficient formed is a
 *  multiple of 2^(m·g) for g the base's finest binary place and m the power it is of, rounding never finer, so each
 *  nonzero product is at least 2^(n·g). */
const squaringStaysNormal = (base: Series, n: number): boolean =>
  n * Math.min(0, ...base.filter((value) => value !== 0).map(finestBinaryPlace)) >= SMALLEST_NORMAL_POWER;

/** base^n as powerSeries forms it from a start of 0, by repeated squaring, with the losses of every product on the way. */
function squaringLosses(base: Series, n: number): PlainPower {
  if (n === 0) return { series: constantSeries(1, base.length), lost: base.map(() => false) };
  const half = squaringLosses(base, Math.floor(n / 2));
  const squared = productLosses(half, half);
  return n % 2 === 0 ? squared : productLosses(squared, { series: base, lost: base.map(() => false) });
}

/** Per coefficient of base^n from a nonzero start, whether it is read exactly: a nonzero one, or a 0 that is the plain
 *  route's own cancellation, past p₀ (a nonzero a₀^n), where its step formed every product without losing bits below
 *  the normal doubles, summed them to exactly 0 and read, through terms of nonzero weight, only earlier coefficients
 *  themselves read exactly. */
function exactlyReadPower(base: Series, power: Series, n: number): boolean[] {
  const support = indices(base.length).filter((j) => j > 0 && plainAt(base, j) !== 0);
  const read: boolean[] = [];
  power.forEach((value, k) => {
    const reading = support.filter((j) => j <= k && shiftedWeight(n, j, k) !== 0);
    // A step whose every term reads a 0 sums exactly to 0: its whole weights lose nothing below the normal doubles.
    const sumsToZero = (): boolean =>
      reading.every((j) => plainAt(power, k - j) === 0) || (!lostBitsBelowNormal(base, power, k, n) && powerStepSumOverNonzero(base, power, k, n) === 0);
    const cancelled = (): boolean => k > 0 && reading.every((j) => read[k - j] === true) && sumsToZero();
    read.push(value !== 0 || cancelled());
  });
  return read;
}

// A 0 a cancellation may have rounded to is no exact 0 among the power's own products; a value no read takes as 0.
const NOT_EXACT_ZERO = 1;
const ZERO_READ: Read = { value: 0, lost: false, bounded: true };

/** A series' coefficients as the power's products read them, with its bounded series. */
interface ReadSeries {
  plain: Series;
  reads: readonly Read[];
  bounds: BoundedSeries;
}

const readAt = (series: ReadSeries, k: number): Read => series.reads[k] ?? ZERO_READ;

/** u·v as multiplySeries forms it: a coefficient is lost where it lost a term or a term reads a loss, and an exact 0
 *  only where every term has an exact 0 factor. */
function readProduct(u: ReadSeries, v: ReadSeries): ReadSeries {
  const [plain, bounds] = [multiplySeries(u.plain, v.plain), boundedProduct(u.bounds, v.bounds)];
  const reads = plain.map((value, k): Read => {
    const terms = indices(k + 1).map((j): [Read, Read] => [readAt(u, j), readAt(v, k - j)]);
    const lost = termsUnderflow(u.plain, v.plain, k) || terms.some(([x, y]) => termReadsLoss(x, y));
    const exactZero = terms.every(([x, y]) => isExactZero(x) || isExactZero(y));
    return { value: value === 0 && !exactZero ? NOT_EXACT_ZERO : value, lost, bounded: !lost || isSupportedFactor(at(bounds, k)) };
  });
  return { plain, reads, bounds };
}

/** base^n's reads along powerSeries' repeated squaring (wholePower), the polynomial every route of a power evaluates. */
function readPower(base: ReadSeries, n: number): ReadSeries {
  if (n === 0) {
    const plain = constantSeries(1, base.plain.length);
    return { plain, reads: plain.map((value) => ({ value, lost: false, bounded: true })), bounds: exactSeries(plain) };
  }
  const half = readPower(base, Math.floor(n / 2));
  const square = readProduct(half, half);
  return n % 2 === 0 ? square : readProduct(square, base);
}

/** Per coefficient of a^n, whether the plain recurrence's quotient by k·a₀ rounded inexactly below the normal numbers. */
const quotientsLostBelowNormal = (base: Series, power: Series, n: number): boolean[] =>
  power.map((_, k) => k > 0 && inexactQuotientBelowNormal(powerStepSumOverNonzero(base, power, k, n), k * plainAt(base, 0)));

interface PowerStep {
  plain: Series;
  base: SeriesView;
  n: number;
  own: readonly boolean[];
  bounds: () => BoundedSeries;
}

/** Per coefficient of base^n from a nonzero start, whether Miller's step reads a loss: a₀ is not vouched for, or a term
 *  a_j·p_{k−j} of nonzero weight reads an earlier p that lost a value itself, read one, or is not read exactly. */
function millerReadsLoss({ plain, base, n, own, bounds }: PowerStep, exactlyRead: readonly boolean[]): boolean[] {
  const a = operandReads(base);
  return plain.reduce<boolean[]>((reads, _, k) => {
    const earlier = (i: number): Read => {
      const lost = own[i] === true || reads[i] === true || exactlyRead[i] !== true;
      return { value: plainAt(plain, i), lost, bounded: !lost || isSupportedFactor(at(bounds(), i)) };
    };
    const weighted = indices(k).filter((i) => shiftedWeight(n, i + 1, k) !== 0);
    return [...reads, a(0).lost || weighted.some((i) => termReadsLoss(a(i + 1), earlier(k - i - 1)))];
  }, []);
}

/** Per coefficient of base^n, whether it lost a value itself or reads a loss through a route of the power: the
 *  repeated squaring's products (its own underflowed terms included), or, from a nonzero start, Miller's steps, whose
 *  quotient by a₀ carries an earlier coefficient's loss where no product of the polynomial reads it. */
function powerReadsLoss(step: PowerStep, exactlyRead: readonly boolean[] | null): boolean[] {
  const reads = operandReads(step.base);
  const plainBase = step.base.plain;
  const polynomial = readPower({ plain: plainBase, reads: plainBase.map((_, k) => reads(k)), bounds: step.base.bounds() }, step.n).reads;
  const miller = exactlyRead === null ? [] : millerReadsLoss(step, exactlyRead);
  return step.own.map((lost, k) => lost || polynomial[k]?.lost === true || miller[k] === true);
}

/** base^n for a whole n kept from underflow, read as a recurrence over every base coefficient up to its own and its own
 *  earlier coefficients. A coefficient is lost, with every later one, where a base coefficient up to it is not trusted,
 *  where it or its step's quotient is below the normal doubles, or (from a start of 0) where a product of the repeated
 *  squaring was; it is then bounded, and checked where #835's vouched prefix checks it and it lost a value itself or reads
 *  a loss (powerReadsLoss), keeping its plain value only where the bounded power keeps it. A coefficient the prefix's
 *  checks vouch for stays vouched. From a nonzero start, a 0 that is not the plain route's own cancellation is read
 *  through its bound. Every other coefficient is the plain one, read exactly. */
export function rangeKeptPower(plain: Series, base: SeriesView, n: number): RangeKept {
  const { own, lost, readExactly, exactlyRead } = powerLosses(plain, base.plain, n);
  const taintedBy = (flags: readonly boolean[]): boolean[] =>
    anyUpTo(
      taintedAt(
        true,
        intactIn(plain, [base], () => flags),
        lost,
      ),
    );
  const tainted = taintedBy(base.trusted);
  if (!tainted.includes(true) && !readExactly.includes(false)) return unchanged(plain);
  const bounds = once(() => boundedWholePower(base.bounds(), n));
  const prefix = taintedBy(vouchedOf(base));
  const reads = powerReadsLoss({ plain, base, n, own, bounds }, exactlyRead);
  const narrowedChecks = prefix.map((checked, k) => checked && reads[k] === true);
  const narrowed = keptFrom(plain, tainted, bounds, readExactly, narrowedChecks);
  return vouchingAlsoFor(narrowed, keptFrom(plain, tainted, bounds, readExactly, prefix));
}

interface PowerLosses {
  own: boolean[];
  lost: boolean[];
  readExactly: boolean[];
  /** From a nonzero start, which coefficients the plain route reads exactly; null from a start of 0. */
  exactlyRead: boolean[] | null;
}

/** Per coefficient of base^n: whether it lost a value itself, that or a product of the repeated squaring from 0, and
 *  whether the plain route's value may be read exactly. */
function powerLosses(plain: Series, base: Series, n: number): PowerLosses {
  const fromZero = plainAt(base, 0) === 0;
  const squaring = fromZero && !squaringStaysNormal(base, n) ? squaringLosses(base, n).lost : [];
  const quotients = fromZero ? [] : quotientsLostBelowNormal(base, plain, n);
  const own = plain.map((value, k) => isBelowNormal(value) || quotients[k] === true);
  const exactlyRead = fromZero ? [] : exactlyReadPower(base, plain, n);
  return {
    own,
    lost: plain.map((_, k) => own[k] === true || squaring[k] === true),
    readExactly: plain.map((_, k) => fromZero || exactlyRead[k] === true),
    exactlyRead: fromZero ? null : exactlyRead,
  };
}

/** A narrowed reading that also vouches for every coefficient the fuller reading or the strict one did: a check it
 *  skips may be the one that proved a coefficient exact, and narrowing must only remove checks a consumer makes. */
function vouchingAlsoFor(narrowed: RangeKept, fuller: RangeKept): RangeKept {
  const vouches = [vouchedOf(narrowed.view), vouchedOf(fuller.view), narrowed.view.trusted];
  const vouched = narrowed.view.plain.map((_, k) => vouches.some((flags) => flags[k] === true));
  return { ...narrowed, view: { ...narrowed.view, vouched } };
}
