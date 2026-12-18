/**
 * I_x(a, b) past the turning point with a small b, y = 1 − x. There a small b keeps the answer small, and every other route
 * answers 1 − (the upper part), which cancels. Here the answer is −expm1(b·M) with M = ln I_y(b, a) / b,
 *   M = ln y − ln Γ(1 + b) / b + [ln Γ(a + b) − ln Γ(a)] / b + ln(1 + b S) / b,   S = Σₙ₌₁ (1 − a)ₙ yⁿ / (n! (n + b)),
 * each part formed over b without cancelling, so M keeps a few ulps of |ln y| and ln a, and b, even subnormal, is
 * multiplied in once at the end.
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
export const SMALL_SHAPE = 0.25;
// Below this a, M grows like 1/a and its rounding can move the answer by an ulp; for comparable tiny shapes that
// answer sits near ½, where the subtraction this route avoids does not cancel, on a plateau BETA.INV bisects.
const SMALLEST_FIRST_SHAPE = 1e-3;
// Past the turning point a·y < 1 + b; the series' terms grow to about e^(a·y) before they fall.
const SPAN = 1 + SMALL_SHAPE;
const HALF = 0.5;
const STIRLING_FROM = 10;
const EPSILON = 1e-16;
const MAX_ITERATIONS = 200;
// Below this −expm1(t) is −t to the last bit; above it the answer stays normal when halved, so halving it is exact.
const LINEAR_BELOW = 1e-300;

/** (δ(x + b) − δ(x)) / b for δ the remainder of ln Γ past Stirling's formula, x ≥ 10. */
export type StirlingRiseOverB = (x: number, b: number) => number;

/** ln(1 + r) / r, 1 where r is below a double's digits. */
const relativeLog = (r: number): number => (Math.abs(r) < EPSILON ? 1 : Math.log1p(r) / r);

/** ((x + b)^−power − x^−power) / b, its limit −power / x^(power + 1) where b / x is below a double's digits. */
export function inversePowerRiseOverB(power: number, x: number, b: number): number {
  const ratio = b / x;
  // Powers of 1 / x, not of x: x^power can overflow where the answer is still a (subnormal) double.
  const inverse = 1 / x;
  if (ratio < EPSILON) return -power * inverse ** (power + 1);
  return (Math.expm1(-power * Math.log1p(ratio)) / b) * inverse ** power;
}

/** ln Γ(1 + b) / b for 0 ≤ b ≤ SMALL_SHAPE, its Taylor series about 1 with ln(1 + b) split off; −γ at b = 0. */
export function logGammaOnePlusOverB(b: number): number {
  const tail = ZETA_MINUS_ONE.reduceRight((sum, zeta, index) => sum * -b + zeta / (index + FIRST_ZETA_POWER), 0);
  return -relativeLog(b) + (1 - EULER_GAMMA) + b * tail;
}

/** −ln(1 + b/z) / b, one step of Γ(z + 1) = z Γ(z): over z below a ratio of 1, over b from it, and as a difference of
 *  logarithms only where b/z overflows, since that difference keeps only an ulp of ln z. */
function recurrenceStepOverB(z: number, b: number): number {
  const ratio = b / z;
  if (!Number.isFinite(ratio)) return (Math.log(z) - Math.log(z + b)) / b;
  return ratio >= 1 ? -Math.log1p(ratio) / b : -relativeLog(ratio) / z;
}

/** (ln Γ(a + b) − ln Γ(a)) / b for a > 0 and b ≥ 0, ψ(a) at b = 0: Γ(z + 1) = z Γ(z) moves a up to Stirling's
 *  form, whose remainder's rise over b is `stirlingRiseOverB`. */
export function logGammaRiseOverB(a: number, b: number, stirlingRiseOverB: StirlingRiseOverB): number {
  const { top, rest } = riseBesideLogTop(a, b, stirlingRiseOverB);
  return rest + Math.log(top + b);
}

/** The rise over b split as ln(top + b) and the rest, top being a moved up to Stirling's form. ln(top + b) is kept apart
 *  so a caller can first add it to the ln y it nearly cancels: past the turn a·y is near 1. */
function riseBesideLogTop(a: number, b: number, stirlingRiseOverB: StirlingRiseOverB): { top: number; rest: number } {
  const shift = { a, sum: 0 };
  for (; shift.a < STIRLING_FROM; shift.a += 1) shift.sum += recurrenceStepOverB(shift.a, b);
  const top = shift.a;
  return { top, rest: shift.sum + (1 - HALF / top) * relativeLog(b / top) - 1 + stirlingRiseOverB(top, b) };
}

/** S = Σₙ₌₁ (1 − a)ₙ yⁿ / (n! (n + b)). */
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

/** Whether I_x(a, b) past the turning point is taken here: a small b, a not tiny, and y within the span and below ½. */
export function takesSmallShapePastTurn(y: number, a: number, b: number, belowTurn: boolean): boolean {
  return !belowTurn && b > 0 && b <= SMALL_SHAPE && a >= SMALLEST_FIRST_SHAPE && a * y <= SPAN && y <= HALF;
}

/** M = ln I_y(b, a) / b. */
function upperLogOverB(y: number, logY: number, a: number, b: number, stirlingRiseOverB: StirlingRiseOverB): number {
  // I_y(b, 1) = y^b: the parts cancel exactly, and summed they can land a subnormal answer on a rounding midpoint.
  if (a === 1) return logY;
  const series = riseSeries(y, a, b);
  const { top, rest } = riseBesideLogTop(a, b, stirlingRiseOverB);
  return logY + Math.log(top + b) - logGammaOnePlusOverB(b) + rest + relativeLog(b * series) * series;
}

/** scale · I_x(a, b) = scale · (1 − I_y(b, a)) for a small b, from y = 1 − x and ln y; scale is a power of 2. */
export function smallShapePastTurn(y: number, logY: number, a: number, b: number, stirlingRiseOverB: StirlingRiseOverB, scale = 1): number {
  const logUpperOverB = upperLogOverB(y, logY, a, b, stirlingRiseOverB);
  const exponent = b * logUpperOverB;
  // Scaling a subnormal answer would round it twice, so the scale goes into M first.
  if (Math.abs(exponent) < LINEAR_BELOW) return -(b * (scale * logUpperOverB));
  return -scale * Math.expm1(exponent);
}
