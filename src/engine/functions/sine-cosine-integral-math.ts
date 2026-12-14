/**
 * SICI and SHICHI's numerics (scipy.special.sici and shichi): the sine and cosine integrals
 * Si(x) = ∫₀ˣ sin t/t dt, Ci(x) = γ + ln x + ∫₀ˣ (cos t − 1)/t dt, and their hyperbolic forms Shi and Chi.
 * Near 0 by their power series (A&S 5.2.14, 5.2.16, DLMF 6.6.5–6.6.6); Si and Ci further out from the
 * continued fraction of E₁(ix) = −Ci(x) + i(Si(x) − π/2) (A&S 5.1.22, 5.2.23, evaluated by Lentz's
 * method), past 1E8 from the auxiliary functions' asymptotic series (A&S 5.2.38–5.2.39), and Shi and Chi from (Ei(x) ± E₁(x))/2. Si and Shi are odd; for x < 0, Ci and Chi answer the
 * real part, Ci(|x|) and Chi(|x|), as scipy does. Pure.
 */

import { add, divide, multiply } from "./complex-math";
import type { Complex } from "./complexNumber";
import { exponentialIntegralE1, exponentialIntegralEi } from "./exponential-integral-math";

export interface SineCosineValues {
  sine: number;
  cosine: number;
}

const EULER_GAMMA = 0.5772156649015329;
const MAX_TERMS = 1000;
const EPSILON = 1e-17;
const TINY = 1e-300;
// Lentz's factors settle to 1 within a few roundings; a threshold below that never stops them, and the
// roundings of every step after it pile up in the product.
const SETTLED = Number.EPSILON;
// Si and Ci by their series up to here; by the fraction past it, which is the more accurate for Ci from 2 on.
const CIRCULAR_SERIES_UPTO = 2;
// Shi and Chi by their series (all terms positive) up to here; from Ei and E₁ past it.
const HYPERBOLIC_SERIES_UPTO = 40;

/** Σ sign^k·x^(2k+1)/((2k+1)(2k+1)!) and Σ_{k≥1} sign^k·x^(2k)/(2k(2k)!), for sign −1 (Si, Ci) or +1 (Shi, Chi). */
function seriesParts(x: number, sign: number): { odd: number; even: number } {
  const state = { power: x, odd: x, even: 0 };
  for (let k = 1; k <= MAX_TERMS; k += 1) {
    const evenPower = (state.power * sign * x) / (2 * k);
    const evenTerm = evenPower / (2 * k);
    state.power = (evenPower * x) / (2 * k + 1);
    const oddTerm = state.power / (2 * k + 1);
    state.even += evenTerm;
    state.odd += oddTerm;
    if (Math.abs(oddTerm) <= EPSILON * Math.abs(state.odd) && Math.abs(evenTerm) <= EPSILON * Math.max(Math.abs(state.even), 1)) break;
  }
  return { odd: state.odd, even: state.even };
}

/** E₁(ix) by Lentz's evaluation of e^(−z)/(z + 1 − 1²/(z + 3 − 2²/(z + 5 − …))) at z = ix, x > 0. */
function e1OfImaginary(x: number): Complex {
  const reciprocal = (z: Complex): Complex => divide({ re: 1, im: 0 }, z) ?? { re: 1 / TINY, im: 0 };
  const state = { b: { re: 1, im: x }, c: { re: 1 / TINY, im: 0 }, d: reciprocal({ re: 1, im: x }) };
  const result = { value: state.d };
  for (let i = 1; i <= MAX_TERMS; i += 1) {
    const an = -i * i;
    state.b = add(state.b, { re: 2, im: 0 });
    state.d = reciprocal(add(multiply({ re: an, im: 0 }, state.d), state.b));
    state.c = add(state.b, multiply({ re: an, im: 0 }, reciprocal(state.c)));
    const step = multiply(state.c, state.d);
    result.value = multiply(result.value, step);
    if (Math.abs(step.re - 1) + Math.abs(step.im) <= SETTLED) break;
  }
  return multiply(result.value, { re: Math.cos(x), im: -Math.sin(x) });
}

// From here the auxiliary functions' asymptotic series, to its x^−4 terms, is exact to rounding (the next is
// 6!/x⁶ relative), where Lentz's factors round about 1 without settling.
const AUXILIARY_FROM = 1e8;
// f(x) ≈ (1/x)·Σ (−1)ᵏ(2k)!/x²ᵏ and g(x) ≈ (1/x²)·Σ (−1)ᵏ(2k + 1)!/x²ᵏ (A&S 5.2.38–5.2.39; DLMF 6.12.3–6.12.4).
const F_SERIES = [1, -2, 24];
const G_SERIES = [1, -6, 120];

const inPowers = (coefficients: readonly number[], y: number): number => coefficients.reduceRight((sum, c) => sum * y + c, 0);

/** Si = π/2 − f·cos x − g·sin x and Ci = f·sin x − g·cos x (A&S 5.2.8–5.2.9), for large x. */
function siciAuxiliary(x: number): SineCosineValues {
  const inverse = 1 / x;
  const inverseSquare = inverse * inverse;
  const f = inverse * inPowers(F_SERIES, inverseSquare);
  const g = inverse * inverse * inPowers(G_SERIES, inverseSquare);
  return { sine: Math.PI / 2 - f * Math.cos(x) - g * Math.sin(x), cosine: f * Math.sin(x) - g * Math.cos(x) };
}

function siciPositive(x: number): SineCosineValues {
  if (x >= AUXILIARY_FROM) return siciAuxiliary(x);
  if (x <= CIRCULAR_SERIES_UPTO) {
    const { odd, even } = seriesParts(x, -1);
    return { sine: odd, cosine: EULER_GAMMA + Math.log(x) + even };
  }
  const e1 = e1OfImaginary(x);
  return { sine: Math.PI / 2 + e1.im, cosine: -e1.re };
}

// Past this x, e^x overflows on its own though Shi and Chi ≈ e^x/2x do not until about 715.
const HYPERBOLIC_HALVES_FROM = 700;
const ASYMPTOTIC_NEGLIGIBLE = 1e-17;

/** Shi(x) ≈ Chi(x) ≈ (e^x/2x)·Σ k!/xᵏ (A&S 5.1.51; E₁ is below e^−700 here), e^x applied in halves. */
function shichiLarge(x: number): SineCosineValues {
  const state = { term: 1, sum: 1 };
  for (let k = 1; k < x; k += 1) {
    state.term *= k / x;
    state.sum += state.term;
    if (state.term < ASYMPTOTIC_NEGLIGIBLE * state.sum) break;
  }
  const half = Math.exp(x / 2);
  const value = half * (state.sum / 2 / x) * half;
  return { sine: value, cosine: value };
}

function shichiPositive(x: number): SineCosineValues {
  if (x > HYPERBOLIC_HALVES_FROM) return shichiLarge(x);
  if (x <= HYPERBOLIC_SERIES_UPTO) {
    const { odd, even } = seriesParts(x, 1);
    return { sine: odd, cosine: EULER_GAMMA + Math.log(x) + even };
  }
  const [ei, e1] = [exponentialIntegralEi(x), exponentialIntegralE1(x)];
  return { sine: (ei + e1) / 2, cosine: (ei - e1) / 2 };
}

/** Odd in the sine part, even in the cosine part's real value; −∞ for the cosine part at 0. */
function bySymmetry(x: number, positive: (x: number) => SineCosineValues): SineCosineValues {
  if (Number.isNaN(x)) return { sine: Number.NaN, cosine: Number.NaN };
  if (x === 0) return { sine: x, cosine: Number.NEGATIVE_INFINITY };
  const values = positive(Math.abs(x));
  return x < 0 ? { sine: -values.sine, cosine: values.cosine } : values;
}

/** Si(x) and Ci(x). */
export const sici = (x: number): SineCosineValues => bySymmetry(x, siciPositive);

/** Shi(x) and Chi(x). */
export const shichi = (x: number): SineCosineValues => bySymmetry(x, shichiPositive);
