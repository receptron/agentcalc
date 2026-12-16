/**
 * I_x(a, b) past the turning point with a small b, y = 1 − x. There a small b keeps the answer small, and every other route
 * answers 1 − (the upper part), which cancels. Here the answer is −expm1(ln I_y(b, a)) with
 *   ln I_y(b, a) = b ln y − ln Γ(1 + b) + [ln Γ(a + b) − ln Γ(a)] + ln(1 + b Σₙ₌₁ (1 − a)ₙ yⁿ / (n! (n + b))),
 * each term formed without cancelling, so its rounding is a few ulps of b·|ln y| and b·ln a rather than of 1.
 */

const EULER_GAMMA = 0.5772156649015329;
// ζ(k) − 1 for k = 2, 3, …: the terms of ln Γ(1 + b) + ln(1 + b) − (1 − γ) b, as (−b)^k (ζ(k) − 1) / k.
const ZETA_MINUS_ONE = [
  0.6449340668482264, 0.2020569031595943, 0.08232323371113819, 0.03692775514336993, 0.01734306198444914, 0.008349277381922827, 0.00407735619794434,
  0.0020083928260822143, 0.0009945751278180853, 0.0004941886041194645, 0.0002460865533080483, 0.00012271334757848915, 6.124813505870483e-5,
  3.058823630702049e-5, 1.528225940865187e-5, 7.637197637899763e-6, 3.81729326499984e-6, 1.908212716553939e-6, 9.539620338727962e-7,
];
const FIRST_ZETA_POWER = 2;
// The largest b taken: the ζ series' terms then fall by 8 each, so the table above reaches a double's digits.
const SMALL_SHAPE = 0.25;
// Past the turning point a·y < 1 + b; the series' terms grow to about e^(a·y) before they fall.
const SPAN = 1 + SMALL_SHAPE;
const HALF = 0.5;
const STIRLING_FROM = 10;
const EPSILON = 1e-16;
const MAX_ITERATIONS = 200;

/** ln Γ(1 + b) for 0 ≤ b ≤ SMALL_SHAPE, its Taylor series about 1 with ln(1 + b) split off. */
export function logGammaOnePlus(b: number): number {
  const tail = ZETA_MINUS_ONE.reduceRight((sum, zeta, index) => sum * -b + zeta / (index + FIRST_ZETA_POWER), 0);
  return -Math.log1p(b) + (1 - EULER_GAMMA) * b + b * b * tail;
}

/** δ(x + b) − δ(x) for δ the remainder of ln Γ past Stirling's formula, x ≥ 10, formed without cancelling. */
export type StirlingRise = (x: number, b: number) => number;

/** ln Γ(a + b) − ln Γ(a) for a > 0 and a small b ≥ 0: Γ(z + 1) = z Γ(z) moves a up to Stirling's form, ratios through log1p. */
export function logGammaRise(a: number, b: number, stirlingRise: StirlingRise): number {
  const shift = { a, sum: 0 };
  for (; shift.a < STIRLING_FROM; shift.a += 1) shift.sum -= Math.log1p(b / shift.a);
  const top = shift.a;
  return shift.sum + (top - HALF) * Math.log1p(b / top) + b * Math.log(top + b) - b + stirlingRise(top, b);
}

/** Σₙ₌₁ (1 − a)ₙ yⁿ / (n! (n + b)). */
function riseSeries(y: number, a: number, b: number): number {
  const state = { term: 1, sum: 0 };
  for (let n = 1; n <= MAX_ITERATIONS; n += 1) {
    state.term *= ((n - a) * y) / n;
    const part = state.term / (n + b);
    state.sum += part;
    if (Math.abs(part) <= EPSILON * Math.max(1, Math.abs(state.sum))) break;
  }
  return state.sum;
}

/** Whether I_x(a, b) past the turning point is taken here: a small b, and y within the span and below ½. */
export function takesSmallShapePastTurn(y: number, a: number, b: number, belowTurn: boolean): boolean {
  return !belowTurn && b > 0 && b <= SMALL_SHAPE && a * y <= SPAN && y <= HALF;
}

/** I_x(a, b) = 1 − I_y(b, a) for a small b, from y = 1 − x and ln y. */
export function smallShapePastTurn(y: number, logY: number, a: number, b: number, stirlingRise: StirlingRise): number {
  const logUpper = b * logY - logGammaOnePlus(b) + logGammaRise(a, b, stirlingRise) + Math.log1p(b * riseSeries(y, a, b));
  return -Math.expm1(logUpper);
}
