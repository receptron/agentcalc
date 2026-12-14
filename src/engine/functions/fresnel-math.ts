/**
 * FRESNEL's numerics: S(x) = ∫₀ˣ sin(πt²/2) dt and C(x) = ∫₀ˣ cos(πt²/2) dt (scipy.special.fresnel). Below
 * |x| = 4.75 from their power series (A&S 7.3.11–7.3.12), summed in double-double, since at the top of
 * that range the terms are e^35 times the answer; from it on through the auxiliary functions f and g and
 * their asymptotic series (A&S 7.3.9–7.3.10, 7.3.27–7.3.28), whose least term is then below e^(−πx²/2).
 * The phase πx²/2 is reduced exactly: x² as an exact pair, its high part taken modulo 4. Both are odd. Pure.
 */

import { ddAdd, ddDivideBy, ddMultiply, ddOf, ddProduct, ddValue, type DoubleDouble } from "./double-double-math";

export interface FresnelValues {
  s: number;
  c: number;
}

const HALF_PI: DoubleDouble = { hi: 1.5707963267948966, lo: 6.123233995736766e-17 };
const SERIES_BELOW = 4.75;
const MAX_TERMS = 300;
const NEGLIGIBLE = 2 ** -110;
const ASYMPTOTIC_TERMS = 80;
const ASYMPTOTIC_NEGLIGIBLE = 1e-18;
// Past this the asymptotic terms, about 1/(πx), are below half an ulp of 0.5, so both integrals are 0.5.
const SETTLED_ABOVE = 1e17;
// sin(πt/2) repeats every 4 in t.
const PERIOD = 4;

/** S and C for 0 ≤ x < SERIES_BELOW: Σ (−1)ⁿ wⁿ/n!·x/(2n + 1) over the odd and even n, w = πx²/2. */
function fresnelSeries(x: number): FresnelValues {
  const w = ddMultiply(HALF_PI, ddProduct(x, x));
  const wSquared = ddMultiply(w, w);
  const terms = { c: ddOf(1), s: w };
  const sums = { c: ddOf(x), s: ddDivideBy(ddMultiply(w, ddOf(x)), 3) };
  for (let n = 1; n <= MAX_TERMS; n += 1) {
    terms.c = ddDivideBy(ddDivideBy(ddMultiply(terms.c, wSquared), -(2 * n - 1)), 2 * n);
    terms.s = ddDivideBy(ddDivideBy(ddMultiply(terms.s, wSquared), -(2 * n)), 2 * n + 1);
    const [cTerm, sTerm] = [ddDivideBy(ddMultiply(terms.c, ddOf(x)), 4 * n + 1), ddDivideBy(ddMultiply(terms.s, ddOf(x)), 4 * n + 3)];
    sums.c = ddAdd(sums.c, cTerm);
    sums.s = ddAdd(sums.s, sTerm);
    if (Math.max(Math.abs(cTerm.hi), Math.abs(sTerm.hi)) < NEGLIGIBLE * x) break;
  }
  return { s: ddValue(sums.s), c: ddValue(sums.c) };
}

/** Σ (−1)ᵐ·(first)(first + 2)…/(πx²)^2m: each term from the last by −(a)(a + 2)/(πx²)², while they fall. */
function auxiliarySum(firstFactor: number, piSquare: number): number {
  const state = { term: 1, sum: 1 };
  for (let m = 1; m <= ASYMPTOTIC_TERMS; m += 1) {
    const a = firstFactor + 4 * (m - 1);
    const next = (-state.term * a * (a + 2)) / (piSquare * piSquare);
    if (Math.abs(next) >= Math.abs(state.term)) break;
    state.term = next;
    state.sum += next;
    if (Math.abs(next) < ASYMPTOTIC_NEGLIGIBLE) break;
  }
  return state.sum;
}

/** sin and cos of πx²/2, with x² an exact pair whose high part is taken modulo 4 first. */
function phase(x: number): { sin: number; cos: number } {
  const square = ddProduct(x, x);
  const angle = (square.hi % PERIOD) + square.lo;
  const theta = ddValue(ddMultiply(HALF_PI, ddOf(angle)));
  return { sin: Math.sin(theta), cos: Math.cos(theta) };
}

/** S and C for x ≥ SERIES_BELOW from f and g (A&S 7.3.9–7.3.10). */
function fresnelAsymptotic(x: number): FresnelValues {
  if (x > SETTLED_ABOVE) return { s: 0.5, c: 0.5 };
  const piSquare = Math.PI * x * x;
  const f = auxiliarySum(1, piSquare) / (Math.PI * x);
  const g = auxiliarySum(3, piSquare) / (Math.PI * piSquare * x);
  const { sin, cos } = phase(x);
  return { s: 0.5 - f * cos - g * sin, c: 0.5 + f * sin - g * cos };
}

/** S(x) and C(x); NaN for NaN. */
export function fresnel(x: number): FresnelValues {
  if (Number.isNaN(x)) return { s: Number.NaN, c: Number.NaN };
  const magnitude = Math.abs(x);
  const values = magnitude < SERIES_BELOW ? fresnelSeries(magnitude) : fresnelAsymptotic(magnitude);
  return x < 0 ? { s: -values.s, c: -values.c } : values;
}
