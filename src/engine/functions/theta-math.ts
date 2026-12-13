/**
 * statsmodels' ThetaModel (Assimakopoulos and Nikolopoulos, as Hyndman and Billah state it). With a period, the
 * series is tested for seasonality at that lag and, when seasonal, divided by (or less) seasonal_decompose's factors,
 * multiplicative when every value is above 0. The drift b₀ is the least-squares slope; α is simple exponential
 * smoothing's from a known initial level (statsmodels' state-space fit, whose concentrated likelihood is the sum of
 * squared one-step errors); σ² is that of ARIMA(0,1,1) with a drift on the original series. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { slope } from "./analysis-math";
import { withTrend } from "./arima-args-math";
import { fitArima } from "./arima-fit-math";
import type { ArimaSpec } from "./arima-model-math";
import { boundedMinimum } from "./brent-minimize-math";
import { normalUpperQuantile } from "./distribution-math";
import type { Read } from "./table-args";
import { autocorrelation, decomposition } from "./time-series-math";

export type ThetaMethod = "add" | "mul";

export interface ThetaParts {
  method: ThetaMethod;
  /** The first period's seasonal factors; empty when the series is not deseasonalised. */
  seasonal: number[];
  b0: number;
  alpha: number;
  /** The smoothed level after the last point: SES's one-step forecast. */
  oneStep: number;
  sigma2: number;
}

// The chi-squared(1) 90% point the seasonality statistic is tested against; SES's α bounds and search tolerance;
// the interval's tail share on each side.
const SEASONALITY_CRITICAL = 2.705543454095404;
const ALPHA_BOUNDS = [1e-4, 1 - 1e-4] as const;
const ALPHA_TOLERANCE = 1e-12;
const TAIL_SHARE = 0.025;
const DRIFT_ARIMA: ArimaSpec = { p: 0, d: 1, q: 1, seasonalP: 0, seasonalD: 0, seasonalQ: 0, period: 0, regressors: 1 };

/** statsmodels' test: n·ρ(m)² over Σ ρ(k)² for k below m (ρ(0) = 1 included) above the critical value. */
export function isSeasonal(values: readonly number[], period: number): boolean {
  const lags = Array.from({ length: period + 1 }, (_, lag) => autocorrelation(values, lag));
  const correlations = lags.map((value) => (typeof value === "number" ? value : Number.NaN));
  const last = correlations[period] ?? Number.NaN;
  const earlier = correlations.slice(0, period).reduce((sum, value) => sum + value * value, 0);
  return (values.length * last * last) / earlier > SEASONALITY_CRITICAL;
}

/** The series with the season taken out, and the factors; additive when the multiplicative factors are not all above 0. */
function deseasonalised(values: readonly number[], period: number, method: ThetaMethod): Read<{ values: number[]; seasonal: number[]; method: ThetaMethod }> {
  const table = decomposition(values, period, method === "mul" ? "multiplicative" : "additive");
  if (isSpreadsheetErrorValue(table)) return table;
  const factors = table.map((row) => (typeof row[1] === "number" ? row[1] : Number.NaN));
  if (Math.min(...factors) <= 0)
    return method === "add"
      ? { values: values.map((y, i) => y - (factors[i] ?? 0)), seasonal: factors.slice(0, period), method }
      : deseasonalised(values, period, "add");
  return { values: values.map((y, i) => y / (factors[i] ?? 1)), seasonal: factors.slice(0, period), method };
}

/** The sum of squared one-step errors of simple exponential smoothing from the first point, and the final level. */
export function sesErrors(values: readonly number[], alpha: number): { sse: number; level: number } {
  return values.reduce(
    (state, y) => {
      const error = y - state.level;
      return { sse: state.sse + error * error, level: state.level + alpha * error };
    },
    { sse: 0, level: values[0] ?? 0 },
  );
}

/** σ² of ARIMA(0,1,1) with a drift, statsmodels' SARIMAX(order=(0,1,1), trend="c"). */
function driftVariance(values: readonly number[], meter: WorkMeter): Read<number> {
  const fit = fitArima(
    DRIFT_ARIMA,
    {
      observations: [...values],
      regressors: withTrend(
        "t",
        0,
        values.map(() => []),
      ),
    },
    meter,
  );
  return isSpreadsheetErrorValue(fit) ? fit : (fit.params[fit.params.length - 1] ?? Number.NaN);
}

/** The deseasonalised series (when a period is given and the test finds a season) with its method and factors. */
function adjusted(values: readonly number[], period: number | undefined): Read<{ values: number[]; seasonal: number[]; method: ThetaMethod }> {
  const method: ThetaMethod = Math.min(...values) > 0 ? "mul" : "add";
  if (period === undefined || !isSeasonal(values, period)) return { values: [...values], seasonal: [], method };
  return deseasonalised(values, period, method);
}

/** ThetaModel(values, period).fit(): the method, factors, b₀, α, SES's one-step forecast and σ². */
export function fitTheta(values: readonly number[], period: number | undefined, meter: WorkMeter = unmetered): Read<ThetaParts> {
  const ready = adjusted(values, period);
  if (isSpreadsheetErrorValue(ready)) return ready;
  const b0 = slope({ ys: ready.values, xs: ready.values.map((_, index) => index) });
  if (typeof b0 !== "number") return NUM_ERROR;
  const best = boundedMinimum((alpha) => sesErrors(ready.values, alpha).sse, ...ALPHA_BOUNDS, ALPHA_TOLERANCE);
  if (isSpreadsheetErrorValue(best)) return best;
  const sigma2 = driftVariance(values, meter);
  if (isSpreadsheetErrorValue(sigma2)) return sigma2;
  return { method: ready.method, seasonal: ready.seasonal, b0, alpha: best.x, oneStep: sesErrors(ready.values, best.x).level, sigma2 };
}

/** forecast(horizon, theta) with prediction_intervals' lower and upper bounds, one row per step. */
export function thetaForecasts(parts: ThetaParts, points: number, horizon: number, theta: number): number[][] {
  const { alpha, b0, oneStep, sigma2 } = parts;
  const weight = (theta - 1) / theta;
  const quantile = normalUpperQuantile(TAIL_SHARE);
  return Array.from({ length: horizon }, (_, step) => {
    const reach = step + 1 / alpha - (1 - alpha) ** points / alpha;
    const plain = weight * b0 * reach + oneStep;
    const season = parts.seasonal[(points + step) % parts.seasonal.length];
    const mean = season === undefined ? plain : parts.method === "mul" ? plain * season : plain + season;
    const spread = quantile * Math.sqrt((1 + step * (1 + (alpha - 1) ** 2)) * sigma2);
    return [mean, mean - spread, mean + spread];
  });
}
