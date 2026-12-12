/**
 * Holt-Winters ExponentialSmoothing's least-squares fit, as `_optimize_parameters` sets it up: the initial states,
 * α = 0.5/m, β = 0.1·α, γ = 0.05·(1 − α) and φ = 0.99, the brute-force grid over α, β ≤ α and γ ≤ 1 − α
 * (`_setup_brute`), and the search over α, β/α and γ/(1 − α) in [0, 1] (`to_restricted`) with the states' bounds. The
 * engine runs its bounded search from statsmodels' best grid point and from the next best ones (multistart-math.ts)
 * and keeps the lowest sum of squares. Pure.
 */

import { finiteOrNum, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { unmetered, type WorkMeter } from "../workMeter";
import { initialStates } from "./exp-smoothing-init-math";
import { HW_INDEX, hwPath, hwSse, reportedTrend, SEASONS_OFFSET, type HwSpec } from "./holt-winters-math";
import { multiStartMinimum } from "./multistart-math";
import type { Box } from "./nelder-mead-math";
import type { Read } from "./table-args";

export interface HwFit {
  /** statsmodels' parameters [α, β, γ, l₀, b₀, φ, s…] at the minimum. */
  params: number[];
  sse: number;
}

// α stays this far inside (0, 1) (`LOWER_BOUND`, √ε); the grid's points per smoothing parameter over how many are
// searched; its margin inside each bound; statsmodels' nudge off a bound; the damping bounds and start.
const ALPHA_MARGIN = Math.sqrt(Number.EPSILON);
const GRID_POINTS = 87;
const GRID_MARGIN = 0.005;
const NUDGE = 1e-4;
const DAMPING = { lower: 0.8, upper: 0.995, start: 0.99 };
const START_SHARE = { alpha: 0.5, beta: 0.1, gamma: 0.05 };

/** statsmodels' parameters from the search's coordinates: α in its margin, β = b·α, γ = g·(1 − α). */
export function restricted(spec: HwSpec, x: readonly number[]): number[] {
  const alpha = ALPHA_MARGIN + (x[0] ?? 0) * (1 - 2 * ALPHA_MARGIN);
  const beta = spec.trend ? (x[1] ?? 0) * alpha : 0;
  const gamma = spec.seasonal ? (x[2] ?? 0) * (1 - alpha) : 0;
  return [alpha, beta, gamma, ...x.slice(HW_INDEX.LEVEL)];
}

/** The search's coordinates from statsmodels' parameters (`to_unrestricted`). */
function unrestricted(spec: HwSpec, params: readonly number[]): number[] {
  const [alpha = 0, beta = 0, gamma = 0] = params;
  const a = (alpha - ALPHA_MARGIN) / (1 - 2 * ALPHA_MARGIN);
  return [a, spec.trend ? beta / alpha : 0, spec.seasonal ? gamma / (1 - alpha) : 0, ...params.slice(HW_INDEX.LEVEL)];
}

const evenly = (low: number, high: number, count: number): number[] =>
  Array.from({ length: count }, (_, index) => (count === 1 ? low : low + ((high - low) * index) / (count - 1)));

/** `_setup_brute`'s (α, β, γ) points: α over (0, 1), then β up to α and γ up to 1 − α, denser where there is room. */
export function bruteGrid(spec: HwSpec): number[][] {
  const per = Math.floor(GRID_POINTS / (1 + (spec.trend ? 1 : 0) + (spec.seasonal ? 1 : 0)));
  return evenly(GRID_MARGIN, 1 - GRID_MARGIN, per).flatMap((alpha) => {
    const betas = spec.trend ? evenly(0, alpha, Math.ceil(per * Math.sqrt(alpha))) : [0];
    const gammas = spec.seasonal ? evenly(0, 1 - alpha, Math.ceil(per * Math.sqrt(1 - alpha))) : [0];
    return gammas.flatMap((gamma) => betas.map((beta) => [alpha, beta, gamma]));
  });
}

/** The bounds of the search's coordinates; a coordinate the model lacks is held where it is. */
function searchBox(spec: HwSpec, x: readonly number[]): Box {
  const positiveLevel = spec.trend === "mul" || spec.seasonal === "mul";
  const ranges: [number, number][] = [
    [0, 1],
    spec.trend ? [0, 1] : [0, 0],
    spec.seasonal ? [0, 1] : [0, 0],
    [positiveLevel ? 0 : -Infinity, Infinity],
    spec.trend ? [spec.trend === "mul" ? 0 : -Infinity, Infinity] : [x[HW_INDEX.TREND] ?? 0, x[HW_INDEX.TREND] ?? 0],
    spec.damped ? [DAMPING.lower, DAMPING.upper] : [1, 1],
    ...x.slice(SEASONS_OFFSET).map((): [number, number] => [spec.seasonal === "mul" ? 0 : -Infinity, Infinity]),
  ];
  return { lower: ranges.map(([low]) => low), upper: ranges.map(([, high]) => high) };
}

/** statsmodels' `_enforce_bounds`: a coordinate on or past a bound is moved 1e-4 of the way in (to ±100 for an open side). */
function inside(x: readonly number[], box: Box): number[] {
  return x.map((value, index) => {
    const [low, high] = [box.lower[index] ?? -Infinity, box.upper[index] ?? Infinity];
    if (low === high) return value;
    if (value <= low) return low + NUDGE * ((Number.isFinite(high) ? high : 100) - low);
    if (value >= high) return high - NUDGE * (high - (Number.isFinite(low) ? low : -100));
    return value;
  });
}

/** statsmodels' starting parameters before the grid: the initial states with its default smoothing values. */
function startingParams(spec: HwSpec, values: readonly number[]): Read<number[]> {
  const states = initialStates(values, spec);
  if (isSpreadsheetErrorValue(states)) return states;
  const alpha = START_SHARE.alpha / Math.max(spec.period, 1);
  const beta = spec.trend ? START_SHARE.beta * alpha : 0;
  const gamma = spec.seasonal ? START_SHARE.gamma * (1 - alpha) : 0;
  return [alpha, beta, gamma, states.level, states.trend, spec.damped ? DAMPING.start : 1, ...states.seasonal];
}

/** The least-squares fit; #NUM! when no search converges to a finite sum of squares. */
export function fitHoltWinters(spec: HwSpec, values: readonly number[], meter: WorkMeter = unmetered): Read<HwFit> {
  const params = startingParams(spec, values);
  if (isSpreadsheetErrorValue(params)) return params;
  const box = searchBox(spec, unrestricted(spec, params));
  const toSearch = (grid: number[]): number[] => inside(unrestricted(spec, [...grid, ...params.slice(HW_INDEX.LEVEL)]), box);
  const candidates = bruteGrid(spec).map(toSearch);
  const objective = (x: number[]): number => hwSse(spec, restricted(spec, x), values);
  const best = multiStartMinimum({ objective, box, candidates, workPerEvaluation: values.length }, meter);
  if (isSpreadsheetErrorValue(best)) return best;
  return { params: restricted(spec, best.x), sse: best.value };
}

/** statsmodels' parameters with the initial trend as it reports it (and reruns `forecast` from). */
export const reportedParams = (spec: HwSpec, params: readonly number[]): number[] =>
  params.map((value, index) => (index === HW_INDEX.TREND ? reportedTrend(spec, params) : value));

/** The forecasts under the header `forecast`, from the reported parameters as statsmodels' `forecast` runs them. */
export function hwForecastTable(spec: HwSpec, fit: HwFit, values: readonly number[], horizon: number): CellValue[][] {
  const { forecasts } = hwPath(spec, reportedParams(spec, fit.params), values, horizon);
  return [["forecast"], ...forecasts.map((value) => [finiteOrNum(value)])];
}

/** A row when the model has the part, none otherwise. */
const rowIf = (present: boolean, name: string, value: number): [string, number][] => (present ? [[name, value]] : []);

/** `params_formatted`'s names and values for the model's parts. */
function hwParameterRows(spec: HwSpec, params: readonly number[]): [string, number][] {
  const value = (index: number): number => params[index] ?? 0;
  const seasons = params.slice(SEASONS_OFFSET).map((season, index): [string, number] => [`initial_seasons.${index}`, season]);
  return [
    ...rowIf(true, "smoothing_level", value(HW_INDEX.ALPHA)),
    ...rowIf(spec.trend !== null, "smoothing_trend", value(HW_INDEX.BETA)),
    ...rowIf(spec.seasonal !== null, "smoothing_seasonal", value(HW_INDEX.GAMMA)),
    ...rowIf(true, "initial_level", value(HW_INDEX.LEVEL)),
    ...rowIf(spec.trend !== null, "initial_trend", value(HW_INDEX.TREND)),
    ...rowIf(spec.damped, "damping_trend", value(HW_INDEX.PHI)),
    ...seasons,
  ];
}

/** statsmodels' SSE, AIC, AICc and BIC with k = m·seasonal + 2·trend + 2 + damped. */
export function hwCriteria(spec: HwSpec, sse: number, points: number): [string, CellValue][] {
  const k = (spec.seasonal ? spec.period : 0) + (spec.trend ? 2 : 0) + 2 + (spec.damped ? 1 : 0);
  const fit = points * Math.log(sse / points);
  const spare = points - k - 3;
  const aic = fit + 2 * k;
  const aicc = spare > 0 ? aic + (2 * (k + 2) * (k + 3)) / spare : Number.POSITIVE_INFINITY;
  return [
    ["SSE", finiteOrNum(sse)],
    ["AIC", finiteOrNum(aic)],
    ["AICc", finiteOrNum(aicc)],
    ["BIC", finiteOrNum(fit + k * Math.log(points))],
  ];
}

/** The parameters by statsmodels' names, then the criteria. */
export function hwSummaryTable(spec: HwSpec, fit: HwFit, points: number): CellValue[][] {
  return [...hwParameterRows(spec, reportedParams(spec, fit.params)), ...hwCriteria(spec, fit.sse, points)];
}
