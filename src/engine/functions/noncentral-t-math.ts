/**
 * The noncentral t distribution's CDF, P(T ≤ t) for ν degrees of freedom and noncentrality δ, as
 * scipy's nctdtr. For t ≥ 0 it is Φ(−δ) + ½ Σᵢ [Pᵢ I_x(i + ½, ν/2) + Qᵢ I_x(i + 1, ν/2)] with
 * x = t² / (t² + ν), Pᵢ the Poisson(δ²/2) weights and Qᵢ = e^(−δ²/2) (δ²/2)ⁱ δ / (√2 Γ(i + 3/2))
 * (Benton and Krishnamoorthy, 2003); a negative t is the mirror 1 − F(−t; ν, −δ). Each incomplete
 * beta is computed on its own, and the terms are summed outward from the Poisson mode until their
 * weights no longer reach the sum. Pure.
 */

import { logsOfRatioShare, normalCdf } from "./distribution-math";
import { logGamma, regularizedBetaFromLogs } from "./special-functions";

const EPSILON = Number.EPSILON / 2;
const HALF_LN_2 = Math.LN2 / 2;
// Past this many terms either side of the mode the weights are below any double's last digit.
const MAX_TERMS = 1_000_000;

interface Series {
  logX: number;
  logComplement: number;
  halfDf: number;
  halfLambda: number;
  delta: number;
}

/** ln of e^(−λ) λⁱ, the Poisson weight before its i!, for λ = δ²/2 (0 at i = 0 for λ = 0). */
const logPoissonNumerator = ({ halfLambda }: Series, i: number): number => (i === 0 ? -halfLambda : -halfLambda + i * Math.log(halfLambda));

/** The weights of the i-th term: Pᵢ and |Qᵢ|. */
function weights(series: Series, i: number): { p: number; q: number } {
  const log = logPoissonNumerator(series, i);
  const q = series.delta === 0 ? 0 : Math.exp(log + Math.log(Math.abs(series.delta)) - HALF_LN_2 - logGamma(i + 1.5));
  return { p: Math.exp(log - logGamma(i + 1)), q };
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

/** P(T ≤ t) for t ≥ 0: twice Φ(−δ) and the series, halved. */
function cdfAtOrAboveZero(t: number, df: number, delta: number): number {
  const base = 2 * normalCdf(-delta);
  if (t === 0) return base / 2;
  const halfLambda = (delta * delta) / 2;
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
