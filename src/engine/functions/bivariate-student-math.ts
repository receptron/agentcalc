/**
 * P(X ≤ h, Y ≤ k) for a standard bivariate Student t with correlation r: for a whole number ν of degrees of
 * freedom up to a cap by Genz's BVTL (Dunnett & Sobel's finite series, one term per two degrees of freedom),
 * otherwise by adaptive quadrature of Y's conditional chance over X's probability scale. Pure.
 */

import { studentCdf, studentCdfFromBeta } from "./distribution-math";
import { integrandStudentQuantile } from "./integrand-quantile-math";
import { integrate } from "./quadrature";

const TWO_PI = 2 * Math.PI;
// Genz's margin: an angle only rounding puts below 0 is 0, not a turn short of 1.
const ROUNDED_BELOW_ZERO = -10 * Number.EPSILON;

/** The incomplete-beta ratios the series steps: x for the h side given k, and for the k side given h. */
interface SeriesState {
  hSide: number;
  kSide: number;
}

interface BivariateT {
  h: number;
  k: number;
  r: number;
  df: number;
}

/** Each side's x = (h − rk)² / ((h − rk)² + (1 − r²)(ν + k²)) and its sign. */
function sidesOf({ h, k, r, df }: BivariateT): { x: SeriesState; sign: SeriesState } {
  const oneLessSquare = 1 - r * r;
  const hGap = h - r * k;
  const kGap = k - r * h;
  const x = { hSide: hGap ** 2 / (hGap ** 2 + oneLessSquare * (df + k * k)), kSide: kGap ** 2 / (kGap ** 2 + oneLessSquare * (df + h * h)) };
  return { x, sign: { hSide: Math.sign(hGap), kSide: Math.sign(kGap) } };
}

/** One series of the even case for one side: Σ over j of its gamma term times (1 + sign · beta term). */
function evenSide(t: number, df: number, x: number, sign: number): number {
  const state = {
    gamma: t / Math.sqrt(16 * (df + t * t)),
    beta: (2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x))) / Math.PI,
    step: (2 * Math.sqrt(x * (1 - x))) / Math.PI,
  };
  const terms = Array.from({ length: df / 2 }, (_, at) => at + 1);
  return terms.reduce((total, j) => {
    const term = state.gamma * (1 + sign * state.beta);
    state.beta += state.step;
    state.step = (2 * j * state.step * (1 - x)) / (2 * j + 1);
    state.gamma = (state.gamma * (2 * j - 1)) / (2 * j * (1 + (t * t) / df));
    return total + term;
  }, 0);
}

/** The odd case's series for one side. */
function oddSide(t: number, df: number, x: number, sign: number): number {
  const root = Math.sqrt(x);
  const state = { gamma: t / (TWO_PI * Math.sqrt(df) * (1 + (t * t) / df)), beta: root, step: root };
  const terms = Array.from({ length: (df - 1) / 2 }, (_, at) => at + 1);
  return terms.reduce((total, j) => {
    const term = state.gamma * (1 + sign * state.beta);
    state.step = ((2 * j - 1) * state.step * (1 - x)) / (2 * j);
    state.beta += state.step;
    state.gamma = (state.gamma * 2 * j) / ((2 * j + 1) * (1 + (t * t) / df));
    return total + term;
  }, 0);
}

/** The odd case's leading angle term, folded into [0, 1). */
function oddLead({ h, k, r, df }: BivariateT): number {
  const root = Math.sqrt(h * h + k * k - 2 * r * h * k + df * (1 - r * r));
  const hkr = h * k + r * df;
  const hkLess = h * k - df;
  const sum = h + k;
  const angle = Math.atan2(-Math.sqrt(df) * (hkLess * root + sum * hkr), hkLess * hkr - df * sum * root) / TWO_PI;
  return angle < ROUNDED_BELOW_ZERO ? angle + 1 : angle;
}

/** P(X ≤ h, Y ≤ k) by the series, −1 < r < 1 and ν a whole number from 1 up. */
function seriesCdf(h: number, k: number, r: number, df: number): number {
  const problem = { h, k, r, df };
  const { x, sign } = sidesOf(problem);
  const even = df % 2 === 0;
  const lead = even ? Math.atan2(Math.sqrt(1 - r * r), -r) / TWO_PI : oddLead(problem);
  const side = even ? evenSide : oddSide;
  return lead + side(h, df, x.kSide, sign.kSide) + side(k, df, x.hSide, sign.hSide);
}

// The series has a term per two degrees of freedom; past this the quadrature is cheaper.
const SERIES_DF_CAP = 1000;
const QUADRATURE_RELATIVE = 1e-12;
// The probability scale is kept off its ends, where X's quantile is infinite: the mass there is below rounding.
const SMALLEST_SHARE = Number.MIN_VALUE;
const LARGEST_SHARE = 1 - Number.EPSILON / 2;
// X is held to this size, so that its square stays finite for a heavy-tailed t whose quantile passes the largest double.
const LARGEST_DRAW = Math.sqrt(Number.MAX_VALUE) / 2;

/** ∫ over u from 0 to T_ν(h) of P(Y ≤ k | X = T_ν⁻¹(u)): given X = s, Y − rs over √(1 − r²) is a t with ν + 1 degrees
 *  of freedom scaled by √((ν + s²)/(ν + 1)). */
function quadratureCdf(h: number, k: number, r: number, df: number): number {
  const spread = Math.sqrt(1 - r * r);
  const conditional = (u: number): number => {
    const drawn = integrandStudentQuantile(Math.min(LARGEST_SHARE, Math.max(SMALLEST_SHARE, u)), df);
    const s = Math.max(-LARGEST_DRAW, Math.min(LARGEST_DRAW, drawn));
    return studentCdfFromBeta(((k - r * s) / spread) * Math.sqrt((df + 1) / (df + s * s)), df + 1);
  };
  return integrate(conditional, [0, studentCdf(h, df)], QUADRATURE_RELATIVE);
}

/** P(X ≤ h, Y ≤ k) for standard t variables with correlation r, −1 < r < 1, and ν > 0 degrees of freedom. */
export function bivariateStudentCdf(h: number, k: number, r: number, df: number): number {
  const p = Number.isInteger(df) && df <= SERIES_DF_CAP ? seriesCdf(h, k, r, df) : quadratureCdf(h, k, r, df);
  return Math.min(1, Math.max(0, p));
}
