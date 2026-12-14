/**
 * The Nelson-Aalen cumulative hazard, as lifelines' NelsonAalenFitter: at each event time the hazard
 * grows by d/n, or (smoothed, lifelines' default) by 1/n + 1/(n-1) + … + 1/(n-d+1), which treats tied
 * events as happening one after another. The interval is lifelines' log-transformed one.
 */

import { normalQuantile } from "./distribution-math";
import { riskSteps, type Subject } from "./survival-math";

/** The cumulative hazard at one event time. */
export interface HazardStep {
  time: number;
  atRisk: number;
  events: number;
  cumulativeHazard: number;
  variance: number;
  lower: number;
  upper: number;
}

const CONFIDENCE = 0.95;

/** The smoothed increments for `events` tied among `atRisk`: Σ 1/(n-i) and Σ 1/(n-i)², i below d. */
function smoothedIncrement(atRisk: number, events: number): [number, number] {
  return Array.from({ length: events }, (_unused, at) => atRisk - at).reduce(
    ([hazard, variance]: [number, number], left) => [hazard + 1 / left, variance + 1 / (left * left)],
    [0, 0],
  );
}

/** The discrete increments: d/n, and (1 - d/n)(d/n)/n. */
function discreteIncrement(atRisk: number, events: number): [number, number] {
  const share = events / atRisk;
  return [share, ((1 - share) * share) / atRisk];
}

/** The curve's interval bounds H·exp(∓z·√V/H). */
function bounds(hazard: number, variance: number): [number, number] {
  const z = normalQuantile(1 - (1 - CONFIDENCE) / 2);
  const spread = Math.exp((z * Math.sqrt(variance)) / hazard);
  return [hazard / spread, hazard * spread];
}

/** The cumulative hazard at each time with an event, in order. */
export function nelsonAalen(subjects: readonly Subject[], smoothed: boolean): HazardStep[] {
  const increment = smoothed ? smoothedIncrement : discreteIncrement;
  const state = { hazard: 0, variance: 0 };
  return riskSteps(
    subjects.map(({ duration, event }) => ({ duration, event, group: 0 })),
    1,
  ).map(({ time, atRisk: [atRisk = 0], events: [events = 0] }) => {
    const [hazard, variance] = increment(atRisk, events);
    state.hazard += hazard;
    state.variance += variance;
    const [lower, upper] = bounds(state.hazard, state.variance);
    return { time, atRisk, events, cumulativeHazard: state.hazard, variance: state.variance, lower, upper };
  });
}
