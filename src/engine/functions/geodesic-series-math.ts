/**
 * The series of Karney's geodesic solution to sixth order in the third flattening (GeographicLib, Charles
 * Karney, MIT licence; transcribed from geographiclib 2.1's geodesic.py): the distance and reduced-length
 * integrals A1, C1, A2, C2, the longitude integral A3, C3, their Clenshaw sums, and the astroid root that
 * starts the search for a nearly antipodal pair.
 */

import { polynomialAt } from "./geodesic-angles-math";

const ORDER = 6;
const HALF_ORDER = ORDER / 2;

// Each block: the coefficients of a polynomial in ε² (or n), then its divisor.
const A1_COEFFICIENTS = [1, 4, 64, 0, 256];
const C1_COEFFICIENTS = [-1, 6, -16, 32, -9, 64, -128, 2048, 9, -16, 768, 3, -5, 512, -7, 1280, -7, 2048];
const A2_COEFFICIENTS = [-11, -28, -192, 0, 256];
const C2_COEFFICIENTS = [1, 2, 16, 32, 35, 64, 384, 2048, 15, 80, 768, 7, 35, 512, 63, 1280, 77, 2048];
const A3_COEFFICIENTS = [-3, 128, -2, -3, 64, -1, -3, -1, 16, 3, -1, -2, 8, 1, -1, 2, 1, 1];
const C3_COEFFICIENTS = [
  3, 128, 2, 5, 128, -1, 3, 3, 64, -1, 0, 1, 8, -1, 1, 4, 5, 256, 1, 3, 128, -3, -2, 3, 64, 1, -3, 2, 32, 7, 512, -10, 9, 384, 5, -9, 5, 192, 7, 512, -14, 7,
  512, 21, 2560,
];

/** _A1m1f: A1 − 1. */
export function a1Minus1(eps: number): number {
  const t = polynomialAt(HALF_ORDER, A1_COEFFICIENTS, 0, eps * eps) / (A1_COEFFICIENTS[HALF_ORDER + 1] ?? 1);
  return (t + eps) / (1 - eps);
}

/** _A2m1f: A2 − 1. */
export function a2Minus1(eps: number): number {
  const t = polynomialAt(HALF_ORDER, A2_COEFFICIENTS, 0, eps * eps) / (A2_COEFFICIENTS[HALF_ORDER + 1] ?? 1);
  return (t - eps) / (1 + eps);
}

/** _C1f and _C2f: the coefficients c[1..6] (c[0] unused, 0) of a series in ε, each a polynomial in ε² over its divisor. */
function epsSeries(coefficients: readonly number[], eps: number): number[] {
  const state = { offset: 0, power: eps };
  const terms = Array.from({ length: ORDER }, (_, at) => {
    const degree = Math.floor((ORDER - at - 1) / 2);
    const term = (state.power * polynomialAt(degree, coefficients, state.offset, eps * eps)) / (coefficients[state.offset + degree + 1] ?? 1);
    state.offset += degree + 2;
    state.power *= eps;
    return term;
  });
  return [0, ...terms];
}

export const c1Series = (eps: number): number[] => epsSeries(C1_COEFFICIENTS, eps);
export const c2Series = (eps: number): number[] => epsSeries(C2_COEFFICIENTS, eps);

/** _A3coeff: A3's coefficients in ε, each a polynomial in n. */
export function a3Coefficients(n: number): number[] {
  const state = { offset: 0 };
  return Array.from({ length: ORDER }, (_, at) => {
    const power = ORDER - 1 - at;
    const degree = Math.min(ORDER - power - 1, power);
    const value = polynomialAt(degree, A3_COEFFICIENTS, state.offset, n) / (A3_COEFFICIENTS[state.offset + degree + 1] ?? 1);
    state.offset += degree + 2;
    return value;
  });
}

/** _C3coeff: C3's coefficients for c[1..5], powers of ε from the highest down, each a polynomial in n. */
export function c3Coefficients(n: number): number[] {
  const state = { offset: 0 };
  return Array.from({ length: ORDER - 1 }, (_, index) => index + 1).flatMap((l) =>
    Array.from({ length: ORDER - l }, (_, at) => {
      const power = ORDER - 1 - at;
      const degree = Math.min(ORDER - power - 1, power);
      const value = polynomialAt(degree, C3_COEFFICIENTS, state.offset, n) / (C3_COEFFICIENTS[state.offset + degree + 1] ?? 1);
      state.offset += degree + 2;
      return value;
    }),
  );
}

/** _A3f: A3 at ε. */
export const a3At = (a3: readonly number[], eps: number): number => polynomialAt(ORDER - 1, a3, 0, eps);

/** _C3f: c[1..5] (c[0] unused, 0) at ε. */
export function c3At(c3: readonly number[], eps: number): number[] {
  const state = { offset: 0, power: 1 };
  const terms = Array.from({ length: ORDER - 1 }, (_, at) => {
    const degree = ORDER - at - 2;
    state.power *= eps;
    const term = state.power * polynomialAt(degree, c3, state.offset, eps);
    state.offset += degree + 1;
    return term;
  });
  return [0, ...terms];
}

/** _SinCosSeries: Σ c[k] sin(2kx) (sine series) or Σ c[k] cos((2k+1)x), by Clenshaw summation from the top. */
export function sinCosSeries(sine: boolean, sinx: number, cosx: number, c: readonly number[]): number {
  const twiceCos = 2 * (cosx - sinx) * (cosx + sinx);
  const start = c.length;
  const count = start - (sine ? 1 : 0);
  const odd = count % 2 === 1;
  const sums = Array.from({ length: Math.floor(count / 2) }, (_, pair) => start - (odd ? 1 : 0) - 2 * pair).reduce(
    ({ y0, y1 }, k) => {
      const next1 = twiceCos * y0 - y1 + (c[k - 1] ?? 0);
      return { y1: next1, y0: twiceCos * next1 - y0 + (c[k - 2] ?? 0) };
    },
    { y0: odd ? (c[start - 1] ?? 0) : 0, y1: 0 },
  );
  return sine ? 2 * sinx * cosx * sums.y0 : cosx * (sums.y0 - sums.y1);
}

/** _Astroid: the positive root k of k⁴ + 2k³ − (x² + y² − 1)k² − 2y²k − y² = 0. */
export function astroid(x: number, y: number): number {
  const p = x * x;
  const q = y * y;
  const r = (p + q - 1) / 6;
  if (q === 0 && r <= 0) return 0;
  const u = astroidU((p * q) / 4, r);
  const v = Math.sqrt(u * u + q);
  const uv = u < 0 ? q / (v - u) : u + v;
  const w = (uv - q) / (2 * v);
  return uv / (Math.sqrt(uv + w * w) + w);
}

function astroidU(s: number, r: number): number {
  const r2 = r * r;
  const r3 = r * r2;
  const disc = s * (s + 2 * r3);
  if (disc < 0) return r + 2 * r * Math.cos(Math.atan2(Math.sqrt(-disc), -(s + r3)) / 3);
  const t3 = s + r3 + (s + r3 < 0 ? -Math.sqrt(disc) : Math.sqrt(disc));
  const t = Math.sign(t3) * Math.abs(t3) ** (1 / 3);
  return r + t + (t === 0 ? 0 : r2 / t);
}
