/**
 * MSTL, STL with several seasonal periods, as statsmodels' `tsa.seasonal.MSTL(...).fit()` computes it: the series,
 * Box-Cox transformed if asked, has each period's season taken out by STL in turn, `iterate` times over, each pass
 * putting its own season back before refitting it. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { boxcoxLambda } from "./power-lambda-math";
import { boxcox } from "./power-transforms-math";
import { columnsTable, stlConfig, stlDecompose, type StlParts } from "./stl-math";
import type { Read } from "./table-args";

export interface MstlOptions {
  periods: readonly number[];
  windows?: readonly number[];
  iterate?: number;
  /** A Box-Cox lambda, "auto" for scipy's maximum-likelihood one, or none. */
  lambda?: number | "auto";
  robust?: boolean;
}

export interface MstlParts {
  /** The periods kept, ascending: statsmodels drops any at or past half the series. */
  periods: number[];
  trend: number[];
  /** One seasonal component per kept period. */
  seasonals: number[][];
  resid: number[];
  weights: number[];
}

interface Season {
  period: number;
  window: number;
}

// statsmodels' default seasonal windows: 7 + 4·i for the i-th period (from 1), in sorted order.
const WINDOW_BASE = 7;
const WINDOW_STEP = 4;
const DEFAULT_ITERATE = 2;

const byPeriodThenWindow = (a: Season, b: Season): number => a.period - b.period || a.window - b.window;

/** _process_periods_and_windows: the seasons sorted, the windows given or defaulted, those ≥ n/2 dropped. */
export function seasonsOf(options: MstlOptions, points: number): Read<Season[]> {
  const { periods, windows } = options;
  if (windows && windows.length !== periods.length) return NUM_ERROR;
  const seasons = windows
    ? periods.map((period, i) => ({ period, window: windows[i] ?? 0 })).toSorted(byPeriodThenWindow)
    : periods.toSorted((a, b) => a - b).map((period, i) => ({ period, window: WINDOW_BASE + WINDOW_STEP * (i + 1) }));
  const kept = seasons.filter((season) => season.period < points / 2);
  return kept.length > 0 ? kept : NUM_ERROR;
}

/** The series MSTL decomposes: Box-Cox transformed with the lambda given (statsmodels skips a lambda of 0) or "auto". */
export function transformed(y: readonly number[], lambda: number | "auto" | undefined): Read<number[]> {
  if (lambda === undefined || lambda === 0) return [...y];
  if (y.some((value) => !(value > 0))) return NUM_ERROR;
  const chosen = lambda === "auto" ? boxcoxLambda(y) : lambda;
  return isSpreadsheetErrorValue(chosen) ? chosen : y.map((value) => boxcox(value, chosen));
}

interface Pass {
  deseasonalised: number[];
  seasonals: number[][];
  last: StlParts | null;
}

/** One season's step: put its season back, refit it by STL, take the new season out. */
function seasonStep(pass: Pass, season: Season, index: number, robust: boolean): Read<Pass> {
  const previous = pass.seasonals[index] ?? [];
  const withSeason = pass.deseasonalised.map((value, i) => value + (previous[i] ?? 0));
  const config = stlConfig({ period: season.period, seasonal: season.window, robust });
  if (isSpreadsheetErrorValue(config)) return config;
  const fitted = stlDecompose(withSeason, config);
  const seasonals = pass.seasonals.map((current, i) => (i === index ? fitted.seasonal : current));
  return { deseasonalised: withSeason.map((value, i) => value - (fitted.seasonal[i] ?? 0)), seasonals, last: fitted };
}

/** `iterate` rounds over the seasons (one round with a single period); #NUM! when a window is one STL refuses. */
function rounds(y: readonly number[], seasons: readonly Season[], options: MstlOptions): Read<Pass> {
  const count = seasons.length === 1 ? 1 : (options.iterate ?? DEFAULT_ITERATE);
  const start: Read<Pass> = { deseasonalised: [...y], seasonals: seasons.map(() => y.map(() => 0)), last: null };
  const steps = Array.from({ length: count }).flatMap(() => seasons.map((season, index) => ({ season, index })));
  return steps.reduce<Read<Pass>>(
    (pass, { season, index }) => (isSpreadsheetErrorValue(pass) ? pass : seasonStep(pass, season, index, options.robust ?? false)),
    start,
  );
}

/** MSTL's trend, seasonals, residual and the last STL's robust weights; #NUM! for options statsmodels refuses. */
export function mstlDecompose(values: readonly number[], options: MstlOptions): Read<MstlParts> {
  if (options.iterate !== undefined && !(Number.isInteger(options.iterate) && options.iterate >= 1)) return NUM_ERROR;
  const seasons = seasonsOf(options, values.length);
  if (isSpreadsheetErrorValue(seasons)) return seasons;
  const y = transformed(values, options.lambda);
  if (isSpreadsheetErrorValue(y)) return y;
  const done = rounds(y, seasons, options);
  if (isSpreadsheetErrorValue(done) || done.last === null) return isSpreadsheetErrorValue(done) ? done : NUM_ERROR;
  const { trend, weights } = done.last;
  const resid = done.deseasonalised.map((value, i) => value - (trend[i] ?? 0));
  return { periods: seasons.map((season) => season.period), trend, seasonals: done.seasonals, resid, weights };
}

/** MSTL's spill: trend, a seasonal_<period> column per kept period, resid and weights per point. */
export const mstlTable = (parts: MstlParts): (string | number)[][] =>
  columnsTable(
    ["trend", ...parts.periods.map((period) => `seasonal_${period}`), "resid", "weights"],
    [parts.trend, ...parts.seasonals, parts.resid, parts.weights],
  );
