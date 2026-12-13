/**
 * ETSResults.simulate from the end of the series: each step's forecast and state, moved by an error in
 * statsmodels' error-correction form. With no error it gives the point forecasts (`forecast`); with numpy's
 * legacy normal draws scaled by the residuals' root mean square it gives the paths `get_prediction` takes the
 * bounds of models without a closed form from. Pure.
 */

import { dampedTrend, slotAt, trended, withSeason, type EtsSpec, type EtsState } from "./ets-model-math";
import { legacyNormals } from "./legacy-normal-math";

/** The smoothing parameters as statsmodels' simulate uses them: β = β*·α, γ = γ*·(1 − α). */
export interface EtsRates {
  alpha: number;
  beta: number;
  gamma: number;
  phi: number;
}

export const ratesOf = (internal: readonly number[]): EtsRates => {
  const [alpha = 0, betaStar = 0, gammaStar = 0, phi = 1] = internal;
  return { alpha, beta: betaStar * alpha, gamma: gammaStar * (1 - alpha), phi };
};

/** How much an error moves y, the level, the trend and the season (statsmodels' η and κ). */
interface ErrorWeights {
  y: number;
  level: number;
  trend: number;
  season: number;
}

/** A path's running state, its seasons in a ring as etsPath keeps them. */
interface SimulatedWalk {
  level: number;
  trend: number;
  ring: number[];
}

function errorWeights(spec: EtsSpec, walk: SimulatedWalk, ahead: number, season: number, forecast: number): ErrorWeights {
  const mulSeason = spec.seasonal === "mul";
  if (spec.error === "add") {
    const level = mulSeason ? 1 / season : 1;
    return { y: 1, level, trend: spec.trend === "mul" ? level / walk.level : level, season: mulSeason ? 1 / ahead : 1 };
  }
  const level = mulSeason ? 0 : season;
  return { y: forecast, level, trend: spec.trend === "mul" ? level / walk.level : level + walk.level, season: mulSeason ? 0 : ahead };
}

/** One simulated step with error `error`: its value, the walk moved past it. */
function simulatedStep(spec: EtsSpec, rates: EtsRates, walk: SimulatedWalk, error: number, step: number): number {
  const damped = dampedTrend(walk.trend, rates.phi, spec.trend);
  const ahead = trended(walk.level, damped, spec.trend);
  const slot = slotAt(step, walk.ring.length);
  const season = walk.ring[slot] ?? 0;
  const forecast = withSeason(ahead, season, spec.seasonal);
  const weights = errorWeights(spec, walk, ahead, season, forecast);
  const own = spec.error === "mul" ? 1 : 0;
  walk.level = ahead + rates.alpha * (own * ahead + weights.level) * error;
  walk.trend = damped + rates.beta * (own * damped + weights.trend) * error;
  walk.ring[slot] = season + rates.gamma * (own * season + weights.season) * error;
  return forecast + weights.y * error;
}

/** One path from `state` with the given errors. */
function path(spec: EtsSpec, rates: EtsRates, state: EtsState, errors: readonly number[]): number[] {
  const walk: SimulatedWalk = { level: state.level, trend: state.trend, ring: [...state.seasons] };
  return errors.map((error, step) => simulatedStep(spec, rates, walk, error, step));
}

/** The point forecasts: the path with no error. */
export const etsForecasts = (spec: EtsSpec, rates: EtsRates, state: EtsState, horizon: number): number[] =>
  path(
    spec,
    rates,
    state,
    Array.from({ length: horizon }, () => 0),
  );

/** `repetitions` paths of `horizon` steps, as `simulate(horizon, anchor="end", repetitions, rng=RandomState(seed))`:
 *  the draws fill a horizon × repetitions array row by row, each scaled by σ. Returned one row per step. */
export function simulatedSteps(
  spec: EtsSpec,
  rates: EtsRates,
  state: EtsState,
  sigma: number,
  draws: { horizon: number; repetitions: number; seed: number },
): number[][] {
  const normal = legacyNormals(draws.seed);
  const errors = Array.from({ length: draws.horizon }, () => Array.from({ length: draws.repetitions }, () => normal() * sigma));
  const paths = Array.from({ length: draws.repetitions }, (_, repetition) =>
    path(
      spec,
      rates,
      state,
      errors.map((row) => row[repetition] ?? 0),
    ),
  );
  return errors.map((_, step) => paths.map((one) => one[step] ?? 0));
}
