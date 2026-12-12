/**
 * statsmodels' Holt-Winters ExponentialSmoothing (tsa.holtwinters): the trend and seasonal code, and `_predict`'s
 * recursions, fitted values and forecasts, kept as statsmodels writes them. Two of its quirks show in the answers and
 * are kept: forecasts from the m-th step on repeat the season that ended one point before the series did, and the
 * reported initial trend is the damped one over φ (b₀^φ/φ for a multiplicative trend), from which `forecast` reruns.
 * The parameters are statsmodels' [α, β, γ, l₀, b₀, φ, s₀…s₍ₘ₋₁₎]. Pure.
 */

import { NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { Component, StateShape } from "./exp-smoothing-init-math";
import type { Read } from "./table-args";

export interface HwSpec extends StateShape {
  damped: boolean;
}

export interface HwPath {
  /** The one-step forecasts over the series. */
  fitted: number[];
  /** The forecasts past the series. */
  forecasts: number[];
}

const MODEL_CODE = /^(N|A|AD|M|MD)(N|A|M)$/;
const LETTER: Record<string, Component | null> = { N: null, A: "add", M: "mul" };
const MIN_PERIOD = 2;
const [ALPHA, BETA, GAMMA, LEVEL, TREND, PHI] = [0, 1, 2, 3, 4, 5];
export const SEASONS_OFFSET = 6;

/** The model a code such as "AdM" names (case ignored); the period (a whole number of at least 2) matters only with a season. */
export function hwSpecOf(code: string, period: number | undefined): Read<HwSpec> {
  const match = MODEL_CODE.exec(code.trim().toUpperCase());
  if (!match) return VALUE_ERROR;
  const [, trend = "N", seasonal = "N"] = match;
  const shape = { trend: LETTER[trend.charAt(0)] ?? null, damped: trend.length > 1, seasonal: LETTER[seasonal] ?? null };
  if (shape.seasonal === null) return { ...shape, period: 0 };
  return period !== undefined && Number.isInteger(period) && period >= MIN_PERIOD ? { ...shape, period } : NUM_ERROR;
}

export const isMultiplicativeHw = (spec: HwSpec): boolean => spec.trend === "mul" || spec.seasonal === "mul";

/** statsmodels' `dampen`: b·φ (additive), b^φ (multiplicative), 0 without a trend. */
const dampen = (trend: number, phi: number, spec: HwSpec): number => (spec.trend === null ? 0 : spec.trend === "mul" ? trend ** phi : trend * phi);
const trendedHw = (level: number, damped: number, spec: HwSpec): number =>
  spec.trend === null ? level : spec.trend === "mul" ? level * damped : level + damped;
const withSeasonHw = (value: number, season: number, spec: HwSpec): number =>
  spec.seasonal === null ? value : spec.seasonal === "mul" ? value * season : value + season;

interface HwStates {
  levels: number[];
  trends: number[];
  /** s[i] is the season the forecast of point i uses. */
  seasons: number[];
}

/** One point's update of the level, trend and the season m points on. */
function updated(spec: HwSpec, params: readonly number[], states: HwStates, y: number, i: number): void {
  const [alpha = 0, beta = 0, gamma = 0, , , phi = 1] = params;
  const [level = 0, trend = 0, season = 0] = [states.levels[i - 1], states.trends[i - 1], states.seasons[i - 1]];
  const prior = trendedHw(level, dampen(trend, phi, spec), spec);
  const seen = spec.seasonal === "mul" ? (alpha * y) / season : spec.seasonal === "add" ? alpha * y - alpha * season : alpha * y;
  const newLevel = seen + (1 - alpha) * prior;
  states.levels[i] = newLevel;
  const growth = spec.trend === "mul" ? newLevel / level : newLevel - level;
  states.trends[i] = spec.trend === null ? 0 : beta * growth + (1 - beta) * dampen(trend, phi, spec);
  const fresh = spec.seasonal === "mul" ? (gamma * y) / prior : gamma * y - gamma * prior;
  states.seasons[i + spec.period - 1] = fresh + (1 - gamma) * season;
}

/** The states after the series, from the initial ones. */
function smoothedStates(spec: HwSpec, params: readonly number[], values: readonly number[]): HwStates {
  const states: HwStates = { levels: [params[LEVEL] ?? 0], trends: [params[TREND] ?? 0], seasons: params.slice(SEASONS_OFFSET) };
  values.forEach((y, index) => {
    updated(spec, params, states, y, index + 1);
  });
  return states;
}

/** `_predict`'s fitted values and forecasts: the forecast of point i is trended(lᵢ, dampen(bᵢ)) with sᵢ; past the end
 *  the level holds, the trend is damped by φ + … + φᵏ, and the seasons from m − 1 steps on repeat those from point n − 1. */
export function hwPath(spec: HwSpec, params: readonly number[], values: readonly number[], horizon: number): HwPath {
  const states = smoothedStates(spec, params, values);
  const [n, m, phi] = [values.length, spec.period, params[PHI] ?? 1];
  const seasonAt = (i: number): number => (i < n + m - 1 ? (states.seasons[i] ?? 0) : (states.seasons[n - 1 + ((i - n - m + 1) % m)] ?? 0));
  const fitted = values.map((_, i) =>
    withSeasonHw(trendedHw(states.levels[i] ?? 0, dampen(states.trends[i] ?? 0, phi, spec), spec), states.seasons[i] ?? 0, spec),
  );
  const reach = { phiSum: 0 };
  const forecasts = Array.from({ length: horizon }, (_, k) => {
    reach.phiSum += spec.damped ? phi ** (k + 1) : 1;
    const trend = dampen(states.trends[n] ?? 0, reach.phiSum, spec);
    return withSeasonHw(trendedHw(states.levels[n] ?? 0, trend, spec), seasonAt(n + k), spec);
  });
  return { fitted, forecasts };
}

/** The sum of squared one-step errors, the objective statsmodels minimises. */
export function hwSse(spec: HwSpec, params: readonly number[], values: readonly number[]): number {
  const { fitted } = hwPath(spec, params, values, 0);
  return values.reduce((sum, y, index) => sum + (y - (fitted[index] ?? 0)) ** 2, 0);
}

/** The initial trend statsmodels reports, and its forecasts rerun from: dampen(b₀)/φ. */
export const reportedTrend = (spec: HwSpec, params: readonly number[]): number => {
  const phi = params[PHI] ?? 1;
  return spec.trend === null ? 0 : dampen(params[TREND] ?? 0, phi, spec) / phi;
};

export const HW_INDEX = { ALPHA, BETA, GAMMA, LEVEL, TREND, PHI };
