/**
 * Recurrences whose plain steps can pass the largest number though their answer does not. The plain recurrence's
 * finite coefficients stand bit for bit. Where one is not finite, the series is also built with every factor's
 * exponent carried apart and a bound on each coefficient's error, and a coefficient is taken from that route only where
 * its bound is within the limit: products that overflow while their sum does not have cancelled, and cancellation can
 * leave no digit standing. Pure.
 */

import { productPieces, scaledOf, scaledSum, type Piece } from "./exact-residual-math";
import { plainValue, timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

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

// A coefficient is taken from the scaled route only where its error bound is below this fraction of itself.
const SCALED_ERROR_LIMIT = 2 ** -40;
const ROUNDING = Number.EPSILON;
// The bound is itself worked in rounded arithmetic, a few roundings a step; this margin keeps it above what it bounds.
const BOUND_MARGIN = 1 + 2 ** -30;
// Below this an answer is subnormal and can hold fewer digits than the limit vouches for.
const SMALLEST_NORMAL = 2 ** -1022;
const ZERO: ScaledNumber = { mantissa: 0, exponent: 0 };
const ONE: Piece = [1, 0];

/** `value` known exactly. */
export const exact = (value: number): Bounded => ({ value: scaledOf(value), uncertainty: ZERO });

/** `scaled` with its mantissa brought exactly near 1, so a product of mantissas keeps its digits. */
const normalised = (scaled: ScaledNumber): ScaledNumber => scaledOf(scaled.mantissa, scaled.exponent);

/** `value` within `rounding` of its size. */
export const rounded = (given: ScaledNumber, rounding: number): Bounded => {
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

/** `factor` with its value and uncertainty brought near 1, whatever form it was given in. */
const normalisedFactor = ({ value, uncertainty }: Bounded): Bounded => ({ value: normalised(value), uncertainty: normalised(uncertainty) });

/** The step's sum, every product exact and the sum rounded once, then divided by each divisor in turn. Every factor is
 *  normalised first: a mantissa below the normal numbers would lose digits in the spread's products. */
export function boundedStep(step: ScaledStep): Bounded {
  const products = step.products.map((factors) => factors.map(normalisedFactor));
  const sum = scaledSum(products.flatMap((factors) => productOf(factors.map((factor) => factor.value))));
  const spread = scaledSum(products.flatMap(productSpread).map(([value, power]): Piece => [BOUND_MARGIN * value, power]));
  const numerator = { value: sum, uncertainty: scaledSum([piece(spread), [ROUNDING * Math.abs(sum.mantissa), sum.exponent]]) };
  return step.divisors.reduce(dividedBy, numerator);
}

/** Whether a bound is finite and below the limit times its value; an exact 0 passes. */
export function withinLimit(given: Bounded): boolean {
  const { value, uncertainty } = normalisedFactor(given);
  if (!Number.isFinite(value.mantissa) || !Number.isFinite(uncertainty.mantissa)) return false;
  if (uncertainty.mantissa === 0) return true;
  if (value.mantissa === 0) return false;
  return timesPowerOfTwo(uncertainty.mantissa / Math.abs(value.mantissa), uncertainty.exponent - value.exponent) <= SCALED_ERROR_LIMIT;
}

/** Every coefficient worked scaled, each with its bound. */
function boundedRecurrence(length: number, terms: ScaledTerms): Bounded[] {
  return Array.from({ length }).reduce<Bounded[]>((built, _, k) => {
    built.push(boundedStep(terms((j) => built[j] ?? exact(0), k)));
    return built;
  }, []);
}

/** The scaled coefficient as a double where its bound is within the limit and it is 0 or a normal number, which keeps
 *  every digit the bound vouches for; else null. */
function vouchedAnswer(vouched: Bounded | undefined): number | null {
  if (vouched === undefined || !withinLimit(vouched)) return null;
  const answer = plainValue(vouched.value);
  return vouched.value.mantissa === 0 || (Number.isFinite(answer) && Math.abs(answer) >= SMALLEST_NORMAL) ? answer : null;
}

/** The plain coefficients, with each one that is not finite taken from the scaled route where that route vouches for
 *  it, and left as it is where it does not. */
export function rangeKeptRecurrence(plain: readonly number[], terms: ScaledTerms): number[] {
  if (plain.every(Number.isFinite)) return [...plain];
  const scaled = boundedRecurrence(plain.length, terms);
  return plain.map((value, k) => (Number.isFinite(value) ? value : (vouchedAnswer(scaled[k]) ?? value)));
}
