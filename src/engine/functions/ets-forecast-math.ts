/**
 * ETSResults' forecasts with prediction bounds and its summary numbers. The bounds of ANN, AAN, AAdN, ANA, AAA and
 * AAdA are statsmodels' closed forms (`_relative_forecast_variance` times the residuals' mean square); every other
 * model's are the 2.5% and 97.5% quantiles of simulated paths, as `get_prediction` takes them. Pure.
 */

import { finiteOrNum } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { percentileInclusive } from "./analysis-math";
import { normalUpperQuantile } from "./distribution-math";
import { etsNames, etsParams, etsResiduals, shortName, type EtsPath, type EtsSpec } from "./ets-model-math";
import { etsForecasts, ratesOf, simulatedSteps, type EtsRates } from "./ets-simulate-math";

const ETS_FORECAST_HEADER = ["mean", "pi_lower", "pi_upper"];
// The two-sided 95% interval's tail share on each side, and statsmodels' number of simulated paths.
const TAIL_SHARE = 0.025;
const REPETITIONS = 1000;

/** The damped trend's terms shared by AAdN and AAdA. */
function dampedTerms(rates: EtsRates, h: number): number {
  const { alpha, beta, phi } = rates;
  const rising = ((beta * phi * h) / (1 - phi) ** 2) * (2 * alpha * (1 - phi) + beta * phi);
  const settling = ((beta * phi * (1 - phi ** h)) / ((1 - phi) ** 2 * (1 - phi ** 2))) * (2 * alpha * (1 - phi ** 2) + beta * phi * (1 + 2 * phi - phi ** h));
  return 1 + alpha ** 2 * (h - 1) + rising - settling;
}

/** The linear trend's terms shared by AAN and AAA. */
const linearTerms = ({ alpha, beta }: EtsRates, h: number): number => 1 + (h - 1) * (alpha ** 2 + alpha * beta * h + (beta ** 2 / 6) * h * (2 * h - 1));

/** The season's extra variance in ANA and AAdA, k = ⌊(h − 1)/m⌋ seasons on. */
const seasonTerms = ({ alpha, gamma }: EtsRates, k: number): number => gamma * k * (2 * alpha + gamma);

/** AAdA's term for the damped trend and the season together. */
function dampedSeasonTerm({ beta, gamma, phi }: EtsRates, k: number, m: number): number {
  return ((2 * beta * gamma * phi) / ((1 - phi) * (1 - phi ** m))) * (k * (1 - phi ** m) - phi ** m * (1 - phi ** (m * k)));
}

/** statsmodels' relative forecast variance h steps on, for the six models with a closed form; null for the others. */
export function relativeVariance(name: string, rates: EtsRates, m: number, h: number): number | null {
  const k = Math.floor((h - 1) / m);
  const { alpha, beta, gamma } = rates;
  if (name === "ANN") return 1 + alpha ** 2 * (h - 1);
  if (name === "AAN") return linearTerms(rates, h);
  if (name === "AAdN") return dampedTerms(rates, h);
  if (name === "ANA") return 1 + alpha ** 2 * (h - 1) + seasonTerms(rates, k);
  if (name === "AAA") return linearTerms(rates, h) + gamma * k * (2 * alpha + gamma + beta * m * (k + 1));
  if (name === "AAdA") return dampedTerms(rates, h) + seasonTerms(rates, k) + dampedSeasonTerm(rates, k, m);
  return null;
}

const CLOSED_FORMS = new Set(["ANN", "AAN", "AAdN", "ANA", "AAA", "AAdA"]);
// The most steps simulated bounds cover: each step draws REPETITIONS normals and sorts them twice, and the full
// horizon a closed form allows would hold a recalculation for many seconds.
const MAX_SIMULATED_HORIZON = 1000;

/** Whether the forecast table reaches `horizon` steps: always with a closed form, to MAX_SIMULATED_HORIZON simulated. */
export const reachesHorizon = (spec: EtsSpec, horizon: number): boolean => CLOSED_FORMS.has(shortName(spec)) || horizon <= MAX_SIMULATED_HORIZON;

/** The residuals' mean square, statsmodels' `mse` and `scale`. */
function meanSquare(spec: EtsSpec, path: EtsPath, values: readonly number[]): number {
  const residuals = etsResiduals(spec, path.fitted, values);
  return residuals.reduce((sum, residual) => sum + residual * residual, 0) / residuals.length;
}

export interface EtsForecastInput {
  spec: EtsSpec;
  internal: readonly number[];
  path: EtsPath;
  values: readonly number[];
  horizon: number;
  seed: number;
}

/** The bounds from the closed form, or null for a model without one. */
function exactBounds(input: EtsForecastInput, means: readonly number[]): number[][] | null {
  const rates = ratesOf(input.internal);
  const scale = meanSquare(input.spec, input.path, input.values);
  const quantile = normalUpperQuantile(TAIL_SHARE);
  const name = shortName(input.spec);
  const rows = means.map((mean, step) => {
    const relative = relativeVariance(name, rates, input.spec.period, step + 1);
    return relative === null ? null : [mean - quantile * Math.sqrt(scale * relative), mean + quantile * Math.sqrt(scale * relative)];
  });
  return rows.every((row) => row !== null) ? rows : null;
}

/** np.quantile's linear share of the values: NaN once any value is NaN, as numpy answers. */
function quantileOf(values: number[], share: number): number {
  if (values.some(Number.isNaN)) return Number.NaN;
  const bound = percentileInclusive(values, share);
  return typeof bound === "number" ? bound : Number.NaN;
}

/** The bounds as the simulated paths' 2.5% and 97.5% quantiles. */
function simulatedBounds(input: EtsForecastInput): number[][] {
  const sigma = Math.sqrt(meanSquare(input.spec, input.path, input.values));
  const draws = { horizon: input.horizon, repetitions: REPETITIONS, seed: input.seed };
  const steps = simulatedSteps(input.spec, ratesOf(input.internal), input.path.state, sigma, draws);
  return steps.map((values) => [TAIL_SHARE, 1 - TAIL_SHARE].map((share) => quantileOf(values, share)));
}

/** summary_frame's mean, pi_lower and pi_upper for the next `horizon` points. */
export function etsForecastTable(input: EtsForecastInput): CellValue[][] {
  const means = etsForecasts(input.spec, ratesOf(input.internal), input.path.state, input.horizon);
  const bounds = exactBounds(input, means) ?? simulatedBounds(input);
  const rows = means.map((mean, step) => [mean, ...(bounds[step] ?? [])].map(finiteOrNum));
  return [ETS_FORECAST_HEADER, ...rows];
}

export interface EtsInformation {
  aic: number;
  aicc: number;
  bic: number;
}

/** statsmodels' AIC, AICc and BIC over k = parameters + 1 (the scale); AICc is +∞ where points − k − 1 is not above
 *  0, as statsmodels' eval_measures.aicc answers. */
export function etsInformation(logLikelihood: number, parameters: number, points: number): EtsInformation {
  const k = parameters + 1;
  const deviance = -2 * logLikelihood;
  const freedom = points - k - 1;
  const aicc = freedom > 0 ? deviance + (2 * k * points) / freedom : Number.POSITIVE_INFINITY;
  return { aic: deviance + 2 * k, aicc, bic: deviance + k * Math.log(points) };
}

/** The log-likelihood with statsmodels' AIC, AICc and BIC. */
export function etsCriteria(logLikelihood: number, parameters: number, points: number): [string, CellValue][] {
  const { aic, aicc, bic } = etsInformation(logLikelihood, parameters, points);
  return [
    ["Log Likelihood", finiteOrNum(logLikelihood)],
    ["AIC", finiteOrNum(aic)],
    ["AICc", finiteOrNum(aicc)],
    ["BIC", finiteOrNum(bic)],
  ];
}

/** The parameters by statsmodels' names, then the criteria. */
export function etsSummaryTable(spec: EtsSpec, internal: readonly number[], logLikelihood: number, points: number): CellValue[][] {
  const names = etsNames(spec);
  const params = etsParams(spec, internal);
  const rows: [string, CellValue][] = names.map((name, index) => [name, params[index] ?? 0]);
  return [...rows, ...etsCriteria(logLikelihood, names.length, points)];
}
