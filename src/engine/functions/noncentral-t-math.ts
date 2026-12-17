/**
 * The noncentral t distribution's CDF, P(T ≤ t) for ν degrees of freedom and noncentrality δ, as
 * scipy's nctdtr (and closer than it for a large δ, where it loses digits). For t ≥ 0 it is
 * Φ(−δ) + ½ Σᵢ [Pᵢ I_x(i + ½, ν/2) + Qᵢ I_x(i + 1, ν/2)] with
 * x = t² / (t² + ν), Pᵢ the Poisson(δ²/2) weights and Qᵢ = e^(−δ²/2) (δ²/2)ⁱ δ / (√2 Γ(i + 3/2))
 * (Benton and Krishnamoorthy, 2003); a negative t is the mirror 1 − F(−t; ν, −δ). Each incomplete
 * beta is computed on its own, and the terms are summed outward from the Poisson mode until their
 * weights no longer reach the sum. For a large δ the terms spread too wide to sum, and the CDF is
 * the integral over the normal part instead. Pure.
 */

import { poissonTerm } from "./binomialTerm";
import { normalCdf, normalDensity } from "./distribution-math";
import { integrate } from "./quadrature";
import { logsOfRatioShare } from "./ratio-share-math";
import { regularizedBetaFromLogs, regularizedGammaUpper } from "./special-functions";

const EPSILON = Number.EPSILON / 2;
// Past this many terms either side of the mode the weights are below any double's last digit.
const MAX_TERMS = 1_000_000;
// Past this δ²/2 the series needs tens of thousands of terms (they spread as √(δ²/2)), and the
// integral over the normal part is taken instead.
const LARGEST_SERIES_HALF_LAMBDA = 10_000;
// The normal density past this many standard deviations is below the smallest double.
const Z_REACH = 39;
// How many of its widths either side of its middle the chi-square tail's fall from 1 to 0 is split
// at, and where the normal density is: the integrand's mass sits where the two meet.
const FALL_WIDTHS = [-8, -2, 0, 2, 8];
const NORMAL_BREAKS = [-8, -4, -2, 0, 2, 4, 8];
const INTEGRAL_TOLERANCE = 1e-15;

interface Series {
  logX: number;
  logComplement: number;
  halfDf: number;
  halfLambda: number;
  delta: number;
}

/** The weights of the i-th term: Pᵢ = e^(−λ) λⁱ / i! and |Qᵢ| = e^(−λ) λ^(i+½) / Γ(i + 3/2), as Poisson
 *  terms (the second at i + ½) so that a large λ keeps their digits. */
function weights({ halfLambda, delta }: Series, i: number): { p: number; q: number } {
  return { p: poissonTerm(i, halfLambda), q: delta === 0 ? 0 : poissonTerm(i + 0.5, halfLambda) };
}

const beta = (series: Series, a: number): number => regularizedBetaFromLogs(series.logX, series.logComplement, a, series.halfDf);

/** The i-th term and the most it could be (its weights, each incomplete beta at most 1). */
function term(series: Series, i: number): { value: number; bound: number } {
  const { p, q } = weights(series, i);
  const qTerm = q === 0 ? 0 : Math.sign(series.delta) * q * beta(series, i + 1);
  return { value: p * beta(series, i + 0.5) + qTerm, bound: p + q };
}

/** The terms from `start` on by `step` (+1 or −1), added to `total` until one's bound no longer
 *  reaches the answer, `base` + the total. */
function sumOutward(series: Series, start: number, step: number, sums: { base: number; total: number }): number {
  const state = { total: sums.total, i: start, steps: 0 };
  while (state.i >= 0 && state.steps < MAX_TERMS) {
    const { value, bound } = term(series, state.i);
    state.total += value;
    if (bound <= EPSILON * Math.abs(sums.base + state.total)) break;
    state.i += step;
    state.steps += 1;
  }
  return state.total;
}

/** P(T ≤ t) for t > 0 as Φ(−δ) + ∫ φ(z) P(χ²_ν ≥ ν ((z + δ) / t)²) dz over z > −δ: T ≤ t is Z + δ ≤ t √(χ²_ν / ν). */
function cdfByIntegral(t: number, df: number, delta: number): number {
  const low = Math.max(-delta, -Z_REACH);
  if (low >= Z_REACH) return normalCdf(-delta);
  const chiSquareAbove = (z: number): number => regularizedGammaUpper(df / 2, (df / 2) * ((z + delta) / t) ** 2);
  const [middle, width] = [t - delta, t * Math.sqrt(2 / df)];
  const inside = [...FALL_WIDTHS.map((widths) => middle + widths * width), ...NORMAL_BREAKS].filter((z) => z > low && z < Z_REACH);
  const breaks = [low, ...inside.toSorted((a, b) => a - b), Z_REACH];
  return normalCdf(-delta) + integrate((z) => normalDensity(z) * chiSquareAbove(z), breaks, INTEGRAL_TOLERANCE);
}

/** P(T ≤ t) for t ≥ 0: twice Φ(−δ) and the series, halved; by the integral when δ is large. */
function cdfAtOrAboveZero(t: number, df: number, delta: number): number {
  const base = 2 * normalCdf(-delta);
  if (t === 0) return base / 2;
  const halfLambda = (delta * delta) / 2;
  if (halfLambda > LARGEST_SERIES_HALF_LAMBDA) return cdfByIntegral(t, df, delta);
  const { logX, logComplement } = logsOfRatioShare(2 * Math.log(t) - Math.log(df));
  const series = { logX, logComplement, halfDf: df / 2, halfLambda, delta };
  const mode = Math.floor(halfLambda);
  const upward = sumOutward(series, mode, 1, { base, total: 0 });
  return (base + sumOutward(series, mode - 1, -1, { base, total: upward })) / 2;
}

/** A probability whose sum rounded a last bit past 0 or 1, brought back inside. */
const withinZeroAndOne = (value: number): number => Math.min(1, Math.max(0, value));

/** P(T ≤ t) for the noncentral t with `df` degrees of freedom and noncentrality `delta`. */
export const noncentralTCdf = (t: number, df: number, delta: number): number =>
  withinZeroAndOne(t >= 0 ? cdfAtOrAboveZero(t, df, delta) : 1 - cdfAtOrAboveZero(-t, df, -delta));
