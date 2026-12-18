/**
 * I_x(a, b) when b is tiny and x lies where the answer is 1 − I_y(b, a), y = 1 − x, with I_y(b, a) close
 * to 1: there the subtraction leaves only rounding. Expanded in b instead, the answer is
 * −expm1(b·A + b²·B) with
 *   A = ln y + γ + ψ(a) + P₁,   B = ψ′(a)/2 − ζ(2)/2 − P₂ − P₁²/2,
 *   Pₖ = Σₙ₌₁ (1 − a)ₙ yⁿ / (n! nᵏ),
 * from ln I_y(b, a) = b ln y − ln(b B(b, a)) + ln(1 + b Σ (1 − a)ₙ yⁿ / (n! (n + b))). Nothing cancels
 * while a·y stays small (TOMS 708 asks a·y ≤ 1 for its first-order form, `apser`; `SPAN` below).
 */

const EULER_GAMMA = 0.5772156649015329;
const ZETA_2 = (Math.PI * Math.PI) / 6;
const EPSILON = 1e-16;
const MAX_ITERATIONS = 2000;
// The expansion is used while b times its size stays below this, r: its first left-out term is then
// about r² of the answer, and the subtraction it replaces loses about 1e-16 / r. Both meet near here.
const TINY_SHAPE_REACH = 2e-5;
// Where 1 − I_y(b, a) does not cancel, the usual evaluation is good unless a is large (its continued
// fraction near the mean); the expansion takes over there only while its left-out term is below a double's digits.
const FAR_SIDE_REACH = 1e-7;
// From here up ψ and ψ′ are their asymptotic series; below, the recurrence moves x up to it.
const ASYMPTOTIC_FROM = 10;
// B₂ₖ / 2k, the terms of ψ(x) − (ln x − 1/(2x)), in powers of 1/x².
const DIGAMMA_TERMS = [1 / 12, -1 / 120, 1 / 252, -1 / 240, 1 / 132, -691 / 32760, 1 / 12];
// B₂ₖ, the terms of ψ′(x) − (1/x + 1/(2x²)), in odd powers of 1/x.
const TRIGAMMA_TERMS = [1 / 6, -1 / 30, 1 / 42, -1 / 30, 5 / 66, -691 / 2730, 7 / 6];
const HALF = 0.5;
// The largest a·y taken where the usual evaluation cancels; elsewhere it is 1, TOMS 708's bound. P₁'s terms
// grow to about e^(a·y) before they fall, so digits go as a·y grows, but up to here the expansion was
// measured (against mpmath) to stay ahead of the cancelling subtraction.
const SPAN = 8;
// Below this −expm1(t) is −t to the last bit, and b² is far below b, so the answer is −b·A alone.
const LINEAR_BELOW = 1e-300;

/** Σ terms[k] / x^(2k + 2), by Horner's rule in 1/x². */
const evenPowerSeries = (terms: number[], x: number): number => {
  const inverseSquare = 1 / (x * x);
  return terms.reduceRight((sum, term) => (sum + term) * inverseSquare, 0);
};

/** ψ(x), the digamma function, for x > 0. */
export function digamma(x: number): number {
  const shift = { x, sum: 0 };
  for (; shift.x < ASYMPTOTIC_FROM; shift.x += 1) shift.sum -= 1 / shift.x;
  return shift.sum + Math.log(shift.x) - HALF / shift.x - evenPowerSeries(DIGAMMA_TERMS, shift.x);
}

/** ψ′(x), the trigamma function, for x > 0. */
export function trigamma(x: number): number {
  const shift = { x, sum: 0 };
  for (; shift.x < ASYMPTOTIC_FROM; shift.x += 1) shift.sum += 1 / (shift.x * shift.x);
  return shift.sum + 1 / shift.x + HALF / (shift.x * shift.x) + evenPowerSeries(TRIGAMMA_TERMS, shift.x) / shift.x;
}

/** P₁ and P₂: Σ (1 − a)ₙ yⁿ / (n! n) and the same over n². */
function powerSums(a: number, y: number): { first: number; second: number } {
  const state = { term: 1, first: 0, second: 0 };
  for (let n = 1; n <= MAX_ITERATIONS; n += 1) {
    state.term *= ((n - a) * y) / n;
    state.first += state.term / n;
    state.second += state.term / (n * n);
    if (Math.abs(state.term) <= EPSILON * Math.max(1, Math.abs(state.first))) break;
  }
  return state;
}

/** scale · I_x(a, b) for a tiny b, with y = 1 − x, or null outside the expansion's reach: the wider reach where
 *  the usual evaluation is 1 − I_y(b, a) and cancels (`cancels`), the narrow one elsewhere. The scale is a power of 2. */
export function tinyShapeTail(y: number, logY: number, a: number, b: number, cancels: boolean, scale = 1): number | null {
  const [reach, span] = cancels ? [TINY_SHAPE_REACH, SPAN] : [FAR_SIDE_REACH, 1];
  if (b > reach || a * y > span || y > HALF) return null;
  const { first, second } = powerSums(a, y);
  const ratio = b / a;
  // b·A and b²·B with ψ(a) = ψ(a + 1) − 1/a and ψ′(a) = ψ′(a + 1) + 1/a², so a tiny a overflows neither.
  const linearOverB = logY + EULER_GAMMA + digamma(a + 1) + first;
  const linear = b * linearOverB - ratio;
  const quadratic = b * b * (trigamma(a + 1) / 2 - ZETA_2 / 2 - second - (first * first) / 2) + (ratio * ratio) / 2;
  if (Math.abs(linear) + Math.sqrt(Math.abs(quadratic)) + ratio > reach) return null;
  const exponent = linear + quadratic;
  // A subnormal b·A is already on the subnormals' grid, so a target's scale re-forms it from the scaled b instead.
  if (scale > 1 && Math.abs(exponent) < LINEAR_BELOW) return -(scale * b * linearOverB - (scale * b) / a);
  return -scale * Math.expm1(exponent);
}
