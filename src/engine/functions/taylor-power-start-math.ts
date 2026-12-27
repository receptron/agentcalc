/**
 * f^m for a series f starting above 0 and any finite m, on the bounded scaled route: its start f₀^m carried as a
 * scaled number with a bound on its rounding, and each later coefficient by Miller's recurrence
 *   p_k = Σ_{j=1}^{k} ((m + 1)·j − k)·f_j·p_{k−j} / (k·f₀).
 * Pure.
 */

import { twoProduct } from "./double-double-math";
import { productPieces, scaledOf, scaledSum, type Piece } from "./exact-residual-math";
import { boundedRecurrence, exact, rounded, UNBOUNDED, type Bounded, type ScaledStep } from "./rangeKeptRecurrence";
import { scaledExpOfNegative } from "./scaledNumber";
import type { Series } from "./taylor-series-math";

// The exponent the start's power of two may reach, as far as the bounded route carries exponents.
const LARGEST_START_EXPONENT = 2 ** 20;
// Math.log and Math.exp within an ulp each, and the few roundings forming m·ln(mantissa) + frac·ln 2: a few ulps per
// unit of |m| and a few more.
const ROUNDINGS_PER_POWER = 2;
const ROUNDINGS = 4;
// Taking whole multiples of ln 2 from t: the split's low product and the last subtraction.
const REDUCTION_ROUNDINGS = 2;
// Math.log's ulp carried by m and the product (|m·ln(mantissa)| ≤ |t| + ln 2/2), and t's sum: a power of two stays tight.
const ROUNDINGS_PER_ARGUMENT = 2;
// Past twice the carried exponents the split's whole part alone puts a normalised start out of range (|t| ≤ |m|·ln √2).
const LARGEST_VIEW_SPLIT = 2 * LARGEST_START_EXPONENT;
// A weight's residual is rounded once to 53 bits, and its scaling once more.
const RESIDUAL_SLACK = 1 + 4 * Number.EPSILON;
// Below this a whole m's weights (m + 1)·j − k are exact for every order TAYLOR takes.
const EXACT_WHOLE_POWER = 2 ** 40;
const WEIGHT_ROUNDINGS = 2;
const SMALLEST_NORMAL = 2 ** -1022;

const at = (series: Series, k: number): number => series[k] ?? 0;
const indices = (length: number): number[] => Array.from({ length }, (_, k) => k);

/** The smallest power of two at least `value`: Math.log2 can round the exponent down by one. */
function powerOfTwoAbove(value: number): number {
  const candidate = 2 ** Math.ceil(Math.log2(value));
  return candidate < value ? 2 * candidate : candidate;
}

/** f₀^m = 2^n · e^t, t = m·ln(mantissa) + frac·ln 2, where f₀ = mantissa · 2^e and e·m = n + frac exactly (e·m split by
 *  TwoProduct); null where n passes what the bounded route carries. t is at most (|m| + 0.501)·ln 2 in size. */
function startParts(f0: number, m: number): { whole: number; argument: number } | null {
  const { mantissa, exponent } = scaledOf(f0);
  const [high, low] = twoProduct(exponent, m);
  const whole = Math.round(high);
  if (!(f0 > 0) || !Number.isFinite(m) || !(Math.abs(whole) < LARGEST_START_EXPONENT)) return null;
  return { whole, argument: m * Math.log(mantissa) + (high - whole + low) * Math.LN2 };
}

const startRounding = (m: number, roundings: number): number => powerOfTwoAbove((ROUNDINGS_PER_POWER * Math.abs(m) + roundings) * Number.EPSILON);

/** f₀^m from startParts; unbounded where n passes what the bounded route carries, or where the computed exponential
 *  is no normal double, whose rounding the bound does not cover. */
export function boundedPowerStart(f0: number, m: number): Bounded {
  const parts = startParts(f0, m);
  const exponential = parts === null ? Number.NaN : Math.exp(parts.argument);
  if (parts === null || !(exponential >= SMALLEST_NORMAL && exponential <= Number.MAX_VALUE)) return UNBOUNDED;
  return rounded({ mantissa: exponential, exponent: parts.whole }, startRounding(m, ROUNDINGS));
}

/** startParts with the mantissa in [√½, √2), so a base near 1 puts its size in t rather than in n: null where n alone
 *  puts f₀^m past the carried exponents. */
function viewStartParts(f0: number, m: number): { whole: number; argument: number } | null {
  const scaled = scaledOf(f0);
  const [mantissa, exponent] = scaled.mantissa > Math.SQRT2 ? [scaled.mantissa / 2, scaled.exponent + 1] : [scaled.mantissa, scaled.exponent];
  // TwoProduct splits m by scaling it up, which overflows for a huge m; e = 0 needs no split.
  const [high, low] = exponent === 0 ? [0, 0] : twoProduct(exponent, m);
  const whole = Math.round(high);
  if (!(f0 > 0) || !Number.isFinite(m) || !(Math.abs(whole) < LARGEST_VIEW_SPLIT)) return null;
  return { whole, argument: m * Math.log(mantissa) + (high - whole + low) * Math.LN2 };
}

/** f₀^m exactly where f₀ is a power of two 2^e and e·m is whole within the carried exponents; null otherwise. */
function powerOfTwoStart(f0: number, m: number): Bounded | null {
  const { mantissa, exponent } = scaledOf(f0);
  if (!(f0 > 0) || mantissa !== 1 || !Number.isFinite(m)) return null;
  const [high, low] = exponent === 0 ? [0, 0] : twoProduct(exponent, m);
  const isWhole = low === 0 && Number.isInteger(high) && Math.abs(high) < LARGEST_START_EXPONENT;
  return isWhole ? { value: scaledOf(1, high), uncertainty: scaledOf(0) } : null;
}

/** f₀^m with e^t carried scaled (t less whole multiples of ln 2, split as fdlibm does) and its rounding by |t|, so a
 *  large |m| keeps a bound; unbounded only where n plus e^t's own power of two passes the carried exponents. */
export function reducedPowerStart(f0: number, m: number): Bounded {
  const parts = viewStartParts(f0, m);
  if (parts === null || !(Math.abs(parts.argument) < LARGEST_START_EXPONENT * Math.LN2)) return UNBOUNDED;
  const exponential = scaledExpOfNegative(-parts.argument);
  const whole = parts.whole + exponential.exponent;
  if (!(Math.abs(whole) < LARGEST_START_EXPONENT)) return UNBOUNDED;
  const rounding = (ROUNDINGS_PER_ARGUMENT * (Math.abs(parts.argument) + Math.LN2) + ROUNDINGS + REDUCTION_ROUNDINGS) * Number.EPSILON;
  return rounded({ mantissa: exponential.mantissa, exponent: whole }, powerOfTwoAbove(rounding));
}

/** (m + 1)·j − k, exact for a whole m below EXACT_WHOLE_POWER, and otherwise within a few roundings of the terms it is
 *  formed from. */
function weight(m: number, j: number, k: number): Bounded {
  const value = (m + 1) * j - k;
  if (Number.isInteger(m) && Math.abs(m) < EXACT_WHOLE_POWER) return exact(value);
  const spread = WEIGHT_ROUNDINGS * Number.EPSILON * ((Math.abs(m) + 1) * j + k);
  return { value: scaledOf(value), uncertainty: scaledOf(spread) };
}

/** (m + 1)·j − k as m·j + (j − k) summed exactly and rounded once, scaled, with its residual as the width: so a weight
 *  as small as m keeps a width its own size, an exact one has none, and a huge m does not overflow. */
function carriedWeight(m: number, j: number, k: number): Bounded {
  const pieces: Piece[] = [...productPieces(scaledOf(m), scaledOf(j)), [j - k, 0]];
  const value = scaledSum(pieces);
  const residual = scaledSum([...pieces, [-value.mantissa, value.exponent]]);
  return { value, uncertainty: { mantissa: Math.abs(residual.mantissa) * RESIDUAL_SLACK, exponent: residual.exponent } };
}

/** How a power's start and weights are bounded: the root recovery's, or the function view's, tighter where |m| is large or small. */
interface PowerRoute {
  readonly start: (f0: number, m: number) => Bounded;
  readonly weight: (m: number, j: number, k: number) => Bounded;
}
const RECOVERY_POWER_ROUTE: PowerRoute = { start: boundedPowerStart, weight };
const VIEW_POWER_ROUTE: PowerRoute = { start: reducedPowerStart, weight: carriedWeight };

/** Coefficient k of f^m: the route's bounded start at k = 0, then Miller's step over the coefficients before it (`power`). */
export function powerStep(base: Series, m: number, k: number, power: (j: number) => Bounded, route = RECOVERY_POWER_ROUTE): ScaledStep {
  if (k === 0) return { products: [[route.start(at(base, 0), m)]], divisors: [] };
  const products = indices(k).map((i) => [route.weight(m, i + 1, k), exact(at(base, i + 1)), power(k - i - 1)]);
  return { products, divisors: [k, at(base, 0)] };
}

/** a^m's bounds on the root recovery's route. */
export const recoveryPowerSeries = (base: Series, m: number): Bounded[] => boundedRecurrence(base.length, (power, k) => powerStep(base, m, k, power));

/** m·f₁·f₀^m / f₀ exactly where f₀ = 2^e and m·f₁ is a single double; null otherwise. */
function exactDerivative(start: Bounded, base: Series, m: number): Bounded | null {
  const [[product = 0, power = 0] = [], [productError = 0] = []] = productPieces(scaledOf(m), scaledOf(at(base, 1)));
  if (productError !== 0) return null;
  return { value: scaledOf(product, power + start.value.exponent - scaledOf(at(base, 0)).exponent), uncertainty: scaledOf(0) };
}

/** a^m's bounds on the view's route, its start and first derivative kept exact, past the recurrence's own rounding, where
 *  a₀ is a power of two whose power is whole and m·a₁ a single double. */
export function viewPowerSeries(base: Series, m: number): Bounded[] {
  const bounds = boundedRecurrence(base.length, (power, k) => powerStep(base, m, k, power, VIEW_POWER_ROUTE));
  const start = powerOfTwoStart(at(base, 0), m);
  const derivative = start === null ? null : exactDerivative(start, base, m);
  return bounds.map((bound, k) => (k === 0 ? (start ?? bound) : k === 1 ? (derivative ?? bound) : bound));
}
