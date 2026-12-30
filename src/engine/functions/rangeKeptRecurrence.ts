/**
 * Recurrences whose plain steps can pass the largest number though their answer does not. In rangeKeptRecurrence the
 * plain recurrence's finite coefficients stand bit for bit; lossKeptRecurrence may replace one after a step that lost
 * digits below the normal numbers. Where one is not finite, the series is also built with every factor's
 * exponent carried apart and a bound on each coefficient's error, and a coefficient is taken from that route only where
 * its bound is within the limit: products that overflow while their sum does not have cancelled, and cancellation can
 * leave no digit standing. Pure.
 */

import { productPieces, scaledOf, scaledSum, type Piece } from "./exact-residual-math";
import { isWithinRelativeLimit, plainValue, type ScaledNumber } from "./scaledNumber";

/** A value with a bound on its absolute error, both scaled. */
export interface Bounded {
  readonly value: ScaledNumber;
  readonly uncertainty: ScaledNumber;
}

/** One step as a sum of products over a product of exact divisors. */
export interface ScaledStep {
  readonly products: readonly (readonly Bounded[])[];
  readonly divisors: readonly number[];
}

/** Step k's terms, reading earlier coefficients through `coefficient`. */
export type ScaledTerms = (coefficient: (j: number) => Bounded, k: number) => ScaledStep;

// A coefficient is taken from the scaled route only where its error bound is at most this fraction of itself.
const SCALED_ERROR_LIMIT = 2 ** -40;
// A step adds a few exponents and aligns its pieces as BigInts of about as many bits as they span, so the exponents it
// takes in are kept where that stays small; the doubles TAYLOR works with are far inside it.
const SUPPORTED_EXPONENT = 2 ** 20;
// The most factors a product of a step may have: enough for TAYLOR's weighted terms, and few enough that the products of
// normalised mantissas and their exponent sums stay far inside the doubles and the supported range.
const MOST_FACTORS = 3;
// The most divisions a step may make, each of its sum by a finite number other than 0: TAYLOR's LN divides by k and
// a₀. Each adds its own rounding, and the margin on the spread covers only a few.
const MOST_DIVISORS = 2;
const ROUNDING = Number.EPSILON;
// The bound is itself worked in rounded arithmetic, a few roundings a step; this margin keeps it above what it bounds.
const BOUND_MARGIN = 1 + 2 ** -30;
// Below this an answer is subnormal and can hold fewer digits than the limit vouches for.
const SMALLEST_NORMAL = 2 ** -1022;
// Below half the smallest subnormal a value rounds to 0, whatever its bound within it.
const HALF_SMALLEST_POWER = -1075;
// The subnormal grid's step, the smallest double.
const SMALLEST_POWER = -1074;
const SMALLEST_STEP = 2 ** SMALLEST_POWER;
// A normal plain coefficient is refused where the bound shows it farther than this, relatively, from the truth.
const PLAIN_KEPT_POWER = -40;
const PLAIN_KEPT_LIMIT = 2 ** PLAIN_KEPT_POWER;
const ZERO: ScaledNumber = { mantissa: 0, exponent: 0 };
// What a step answers for input outside the supported form: no bound at all, so nothing is vouched for.
export const UNBOUNDED: Bounded = { value: ZERO, uncertainty: { mantissa: Number.POSITIVE_INFINITY, exponent: 0 } };
const ONE: Piece = [1, 0];

/** `value` known exactly. */
export const exact = (value: number): Bounded => ({ value: scaledOf(value), uncertainty: ZERO });

/** Whether a bound is exactly 0, its value and its uncertainty both. */
export const isExactZero = ({ value, uncertainty }: Bounded): boolean => value.mantissa === 0 && uncertainty.mantissa === 0;

// A route bounds nothing only past its exponent range, far below any value a lift by doubles brings back.
export const isBounded = ({ uncertainty }: Bounded): boolean => Number.isFinite(uncertainty.mantissa);
const sizeOf = ({ mantissa, exponent }: ScaledNumber): Piece => [Math.abs(mantissa), exponent];
const isWhollyBelow = ({ value, uncertainty }: Bounded, power: number): boolean => scaledSum([sizeOf(value), sizeOf(uncertainty), [-1, power]]).mantissa < 0;
/** Whether every value a bound allows is away from 0. */
export const excludesZero = ({ value, uncertainty }: Bounded): boolean =>
  scaledSum([sizeOf(value), [-Math.abs(uncertainty.mantissa), uncertainty.exponent]]).mantissa > 0;
const SMALLEST_NORMAL_POWER = -1022;
/** Whether a bound holds a value that is no exact 0 and lies wholly below the normal doubles, where a double loses it. */
export const liesBelowNormal = (bound: Bounded): boolean => isBounded(bound) && !isExactZero(bound) && isWhollyBelow(bound, SMALLEST_NORMAL_POWER);
// A bound that reaches normal sizes and holds 0 is taken as the recurrence's own rounding (a cancellation), as on main; an underflow it hides stands.
export const showsLoss = (bound: Bounded): boolean =>
  isBounded(bound) && !isExactZero(bound) && (isWhollyBelow(bound, SMALLEST_NORMAL_POWER) || excludesZero(bound));

/** `scaled` with its mantissa brought exactly near 1, so a product of mantissas keeps its digits. */
const normalised = (scaled: ScaledNumber): ScaledNumber => scaledOf(scaled.mantissa, scaled.exponent);

/** Whether a scaled number is in the form the helpers work in: a finite mantissa and a whole exponent within
 *  `SUPPORTED_EXPONENT`, so the exponent sums of a step stay exact. */
const isSupported = ({ mantissa, exponent }: ScaledNumber): boolean =>
  Number.isFinite(mantissa) && Number.isInteger(exponent) && Math.abs(exponent) <= SUPPORTED_EXPONENT;

/** A factor in the form the helpers work in: both parts supported, and an uncertainty that is no negative radius. */
export const isSupportedFactor = ({ value, uncertainty }: Bounded): boolean => isSupported(value) && isSupported(uncertainty) && uncertainty.mantissa >= 0;

/** Whether a rounding allowance is a positive power of two, so its product with a value's size is exact. */
const isExactAllowance = (rounding: number): boolean => Number.isFinite(rounding) && rounding > 0 && scaledOf(rounding).mantissa === 1;

/** `value` within `rounding` of its size; a value outside the supported form, or an allowance that is no power of two,
 *  vouches for nothing. */
export const rounded = (given: ScaledNumber, rounding: number): Bounded => {
  if (!isSupported(given) || !isExactAllowance(rounding)) return UNBOUNDED;
  const [value, fraction] = [normalised(given), scaledOf(rounding)];
  return { value, uncertainty: normalised({ mantissa: fraction.mantissa * Math.abs(value.mantissa), exponent: fraction.exponent + value.exponent }) };
};

const piece = (scaled: ScaledNumber): Piece => [Math.abs(scaled.mantissa), scaled.exponent];
const sizeWithin = (factor: Bounded): ScaledNumber => scaledSum([piece(factor.value), piece(factor.uncertainty)]);

/** The exact pieces of a product of scaled factors. */
const productOf = (factors: readonly ScaledNumber[]): Piece[] =>
  factors.reduce<Piece[]>(
    (pieces, factor) => pieces.flatMap(([value, power]) => productPieces(scaledOf(value, power), factor)).filter(([value]) => value !== 0),
    [ONE],
  );

/** A product's possible error, Σ_j Δf_j · Π_{l≠j} (|f_l| + Δf_l), which bounds Π(|f| + Δf) − Π|f|. */
const productSpread = (factors: readonly Bounded[]): Piece[] =>
  factors.map((factor, j) =>
    factors.reduce<Piece>(
      ([mantissa, exponent], other, l) => {
        const size = l === j ? factor.uncertainty : sizeWithin(other);
        return [mantissa * size.mantissa, exponent + size.exponent];
      },
      [1, 0],
    ),
  );

/** `numerator` / `divisor`, rounded once, with the rounding added to its bound. */
function dividedBy(numerator: Bounded, divisor: number): Bounded {
  const by = scaledOf(divisor);
  const { value, uncertainty } = numerator;
  const quotient = value.mantissa === 0 ? ZERO : scaledOf(value.mantissa / by.mantissa, value.exponent - by.exponent);
  const spread = scaledOf(Math.abs(uncertainty.mantissa / by.mantissa), uncertainty.exponent - by.exponent);
  return { value: quotient, uncertainty: scaledSum([piece(spread), [ROUNDING * Math.abs(quotient.mantissa), quotient.exponent]]) };
}

/** Whether a step is in the form the bound holds for: few enough factors and divisions, each supported. */
const isSupportedStep = ({ products, divisors }: ScaledStep): boolean =>
  products.every((factors) => factors.length <= MOST_FACTORS && factors.every(isSupportedFactor)) &&
  divisors.length <= MOST_DIVISORS &&
  divisors.every((divisor) => Number.isFinite(divisor) && divisor !== 0);

/** `factor` with its value and uncertainty brought near 1, whatever form it was given in. */
const normalisedFactor = ({ value, uncertainty }: Bounded): Bounded => ({ value: normalised(value), uncertainty: normalised(uncertainty) });

/** The step's sum, every product exact and the sum rounded once, then divided by each divisor in turn. Every factor is
 *  normalised first: a mantissa below the normal numbers would lose digits in the spread's products. */
export function boundedStep(step: ScaledStep): Bounded {
  if (!isSupportedStep(step)) return UNBOUNDED;
  const products = step.products.map((factors) => factors.map(normalisedFactor));
  const sum = scaledSum(products.flatMap((factors) => productOf(factors.map((factor) => factor.value))));
  const spread = scaledSum(products.flatMap(productSpread).map(([value, power]): Piece => [BOUND_MARGIN * value, power]));
  const numerator = { value: sum, uncertainty: scaledSum([piece(spread), [ROUNDING * Math.abs(sum.mantissa), sum.exponent]]) };
  return step.divisors.reduce(dividedBy, numerator);
}

/** Whether a bound is finite and at most the limit times its value; an exact 0 passes. */
export function withinLimit(given: Bounded): boolean {
  if (!isSupportedFactor(given)) return false;
  const { value, uncertainty } = normalisedFactor(given);
  return isWithinRelativeLimit(value, uncertainty, SCALED_ERROR_LIMIT);
}

/** Every coefficient worked scaled, each with its bound. */
export function boundedRecurrence(length: number, terms: ScaledTerms): Bounded[] {
  return Array.from({ length }).reduce<Bounded[]>((built, _, k) => {
    built.push(boundedStep(terms((j) => built[j] ?? exact(0), k)));
    return built;
  }, []);
}

/** A step's answer, when the limit holds for it as a double too: an exact 0 or a normal number. Below the normal
 *  numbers a double can keep too few digits, and a later division would carry that loss up into normal answers. */
function vouchedAnswer(step: Bounded | undefined): number | null {
  if (step === undefined || !withinLimit(step)) return null;
  const answer = plainValue(step.value);
  return step.value.mantissa === 0 || (Number.isFinite(answer) && Math.abs(answer) >= SMALLEST_NORMAL) ? answer : null;
}

/** Whether a coefficient the plain recurrence kept is the one the scaled route vouches for, to the limit of itself; a
 *  kept coefficient below the normal numbers can hold too few digits to, whatever it is beside. The difference is divided
 *  by the limit, which is exact, where the limit times a small answer would round onto the subnormal grid. */
const agrees = (kept: number, vouched: number | null): boolean =>
  vouched !== null && (kept === 0 || Math.abs(kept) >= SMALLEST_NORMAL) && Math.abs(kept - vouched) / SCALED_ERROR_LIMIT <= Math.abs(vouched);

/** The plain coefficients, with those that are not finite taken from the scaled route — only when that route vouches for
 *  each of them and agrees with every one the plain recurrence kept. A series with any coefficient not finite is #NUM!
 *  whole, so a partial recovery would show nothing, and one beside a kept coefficient the scaled route shows to be wrong
 *  would show that wrong coefficient where #NUM! stood. */
export function rangeKeptRecurrence(plain: readonly number[], terms: ScaledTerms): number[] {
  if (plain.every(Number.isFinite)) return [...plain];
  const vouched = boundedRecurrence(plain.length, terms).map(vouchedAnswer);
  const recovered = plain.map((value, k) => (Number.isFinite(value) ? value : (vouched[k] ?? Number.NaN)));
  const consistent = plain.every((value, k) => (Number.isFinite(value) ? agrees(value, vouched[k] ?? null) : Number.isFinite(recovered[k])));
  return consistent ? recovered : [...plain];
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

/** The sign of |value − centre| + side·uncertainty − tolerance: with side 1, whether some value the bound allows lies
 *  farther from value than the tolerance; with side −1, whether every value does. */
export function reachBeyond(value: number, { value: centre, uncertainty }: Bounded, side: number, [size, scale]: Piece): number {
  const offset = scaledSum([
    [value, 0],
    [-centre.mantissa, centre.exponent],
  ]);
  const reach = scaledSum([
    [Math.abs(offset.mantissa), offset.exponent],
    [side * uncertainty.mantissa, uncertainty.exponent],
    [-size, scale],
  ]);
  return Math.sign(reach.mantissa);
}

/** Whether the bounded route vouches for a coefficient: within the limit of itself, or within half the smallest
 *  subnormal of 0. */
const vouched = (coefficient: Bounded): boolean =>
  (coefficient.value.mantissa === 0 && coefficient.uncertainty.mantissa === 0) || withinLimit(coefficient) || roundsToZero(coefficient);

/** Whether the bound shows the plain coefficient off: farther from every value it allows than the limit of itself, or,
 *  below the normal doubles, than half a step of their grid, which a correct rounding stays within. */
function plainShownOff(plainCoefficient: number, bounded: Bounded): boolean {
  if (!Number.isFinite(plainCoefficient)) return true;
  const tolerance: Piece = Math.abs(plainCoefficient) >= SMALLEST_NORMAL ? [PLAIN_KEPT_LIMIT * Math.abs(plainCoefficient), 0] : [1, HALF_SMALLEST_POWER];
  return reachBeyond(plainCoefficient, bounded, -1, tolerance) > 0;
}

/** Whether a tainted coefficient's plain value stands: the bound vouches for it and does not show it off. */
export const boundKeepsPlain = (plainCoefficient: number, bounded: Bounded): boolean => vouched(bounded) && !plainShownOff(plainCoefficient, bounded);

/** The plain coefficients where a step from `firstLost` on lost digits to a product or quotient below the normal
 *  numbers: those before it, and those after whose bound holds them (boundHoldsPlain), stand; any other is the scaled
 *  route's answer where it vouches for one, else NaN. The plain recurrence alone where nothing was lost. */
export function lossKeptRecurrence(plain: readonly number[], terms: ScaledTerms, firstLost: number): number[] {
  if (firstLost >= plain.length) return rangeKeptRecurrence(plain, terms);
  const bounded = boundedRecurrence(plain.length, terms);
  const vouched = bounded.map(vouchedAnswer);
  // As in rangeKeptRecurrence, a series that will show #NUM! must not hide a wrong earlier coefficient behind a recovery.
  const prefixAgrees = plain.every(Number.isFinite) || plain.slice(0, firstLost).every((value, k) => agrees(value, vouched[k] ?? null));
  if (!prefixAgrees) return [...plain];
  const stands = (value: number, k: number): boolean => (k < firstLost ? Number.isFinite(value) : boundHoldsPlain(value, bounded[k] ?? UNBOUNDED));
  return plain.map((value, k) => (stands(value, k) ? value : (vouched[k] ?? Number.NaN)));
}

/** Whether a plain coefficient stands where the scaled route may take its place: where every value its bound allows is
 *  within the limit of it, plus, below the normal doubles, one step of their grid, so the answer meets that whichever it
 *  is; a smaller one must also pass boundKeepsPlain. */
function boundHoldsPlain(plainCoefficient: number, bounded: Bounded): boolean {
  if (!Number.isFinite(plainCoefficient)) return false;
  const size = Math.abs(plainCoefficient);
  // Scaled, not multiplied out: near the smallest normal, 2^−40 of it would round onto the subnormal grid.
  if (size >= SMALLEST_NORMAL) return reachBeyond(plainCoefficient, bounded, 1, [size, PLAIN_KEPT_POWER]) <= 0;
  // In units of the grid's step: size / SMALLEST_STEP is whole and below 2^52, so this sum is exact.
  const allowance: Piece = [(size / SMALLEST_STEP) * PLAIN_KEPT_LIMIT + 1, SMALLEST_POWER];
  return boundKeepsPlain(plainCoefficient, bounded) && reachBeyond(plainCoefficient, bounded, 1, allowance) <= 0;
}

/** Every coefficient from the scaled route, each rounded once, where the route vouches for all of them and their bounds
 *  stay below the largest double; otherwise null. Unlike vouchedAnswer, an answer below the normal numbers stands, within
 *  the limit of its value and one step of the subnormal grid: only for a series no later step reads, since a division or
 *  difference there would lift the digits it lost. */
export function scaledRecurrence(length: number, terms: ScaledTerms): number[] | null {
  return scaledPart(
    length,
    terms,
    Array.from({ length }, (_, k) => k),
  );
}

/** The same for the coefficients at `part`'s positions of a recurrence of `length` steps, the others only read. */
export function scaledPart(length: number, terms: ScaledTerms, part: readonly number[]): number[] | null {
  const steps = boundedRecurrence(length, terms);
  const taken = part.map((k) => steps[k] ?? UNBOUNDED);
  return taken.every((step) => isBelowCeiling(step) && withinLimit(step)) ? taken.map((step) => plainValue(step.value)) : null;
}

// A coefficient whose value plus its bound reaches this may be past the largest double: a double is finite only below
// MAX_VALUE + half an ulp, and a value within its bound of MAX_VALUE can lie beyond that. The margin covers the
// sum's own rounding.
const CEILING = Number.MAX_VALUE * (1 - 2 ** -30);

/** Whether the value plus its bound, the largest the coefficient can be, lies below the ceiling. */
function isBelowCeiling(step: Bounded): boolean {
  if (!isSupportedFactor(step)) return false;
  const largest = scaledSum([piece(step.value), piece(step.uncertainty)]);
  return Math.abs(plainValue({ mantissa: largest.mantissa * BOUND_MARGIN, exponent: largest.exponent })) < CEILING;
}

/** The same for a recurrence that builds several series at once, interleaved: each part, a list of positions, is
 *  recovered or left as a whole on its own, so one series whose coefficients truly overflow leaves the others' standing.
 *  A position in no part keeps the plain value. A coefficient is taken only where its value and bound together stay
 *  below the ceiling. */
export function rangeKeptParts(plain: readonly number[], terms: ScaledTerms, parts: readonly (readonly number[])[]): number[] {
  if (plain.every(Number.isFinite)) return [...plain];
  const vouched = boundedRecurrence(plain.length, terms).map((step) => (isBelowCeiling(step) ? vouchedAnswer(step) : null));
  return parts.reduce<number[]>((answer, part) => recoveredPart(answer, plain, vouched, part), [...plain]);
}

/** `answer` with the part's lost coefficients taken from `vouched`, where the scaled route vouches for each of them and
 *  agrees with every one of the part's the plain recurrence kept; otherwise `answer` as it is. */
function recoveredPart(answer: readonly number[], plain: readonly number[], vouched: readonly (number | null)[], part: readonly number[]): number[] {
  const consistent = part.every((k) => {
    const value = plain[k] ?? Number.NaN;
    return Number.isFinite(value) ? agrees(value, vouched[k] ?? null) : vouched[k] !== null && vouched[k] !== undefined;
  });
  const inPart = new Set(part);
  return answer.map((value, k) => (consistent && inPart.has(k) && !Number.isFinite(value) ? (vouched[k] ?? value) : value));
}
