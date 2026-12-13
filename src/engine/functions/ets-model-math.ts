/**
 * statsmodels' ETSModel: the taxonomy code, the smoothing recursions of `_ets_smooth.pyx` (which the error type does
 * not change: it only changes the likelihood), the log-likelihood, and the start and bounds `fit` gives L-BFGS. The
 * internal parameters are statsmodels' [α, β*, γ*, φ, l₀, b₀, s…] with β = β*·α and γ = γ*·(1 − α); a model without a
 * trend or season keeps them at 0 (φ at 1) and its seasonal vector is a single 0. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { initialStates, type Component, type StateShape } from "./exp-smoothing-init-math";
import type { Read } from "./table-args";

export interface EtsSpec extends StateShape {
  error: Component;
  damped: boolean;
}

export interface EtsState {
  level: number;
  trend: number;
  /** Newest first: the last is the one the next point uses. */
  seasons: number[];
}

export interface EtsPath {
  fitted: number[];
  state: EtsState;
}

export interface EtsStart {
  internal: number[];
  lower: number[];
  upper: number[];
}

const MODEL_CODE = /^([AM])(N|A|AD|M|MD)(N|A|M)$/;
const LETTER: Record<string, Component | null> = { N: null, A: "add", M: "mul" };
const MIN_PERIOD = 2;
// statsmodels' smoothing bounds, its damping bounds, and the default starts of α, β, γ and φ.
const SMOOTHING_FLOOR = 1e-4;
const DAMPING_RANGE = [0.8, 0.98] as const;
const START = { alpha: 0.1, beta: 0.01, gamma: 0.01, phi: 0.98 };
// A one-step forecast of exactly 0 counts as this in the multiplicative error's log term.
const ZERO_FORECAST = 1e-32;
const STATE_OFFSET = 6;

/** The model a code such as "MAdM" names (case ignored), with the period a season needs (a whole number of at least 2); #VALUE! for another code. */
export function etsSpecOf(code: string, period: number | undefined): Read<EtsSpec> {
  const match = MODEL_CODE.exec(code.trim().toUpperCase());
  if (!match) return VALUE_ERROR;
  const [, error = "A", trend = "N", seasonal = "N"] = match;
  const shape = { error: LETTER[error] ?? "add", trend: LETTER[trend.charAt(0)] ?? null, damped: trend.length > 1, seasonal: LETTER[seasonal] ?? null };
  if (shape.seasonal === null) return { ...shape, period: 1 };
  return period !== undefined && Number.isInteger(period) && period >= MIN_PERIOD ? { ...shape, period } : NUM_ERROR;
}

export const isMultiplicative = (spec: EtsSpec): boolean => spec.error === "mul" || spec.trend === "mul" || spec.seasonal === "mul";

/** statsmodels' short name: "MAdM" and so on. */
export const shortName = (spec: EtsSpec): string =>
  [spec.error, spec.trend, spec.seasonal]
    .map((part) => (part === null ? "N" : part === "add" ? "A" : "M"))
    .join("")
    .replace(/^(..)/, spec.damped ? "$1d" : "$1");

export const dampedTrend = (trend: number, phi: number, kind: Component | null): number => (kind === "mul" ? trend ** phi : phi * trend);
export const trended = (level: number, damped: number, kind: Component | null): number => (kind === "mul" ? level * damped : level + damped);
export const withSeason = (value: number, season: number, kind: Component | null): number => (kind === "mul" ? value * season : value + season);
const withoutPart = (value: number, part: number, kind: Component | null): number => (kind === "mul" ? value / part : value - part);

/** The recursion's running state. The seasons sit in a ring, so a step costs no copy: step t reads the factor in
 *  slot (m − 1 − t) mod m, which the newest-first list holds last, and writes the new factor back there. */
interface Walk {
  level: number;
  trend: number;
  ring: number[];
}

export const slotAt = (step: number, period: number): number => (((period - 1 - step) % period) + period) % period;

/** One point's recursion: its one-step forecast, the walk moved past it. */
function smoothed(spec: EtsSpec, internal: readonly number[], walk: Walk, y: number, step: number): number {
  const [alpha = 0, betaStar = 0, gammaStar = 0, phi = 1] = internal;
  const slot = slotAt(step, walk.ring.length);
  const season = walk.ring[slot] ?? 0;
  const damped = dampedTrend(walk.trend, phi, spec.trend);
  const ahead = trended(walk.level, damped, spec.trend);
  const level = alpha * withoutPart(y, season, spec.seasonal) + (1 - alpha) * ahead;
  const growth = spec.trend === "mul" ? level / walk.level : level - walk.level;
  walk.trend = betaStar * growth + (1 - betaStar) * damped;
  walk.level = level;
  walk.ring[slot] = gammaStar * withoutPart(y, level, spec.seasonal) + (1 - gammaStar) * season;
  return withSeason(ahead, season, spec.seasonal);
}

/** The ring read back newest-first, after `steps` steps. */
const newestFirst = (ring: readonly number[], steps: number): number[] =>
  ring.map((_, index) => ring[(slotAt(steps - 1, ring.length) + index) % ring.length] ?? 0);

/** The one-step forecasts over the series and the final state, from the internal parameters. */
export function etsPath(spec: EtsSpec, internal: readonly number[], values: readonly number[]): EtsPath {
  const walk: Walk = { level: internal[4] ?? 0, trend: internal[5] ?? 0, ring: internal.slice(STATE_OFFSET) };
  const fitted = values.map((y, step) => smoothed(spec, internal, walk, y, step));
  return { fitted, state: { level: walk.level, trend: walk.trend, seasons: newestFirst(walk.ring, values.length) } };
}

/** The residuals statsmodels reports: y − ŷ, or (y − ŷ)/ŷ for a multiplicative error. */
export const etsResiduals = (spec: EtsSpec, fitted: readonly number[], values: readonly number[]): number[] =>
  values.map((y, index) => {
    const forecast = fitted[index] ?? 0;
    return spec.error === "mul" ? (y - forecast) / forecast : y - forecast;
  });

/** statsmodels' log-likelihood: −n/2·(log(2π·mean(r²)) + 1), less Σ log|ŷ| for a multiplicative error. */
export function etsLogLikelihood(spec: EtsSpec, fitted: readonly number[], values: readonly number[]): number {
  const residuals = etsResiduals(spec, fitted, values);
  const count = values.length;
  const meanSquare = residuals.reduce((sum, residual) => sum + residual * residual, 0) / count;
  const gaussian = (-count / 2) * (Math.log(2 * Math.PI * meanSquare) + 1);
  if (spec.error === "add") return gaussian;
  return gaussian - fitted.reduce((sum, forecast) => sum + Math.log(Math.abs(forecast === 0 ? ZERO_FORECAST : forecast)), 0);
}

/** The seasonal start normalised by its last factor. statsmodels means to move that factor into the level too, but
 *  its `start_params` evaluates `_start_params` twice (`hasattr` runs the property), and the second pass finds the
 *  factors already normalised: the level it starts from is the unadjusted one. */
function seasonalStart(spec: EtsSpec, seasonal: readonly number[]): number[] {
  if (spec.seasonal === null) return [0];
  const last = seasonal[seasonal.length - 1] ?? 0;
  return seasonal.map((factor) => withoutPart(factor, last, spec.seasonal));
}

const smoothingRange = (present: boolean, start: number): [number, number, number] => (present ? [start, SMOOTHING_FLOOR, 1 - SMOOTHING_FLOOR] : [0, 0, 0]);

/** statsmodels' start and bounds over the internal parameters; a parameter the model lacks has equal bounds (fixed). */
export function etsStart(spec: EtsSpec, values: readonly number[]): Read<EtsStart> {
  const states = initialStates(values, spec);
  if (isSpreadsheetErrorValue(states)) return states;
  const seasons = seasonalStart(spec, states.seasonal);
  const lastSeason = spec.seasonal === "mul" ? 1 : 0;
  const ranges: [number, number, number][] = [
    [START.alpha, SMOOTHING_FLOOR, 1 - SMOOTHING_FLOOR],
    smoothingRange(spec.trend !== null, START.beta / START.alpha),
    smoothingRange(spec.seasonal !== null, START.gamma / (1 - START.alpha)),
    spec.damped ? [START.phi, ...DAMPING_RANGE] : [1, 1, 1],
    [states.level, -Infinity, Infinity],
    spec.trend === null ? [0, 0, 0] : [states.trend, -Infinity, Infinity],
    ...seasons.map((season, index): [number, number, number] =>
      index === seasons.length - 1 ? [lastSeason, lastSeason, lastSeason] : [season, -Infinity, Infinity],
    ),
  ];
  return { internal: ranges.map(([value]) => value), lower: ranges.map(([, low]) => low), upper: ranges.map(([, , high]) => high) };
}

/** statsmodels' parameter names for the model. */
export function etsNames(spec: EtsSpec): string[] {
  const seasons = spec.seasonal ? Array.from({ length: spec.period }, (_, index) => `initial_seasonal.${index}`) : [];
  return [
    "smoothing_level",
    ...(spec.trend ? ["smoothing_trend"] : []),
    ...(spec.seasonal ? ["smoothing_seasonal"] : []),
    ...(spec.damped ? ["damping_trend"] : []),
    "initial_level",
    ...(spec.trend ? ["initial_trend"] : []),
    ...seasons,
  ];
}

/** statsmodels' parameters, in its names' order, from the internal ones (β and γ back from β* and γ*). */
export function etsParams(spec: EtsSpec, internal: readonly number[]): number[] {
  const [alpha = 0, betaStar = 0, gammaStar = 0, phi = 1, level = 0, trend = 0] = internal;
  return [
    alpha,
    ...(spec.trend ? [betaStar * alpha] : []),
    ...(spec.seasonal ? [gammaStar * (1 - alpha)] : []),
    ...(spec.damped ? [phi] : []),
    level,
    ...(spec.trend ? [trend] : []),
    ...(spec.seasonal ? internal.slice(STATE_OFFSET) : []),
  ];
}
