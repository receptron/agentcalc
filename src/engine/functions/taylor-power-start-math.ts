/**
 * f^m for a series f starting above 0 and any finite m, on the bounded scaled route: its start f₀^m carried as a
 * scaled number with a bound on its rounding, and each later coefficient by Miller's recurrence
 *   p_k = Σ_{j=1}^{k} ((m + 1)·j − k)·f_j·p_{k−j} / (k·f₀).
 * Pure.
 */

import { twoProduct } from "./double-double-math";
import { scaledOf } from "./exact-residual-math";
import { exact, rounded, UNBOUNDED, type Bounded, type ScaledStep } from "./rangeKeptRecurrence";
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
// Math.log's ulp carried by m, the product and t's sum, each at most |t| + ln 2/2 in size: so a power of two keeps a tight start.
const ROUNDINGS_PER_ARGUMENT = 3;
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

/** f₀^m as boundedPowerStart, with e^t carried scaled (t less whole multiples of ln 2, split as fdlibm does), so a
 *  large |m| keeps a bound where e^t alone passes the doubles; unbounded only past the bounded route's exponents. */
export function reducedPowerStart(f0: number, m: number): Bounded {
  const parts = startParts(f0, m);
  if (parts === null || !(Math.abs(parts.argument) < LARGEST_START_EXPONENT * Math.LN2)) return UNBOUNDED;
  const exponential = scaledExpOfNegative(-parts.argument);
  const whole = parts.whole + exponential.exponent;
  if (!(Math.abs(whole) < LARGEST_START_EXPONENT)) return UNBOUNDED;
  const rounding = (ROUNDINGS_PER_ARGUMENT * (Math.abs(parts.argument) + 1) + ROUNDINGS + REDUCTION_ROUNDINGS) * Number.EPSILON;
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

/** Coefficient k of f^m: the bounded start at k = 0 (`start`), then Miller's step over the coefficients before it (`power`). */
export function powerStep(base: Series, m: number, k: number, power: (j: number) => Bounded, start = boundedPowerStart): ScaledStep {
  if (k === 0) return { products: [[start(at(base, 0), m)]], divisors: [] };
  const products = indices(k).map((i) => [weight(m, i + 1, k), exact(at(base, i + 1)), power(k - i - 1)]);
  return { products, divisors: [k, at(base, 0)] };
}
