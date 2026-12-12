/**
 * ETSModel's maximum-likelihood fit: statsmodels' start and bounds over the internal parameters, searched from that
 * start and from the best points of a grid over the smoothing and damping parameters (multistart-math.ts), since
 * the likelihood has several local maxima and statsmodels' L-BFGS often stops at a lower one. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { etsLogLikelihood, etsPath, etsStart, type EtsPath, type EtsSpec } from "./ets-model-math";
import { gridStarts, multiStartMinimum, type GridAxis } from "./multistart-math";
import type { Read } from "./table-args";

export interface EtsFit {
  internal: number[];
  path: EtsPath;
  logLikelihood: number;
}

// The grid's values of α, β* and γ*, and of φ.
const SMOOTHING_GRID = [0.05, 0.2, 0.4, 0.6, 0.8, 0.95];
const DAMPING_GRID = [0.8, 0.9, 0.98];
const [ALPHA, BETA_STAR, GAMMA_STAR, PHI] = [0, 1, 2, 3];

/** The grid's axes: α always, β* with a trend, γ* with a season, φ when damped. */
function gridAxes(spec: EtsSpec): GridAxis[] {
  return [
    { index: ALPHA, values: SMOOTHING_GRID },
    ...(spec.trend ? [{ index: BETA_STAR, values: SMOOTHING_GRID }] : []),
    ...(spec.seasonal ? [{ index: GAMMA_STAR, values: SMOOTHING_GRID }] : []),
    ...(spec.damped ? [{ index: PHI, values: DAMPING_GRID }] : []),
  ];
}

/** The log-likelihood at the internal parameters. */
const etsObjective = (spec: EtsSpec, values: readonly number[], internal: readonly number[]): number =>
  etsLogLikelihood(spec, etsPath(spec, internal, values).fitted, values);

/** The maximum-likelihood fit; #NUM! when no search converges to a finite log-likelihood. */
export function fitEts(spec: EtsSpec, values: readonly number[], meter: WorkMeter = unmetered): Read<EtsFit> {
  const start = etsStart(spec, values);
  if (isSpreadsheetErrorValue(start)) return start;
  const objective = (x: number[]): number => -etsObjective(spec, values, x);
  const box = { lower: start.lower, upper: start.upper };
  const best = multiStartMinimum(
    { objective, start: start.internal, box, candidates: gridStarts(start.internal, gridAxes(spec)), workPerEvaluation: values.length },
    meter,
  );
  if (isSpreadsheetErrorValue(best)) return best;
  return { internal: best.x, path: etsPath(spec, best.x, values), logLikelihood: -best.value };
}
