/**
 * The fixed-interval state smoother of Durbin and Koopman (2012, §4.4), run backwards over what the Kalman
 * filter kept: the mean of each point's state given every observation, as statsmodels' smoothed_state. A
 * missing point passes the smoothing cumulant back through the transition alone.
 */

import type { Filtered, StateSpace } from "./kalman-filter-math";
import type { Matrix } from "./matrix-math";

const dot = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, i) => sum + value * (right[i] ?? 0), 0);

/** Mᵀ·v for a sparse transition M. */
function transitionTransposeTimes(model: StateSpace, vector: readonly number[]): number[] {
  const out = vector.map(() => 0);
  model.transition.forEach(({ row, col, value }) => (out[col] = (out[col] ?? 0) + value * (vector[row] ?? 0)));
  return out;
}

/** r_(t−1) from r_t at an observed point: Zᵀv/F + Lᵀr with L = T − K·Z and K = T·P·Zᵀ/F. */
function observedStep(model: StateSpace, covariance: Matrix, error: number, variance: number, cumulant: readonly number[]): number[] {
  const gainBase = covariance.map((row) => dot(row, model.design));
  const passed = transitionTransposeTimes(model, cumulant);
  // Kᵀr = (T·P·Zᵀ)ᵀr / F = (P·Zᵀ)ᵀ(Tᵀr) / F, so Lᵀr = Tᵀr − Zᵀ·(Kᵀr).
  const gainDotCumulant = dot(gainBase, passed) / variance;
  return model.design.map((z, i) => (z * error) / variance + (passed[i] ?? 0) - z * gainDotCumulant);
}

/** Each point's smoothed state, from a filter run that kept its predictions. */
export function smoothedStates(model: StateSpace, filtered: Filtered): number[][] {
  const out: number[][] = [];
  filtered.predictions.reduceRight<number[]>(
    (cumulant, predicted, t) => {
      const error = filtered.errors[t] ?? null;
      const before =
        error === null ? transitionTransposeTimes(model, cumulant) : observedStep(model, predicted.covariance, error, filtered.variances[t] ?? 1, cumulant);
      out[t] = predicted.state.map((value, i) => value + dot(predicted.covariance[i] ?? [], before));
      return before;
    },
    model.design.map(() => 0),
  );
  return out;
}
