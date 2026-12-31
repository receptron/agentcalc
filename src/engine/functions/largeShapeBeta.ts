/**
 * The regularized incomplete beta for two large shapes near the mean, by Temme's asymptotic expansion as
 * Didonato & Morris give it (ACM TOMS 18(3), 1992, Algorithm 708, procedure BASYM). The continued fraction there needs on the order of √a terms and its front
 * factor loses digits as the shapes grow; this expansion is a sum of scaled erfc terms whose coefficients
 * come from a recurrence, each step a power of 1/√min(a, b) smaller.
 */

import { SMALLEST_NORMAL } from "../decimalText";
import { log1pmx } from "./log1pmx";
import { scaledExp } from "./subnormal-target-math";

const TWO_OVER_SQRT_PI = 2 / Math.sqrt(Math.PI);
const ONE_OVER_TWO_SQRT_2 = 1 / (2 * Math.SQRT2);
// The most terms of the expansion taken (even), as in TOMS 708.
const MAX_ORDER = 20;
const TOLERANCE = 1e-15;
// A subnormal exponential would round on the subnormals' grid at each product after it; it is taken raised by this
// and lowered once at the end. A normal one keeps main's products.
const SUBNORMAL_RAISE = 2 ** 64;
// TOMS 708's region: both shapes above this, and λ within this fraction of the smaller.
const MIN_SHAPE = 100;
const LAMBDA_FRACTION = 0.03;

/** The coefficients of the expansion, carried from one order to the next. */
interface Coefficients {
  a0: number[];
  c: number[];
  d: number[];
}

/** Whether both shapes are past TOMS 708's least, so its expansion is taken near a / (a + b). */
export const hasLargeShapes = (a: number, b: number): boolean => Math.min(a, b) > MIN_SHAPE;

/** Whether TOMS 708 takes the expansion: both shapes large and x near a / (a + b). */
export function isNearBetaMean(a: number, b: number, lambda: number): boolean {
  return hasLargeShapes(a, b) && Number.isFinite(lambda) && Math.abs(lambda) <= LAMBDA_FRACTION * Math.min(a, b);
}

/** bᵢ and then cᵢ, dᵢ for order i, from the a0 known so far (TOMS 708's inner loops). */
function extendCoefficients(i: number, coefficients: Coefficients): void {
  const { a0, c, d } = coefficients;
  const r = (i + 1) * -0.5;
  const b0: number[] = [r * (a0[0] ?? 0)];
  for (let m = 2; m <= i; m += 1) {
    const bsum = Array.from({ length: m - 1 }, (_, index) => index + 1).reduce(
      (sum, j) => sum + (j * r - (m - j)) * (a0[j - 1] ?? 0) * (b0[m - j - 1] ?? 0),
      0,
    );
    b0[m - 1] = r * (a0[m - 1] ?? 0) + bsum / m;
  }
  c[i - 1] = (b0[i - 1] ?? 0) / (i + 1);
  const dsum = Array.from({ length: i - 1 }, (_, index) => index + 1).reduce((sum, j) => sum + (d[i - j - 1] ?? 0) * (c[j - 1] ?? 0), 0);
  d[i - 1] = -(dsum + (c[i - 1] ?? 0));
}

interface ShapeTerms {
  h: number;
  r0: number;
  r1: number;
  w0: number;
}

/** The shape quantities: h the smaller over the larger, and the start of the 1/√ series. */
function shapeTerms(a: number, b: number): ShapeTerms {
  const h = a < b ? a / b : b / a;
  const r0 = 1 / (h + 1);
  const r1 = (b - a) / Math.max(a, b);
  const w0 = 1 / (Math.sqrt(Math.min(a, b)) * Math.sqrt(h + 1));
  return { h, r0, r1, w0 };
}

/** Σ of the expansion's terms after the first, for these shapes and z0 = √f. */
function expansionSum(a: number, b: number, z0: number, scaledErfc: number): number {
  const shape = shapeTerms(a, b);
  const { r1, w0 } = shape;
  const coefficients: Coefficients = { a0: [r1 * (2 / 3)], c: [], d: [] };
  coefficients.c[0] = (coefficients.a0[0] ?? 0) * -0.5;
  coefficients.d[0] = -(coefficients.c[0] ?? 0);
  const z2 = 2 * z0 * z0;
  const state = { j0: (0.5 / TWO_OVER_SQRT_PI) * scaledErfc, j1: ONE_OVER_TWO_SQRT_2, hn: 1, s: 1, w: w0, znm1: z0 / ONE_OVER_TWO_SQRT_2 / 2, zn: z2, sum: 0 };
  state.sum = state.j0 + (coefficients.d[0] ?? 0) * w0 * state.j1;
  for (let n = 2; n <= MAX_ORDER; n += 2) {
    if (addOrder(n, shape, z2, coefficients, state)) break;
  }
  return state.sum;
}

/** The running quantities of the expansion. */
interface ExpansionState {
  j0: number;
  j1: number;
  hn: number;
  s: number;
  w: number;
  znm1: number;
  zn: number;
  sum: number;
}

/** Adds orders n and n + 1 to the sum; true once they no longer change it. */
function addOrder(n: number, { h, r0, r1, w0 }: ShapeTerms, z2: number, coefficients: Coefficients, state: ExpansionState): boolean {
  state.hn *= h * h;
  coefficients.a0[n - 1] = (r0 * 2 * (h * state.hn + 1)) / (n + 2);
  state.s += state.hn;
  coefficients.a0[n] = (r1 * 2 * state.s) / (n + 3);
  extendCoefficients(n, coefficients);
  extendCoefficients(n + 1, coefficients);
  state.j0 = ONE_OVER_TWO_SQRT_2 * state.znm1 + (n - 1) * state.j0;
  state.j1 = ONE_OVER_TWO_SQRT_2 * state.zn + n * state.j1;
  state.znm1 *= z2;
  state.zn *= z2;
  state.w *= w0;
  const t0 = (coefficients.d[n - 1] ?? 0) * state.w * state.j0;
  state.w *= w0;
  const t1 = (coefficients.d[n] ?? 0) * state.w * state.j1;
  state.sum += t0 + t1;
  return Math.abs(t0) + Math.abs(t1) <= TOLERANCE * state.sum;
}

/** scale · I_x(a, b) for large a, b with λ = (a + b)(1 − x) − b ≥ 0 (x at or below the mean). `stirlingDifference`
 *  is δ(a) + δ(b) − δ(a + b), δ the Stirling series remainder, and `scaledErfc` is e^(z²)·erfc(z). The scale, a power
 *  of 2, goes into e^(−f) before it is rounded. */
export function betaNearMean(a: number, b: number, lambda: number, stirlingDifference: number, scaledErfc: (z: number) => number, scale = 1): number {
  const f = -a * log1pmx(-lambda / a) - b * log1pmx(lambda / b);
  const plain = scaledExp(-f, scale);
  const raise = plain < SMALLEST_NORMAL && Number.isFinite(scale * SUBNORMAL_RAISE) ? SUBNORMAL_RAISE : 1;
  const t = raise === 1 ? plain : scaledExp(-f, scale * raise);
  if (t === 0) return 0;
  const z0 = Math.sqrt(f);
  return (TWO_OVER_SQRT_PI * t * Math.exp(-stirlingDifference) * expansionSum(a, b, z0, scaledErfc(z0))) / raise;
}
