/**
 * ZETA, DIGAMMA and POLYGAMMA's numerics, as scipy.special 1.18 computes them: the Hurwitz zeta by
 * Cephes' Euler-Maclaurin sum, Riemann's below 0 by the reflection formula, and ψ by its recurrence and
 * asymptotic series with Taylor series about its two roots nearest 0, and ψ⁽ⁿ⁾ below 0 by reflection, which
 * keeps the digits scipy's sum loses there. NaN or ±∞ where scipy has no finite answer, but ψ⁽ⁿ⁾ for
 * 170 < n < 2^53, which answers wherever it is a double (high-order-polygamma-math.ts). Pure numerics.
 */

import { digamma as digammaOfPositive } from "./tinyShapeBeta";
import { cosPi, gammaAccurate, isNonPositiveInteger, logAbsGamma, sinPi } from "./gamma-real-math";
import { highOrderPolygamma } from "./high-order-polygamma-math";

// Cephes' divisors (2k)!/B₂ₖ of the Euler-Maclaurin terms.
const EULER_MACLAURIN = [
  12.0, -720.0, 30240.0, -1209600.0, 47900160.0, -1892437580.3183792, 7.47242496e10, -2950130727918.164, 116467828143500.67, -4597978722407473,
  181521054019435460, -7166165256175667000,
];
// Cephes' MACHEP, 2⁻⁵³.
const MACHINE_EPSILON = 1.1102230246251565e-16;
// From here q is large enough for the first terms of the asymptotic expansion alone.
const LARGE_Q = 1e8;
// The terms summed before the Euler-Maclaurin tail: at least this many, up to past this q.
const SUMMED_TERMS = 9;
const HALF = 0.5;
const TWO_PI = 2 * Math.PI;

interface Summation {
  sum: number;
  a: number;
  b: number;
}

/** Cephes' first loop: ((q + k)/unit)^−s summed until q + k passes 9 and nine terms are in, or the terms stop counting. */
function leadingTerms(s: number, q: number, unit = 1): Summation & { done: boolean } {
  const state = { sum: Math.pow(q / unit, -s), a: q, b: 0, terms: 0 };
  while (state.terms < SUMMED_TERMS || state.a <= SUMMED_TERMS) {
    state.terms += 1;
    state.a += 1;
    state.b = Math.pow(state.a / unit, -s);
    state.sum += state.b;
    if (Math.abs(state.b / state.sum) < MACHINE_EPSILON) return { ...state, done: true };
  }
  return { ...state, done: false };
}

/** Cephes' Euler-Maclaurin tail after the leading terms, its terms added while they still count. */
function eulerMaclaurinTail(s: number, leading: Summation): number {
  const w = leading.a;
  const state = { sum: leading.sum + (leading.b * w) / (s - 1) - HALF * leading.b, rising: 1, b: leading.b, k: 0 };
  for (const divisor of EULER_MACLAURIN) {
    state.rising *= s + state.k;
    state.b /= w;
    const term = (state.rising * state.b) / divisor;
    state.sum += term;
    if (Math.abs(term / state.sum) < MACHINE_EPSILON) break;
    state.k += 1;
    state.rising *= s + state.k;
    state.b /= w;
    state.k += 1;
  }
  return state.sum;
}

/** ζ(s, q) = Σ (q + k)^−s by Cephes' summation, for any s ≠ 1 the sum continues to. */
function eulerMaclaurin(s: number, q: number): number {
  if (q > LARGE_Q) return (1 / (s - 1) + 1 / (2 * q)) * Math.pow(q, 1 - s);
  const leading = leadingTerms(s, q);
  return leading.done ? leading.sum : eulerMaclaurinTail(s, leading);
}

/** ζ(s, q)·qˢ for q > 0: Cephes' sum with every power taken of (q + k)/q, so it keeps its digits where ζ underflows. */
function scaledHurwitz(s: number, q: number): number {
  if (q > LARGE_Q) return (1 / (s - 1) + 1 / (2 * q)) * q;
  const leading = leadingTerms(s, q, q);
  return leading.done ? leading.sum : eulerMaclaurinTail(s, leading);
}

// Below this q the leading terms would number about −q: past it the sum moves to q's fraction instead.
const SHIFTED_BELOW = -1e4;

/** ζ(s, q) for a whole s and q far below 0, with f = q − ⌊q⌋: the terms down to f are ζ(s, f), and the −⌊q⌋
 *  before them are (−1)ˢ(ζ(s, 1 − f) − ζ(s, 1 − q)), so no term is summed one by one. */
function shiftedToFraction(s: number, q: number): number {
  const fraction = q - Math.floor(q);
  const sign = s % 2 === 0 ? 1 : -1;
  return eulerMaclaurin(s, fraction) + sign * eulerMaclaurin(s, 1 - fraction) - sign * eulerMaclaurin(s, 1 - q);
}

/** The Hurwitz zeta ζ(s, q), as scipy.special.zeta(s, q): s > 1; q at 0 or a negative integer is +∞, and
 *  a negative q is taken only with a whole s (its power is otherwise not real). */
export function hurwitzZeta(s: number, q: number): number {
  if (s === 1) return Number.POSITIVE_INFINITY;
  if (!(s > 1)) return Number.NaN;
  if (isNonPositiveInteger(q)) return Number.POSITIVE_INFINITY;
  if (q < 0 && !Number.isInteger(s)) return Number.NaN;
  return q < SHIFTED_BELOW ? shiftedToFraction(s, q) : eulerMaclaurin(s, q);
}

/** ζ(s) for s < 0 by the reflection ζ(s) = 2·(2π)^(s−1)·sin(πs/2)·Γ(1 − s)·ζ(1 − s), its size in logs
 *  so Γ(1 − s) past a double's range still gives the finite answer. */
function reflectedZeta(s: number): number {
  const sine = sinPi(s / 2);
  if (sine === 0) return 0;
  const gamma = gammaAccurate(1 - s);
  const zetaOfReflection = eulerMaclaurin(1 - s, 1);
  if (Number.isFinite(gamma)) return 2 * Math.pow(TWO_PI, s - 1) * sine * gamma * zetaOfReflection;
  return Math.sign(sine) * 2 * zetaOfReflection * Math.exp((s - 1) * Math.log(TWO_PI) + logAbsGamma(1 - s));
}

/** Riemann's ζ(s), as scipy.special.zeta(s): +∞ at its pole s = 1. */
export function riemannZeta(s: number): number {
  if (s === 1) return Number.POSITIVE_INFINITY;
  return s < 0 ? reflectedZeta(s) : eulerMaclaurin(s, 1);
}

// ψ's roots nearest 0 and ψ there in doubles, as scipy's digamma takes them.
const POSITIVE_ROOT = 1.4616321449683622;
const POSITIVE_ROOT_VALUE = -9.241265521729427e-17;
const NEGATIVE_ROOT = -0.5040830082644554;
const NEGATIVE_ROOT_VALUE = 7.289763902976895e-17;
const POSITIVE_ROOT_REACH = 0.5;
const NEGATIVE_ROOT_REACH = 0.3;
const ROOT_SERIES_TERMS = 100;
const DOUBLE_EPSILON = Number.EPSILON;

/** ψ(x) about a root r: ψ(r) + Σ (−1)ⁿ⁺¹ ζ(n + 1, r)(x − r)ⁿ, so ψ near its root keeps its digits. */
function digammaAboutRoot(x: number, root: number, rootValue: number): number {
  const state = { sum: rootValue, coefficient: -1 };
  const offset = x - root;
  for (let n = 1; n < ROOT_SERIES_TERMS; n += 1) {
    state.coefficient *= -offset;
    const term = state.coefficient * hurwitzZeta(n + 1, root);
    state.sum += term;
    if (Math.abs(term) < DOUBLE_EPSILON * Math.abs(state.sum)) break;
  }
  return state.sum;
}

/** ψ(x) away from its roots: the recurrence and series above 0, ψ(1 − x) − π·cot(πx) below. */
function digammaAwayFromRoots(x: number): number {
  if (x > 0) return digammaOfPositive(x);
  return digammaOfPositive(1 - x) - (Math.PI * cosPi(x)) / sinPi(x);
}

/** The digamma ψ(x) = Γ′(x)/Γ(x), as scipy.special.digamma: NaN at 0 and the negative integers, its poles. */
export function digammaReal(x: number): number {
  if (isNonPositiveInteger(x)) return Number.NaN;
  if (Math.abs(x - NEGATIVE_ROOT) < NEGATIVE_ROOT_REACH) return digammaAboutRoot(x, NEGATIVE_ROOT, NEGATIVE_ROOT_VALUE);
  if (Math.abs(x - POSITIVE_ROOT) < POSITIVE_ROOT_REACH) return digammaAboutRoot(x, POSITIVE_ROOT, POSITIVE_ROOT_VALUE);
  return digammaAwayFromRoots(x);
}

// The largest n whose n! is a finite double: past it ψ⁽ⁿ⁾ is taken by Stirling's series, so Qₙ is not formed.
const LARGEST_FINITE_FACTORIAL = 170;

const SMALLEST_NORMAL = 2 ** -1022;
// Below this a ζ's last digits come from terms that may be subnormal, so its sum is taken scaled.
const SCALED_BELOW = SMALLEST_NORMAL / Number.EPSILON;

/** n!·h·(ζ(n + 1, x)·xⁿ⁺¹)·h with h = x^(−(n + 1)/2), for x > 0: no premature underflow to zero where the answer is a normal double. */
function scaledFactorialZeta(n: number, x: number, factorial: number): number {
  const halfPower = Math.pow(x, -(n + 1) / 2);
  return factorial * halfPower * scaledHurwitz(n + 1, x) * halfPower;
}

/** (−1)ⁿ⁺¹ n! ζ(n + 1, x), the polygamma as scipy sums it, scaled where ζ nears the subnormal doubles but n!·ζ need not. */
function polygammaBySum(n: number, x: number): number {
  const factorial = gammaAccurate(n + 1);
  const zeta = hurwitzZeta(n + 1, x);
  const size = x > 0 && zeta < SCALED_BELOW && Number.isFinite(factorial) ? scaledFactorialZeta(n, x, factorial) : factorial * zeta;
  return (n % 2 === 0 ? -1 : 1) * size;
}

// Within the reflection's rounding of the largest double: there only the sum, of one-signed terms beside a pole,
// tells a value that fits from one past the doubles.
const NEAR_LARGEST = Number.MAX_VALUE * (1 - 1e-12);

// Qₖ = Pₖ/k!, cot⁽ᵏ⁾'s polynomial in c = cot(y) over k! (P₀ = c, Pₖ₊₁ = −(1 + c²)Pₖ′), kept once formed: Pₖ's own
// coefficients pass the doubles before k reaches the factorial cap, and Qₖ's stay near (4/π)ᵏ.
const cotRows: number[][] = [[0, 1]];

/** Qₙ's coefficients, forming the rows up to n that are not yet kept. */
function cotRow(n: number): readonly number[] {
  while (cotRows.length <= n) {
    const order = cotRows.length;
    const previous = cotRows[order - 1] ?? [];
    const derivative = previous.slice(1).map((coefficient, k) => (k + 1) * coefficient);
    cotRows.push(Array.from({ length: previous.length + 1 }, (_, k) => -((derivative[k] ?? 0) + (derivative[k - 2] ?? 0)) / order));
  }
  return cotRows[n] ?? [];
}

/** cot⁽ⁿ⁾(y)/n! from c = cot(y): Qₙ's terms share one sign, so it is summed without cancelling. */
const cotDerivativeOverFactorial = (n: number, cot: number): number => cotRow(n).reduceRight((sum, coefficient) => sum * cot + coefficient, 0);

/** ψ⁽ⁿ⁾(x) for x < 0 by the reflection ψ⁽ⁿ⁾(x) = (−1)ⁿψ⁽ⁿ⁾(1 − x) − πⁿ⁺¹cot⁽ⁿ⁾(πx): the sum's terms about
 *  x's poles cancel to far below their size, the reflection's two parts do not. The sum where it nears overflow. */
function reflectedPolygamma(n: number, x: number): number {
  const cot = cosPi(x) / sinPi(x);
  const cotPart = Math.PI ** (n + 1) * cotDerivativeOverFactorial(n, cot) * gammaAccurate(n + 1);
  const reflected = (n % 2 === 0 ? 1 : -1) * polygammaBySum(n, 1 - x) - cotPart;
  return Math.abs(reflected) < NEAR_LARGEST ? reflected : polygammaBySum(n, x);
}

/** ψ⁽ⁿ⁾(x) past n = 170, where n! is not a double: below 0 the term at x's nearest pole is past the doubles too, but
 *  at a half-integer it cancels its mirror's for an even n, so there ψ⁽ⁿ⁾(x) = ψ⁽ⁿ⁾(1 − x). NaN from 2^53 up, where
 *  n + 1 is no longer a double apart from n. */
function pastFactorialPolygamma(n: number, x: number): number {
  if (n > Number.MAX_SAFE_INTEGER || !Number.isFinite(x)) return Number.NaN;
  if (x > 0) return highOrderPolygamma(n, x);
  return n % 2 === 0 && Number.isInteger(x + HALF) ? highOrderPolygamma(n, 1 - x) : polygammaBySum(n, x);
}

/** ψ⁽ⁿ⁾(x), as scipy.special.polygamma: ψ for n = 0, else (−1)ⁿ⁺¹ n! ζ(n + 1, x), by reflection below 0, scaled where ζ underflows
 *  and by Stirling's series where n! overflows; NaN for a negative or fractional n and at the poles. */
export function polygamma(n: number, x: number): number {
  if (!Number.isInteger(n) || n < 0 || isNonPositiveInteger(x)) return Number.NaN;
  if (n === 0) return digammaReal(x);
  if (n > LARGEST_FINITE_FACTORIAL) return pastFactorialPolygamma(n, x);
  return x < 0 ? reflectedPolygamma(n, x) : polygammaBySum(n, x);
}
