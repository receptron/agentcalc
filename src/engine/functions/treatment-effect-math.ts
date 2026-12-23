/**
 * TREATMENT.EFFECT's estimates: statsmodels' TreatmentEffect(OLS(y, X), treat, results_select=Logit(treat, X).fit())
 * with its ipw, ra, aipw and ipw_ra closed forms. The propensity is the logit of treat on a constant and the
 * covariates; RA, AIPW and IPWRA fit y on the same design in each arm (IPWRA weighting each arm to the part's
 * population). The design is the logit's, each covariate divided by a power of two: predictions, and so every estimate,
 * do not depend on that scale. The rules for the weights and the standard errors live beside this file.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { fitRegression } from "./linest-math";
import { etasAt, fitLogit, logistic, logitDesign } from "./logit-math";
import { dot } from "./projection";
import { contribution, effectCovariance, layoutOf, type Observation } from "./treatment-effect-sandwich-math";
import { armWeights, IPW_WEIGHT, populationShares, type Method, type Part } from "./treatment-effect-weights-math";

type Read<T> = T | SpreadsheetError;

/** The data: outcomes, treatments (0 or 1, both present) and the covariates' columns. */
export interface TreatmentData {
  ys: number[];
  ts: number[];
  columns: number[][];
}

/** The effect (ATE, ATT or ATC) and POM0, with their covariance; POM1 is their sum. */
export interface TreatmentEffect {
  estimates: [effect: number, pom0: number];
  covariance: number[][];
}

/** The design's rows, the constant first. */
const rowsOf = (design: readonly number[][]): number[][] => (design[0] ?? []).map((_, row) => design.map((column) => column[row] ?? 0));

/** Each row's propensity, the logit's fitted probability; #NUM! when the logit is separated or does not settle. */
function propensities(ts: number[], design: number[][]): Read<number[]> {
  const fit = fitLogit({ ys: ts, design });
  if (isSpreadsheetErrorValue(fit)) return NUM_ERROR;
  const ps = etasAt(design, fit.coefficients).map(logistic);
  return ps.every((p) => p > 0 && p < 1) ? ps : NUM_ERROR;
}

/** The weighted least-squares coefficients of y on the rows in `arm`, the constant first: #NUM! when the arm has
 *  no more rows than columns or its design is rank deficient. */
function armFit(rows: readonly number[][], ys: readonly number[], weights: readonly (number | null)[]): Read<number[]> {
  const kept = weights.flatMap((weight, i) => (weight === null ? [] : [i]));
  const width = rows[0]?.length ?? 0;
  if (kept.length <= width) return NUM_ERROR;
  const roots = kept.map((i) => Math.sqrt(weights[i] ?? 0));
  const columns = Array.from({ length: width - 1 }, (_, j) => kept.map((i, k) => (rows[i]?.[j + 1] ?? 0) * (roots[k] ?? 0)));
  const fit = fitRegression({ ys: kept.map((i, k) => (ys[i] ?? 0) * (roots[k] ?? 0)), columns, byRows: false }, true, roots);
  return fit.kept.every(Boolean) ? [fit.intercept, ...fit.coefficients] : NUM_ERROR;
}

/** The two arms' predictions at every row: the control arm's, then the treated arm's. */
function armPredictions(rows: number[][], data: TreatmentData, armWeightsAt: (i: number) => [number, number]): Read<[number[], number[]]> {
  const control = armFit(
    rows,
    data.ys,
    data.ts.map((t, i) => (t === 0 ? armWeightsAt(i)[0] : null)),
  );
  const treated = armFit(
    rows,
    data.ys,
    data.ts.map((t, i) => (t === 1 ? armWeightsAt(i)[1] : null)),
  );
  if (isSpreadsheetErrorValue(control) || isSpreadsheetErrorValue(treated)) return NUM_ERROR;
  return [rows.map((row) => dot(row, control)), rows.map((row) => dot(row, treated))];
}

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/** IPW's effect and POM0: the IPW-weighted means of each arm's outcomes. */
function ipwEstimates(part: Part, observations: readonly Observation[]): [number, number] {
  const weighted = (arm: number): number => {
    const inArm = observations.filter((o) => o.t === arm);
    const weights = inArm.map((o) => IPW_WEIGHT[part](o.t, o.p)[0]);
    return (
      dot(
        weights,
        inArm.map((o) => o.y),
      ) / weights.reduce((sum, weight) => sum + weight, 0)
    );
  };
  const pom0 = weighted(0);
  return [weighted(1) - pom0, pom0];
}

/** The effect and POM0 of RA, IPWRA (predictions averaged over the part's population) or AIPW (each prediction
 *  corrected by its residual over the propensity). */
function regressionEstimates(method: Method, observations: readonly Observation[]): [number, number] {
  const augmented = method === "aipw";
  const treatedMeans = observations.map((o) => o.share * (augmented ? o.f1 + (o.t * (o.y - o.f1)) / o.p : o.f1));
  const controlMeans = observations.map((o) => o.share * (augmented ? o.f0 + ((1 - o.t) * (o.y - o.f0)) / (1 - o.p) : o.f0));
  const pom0 = mean(controlMeans);
  return [mean(treatedMeans) - pom0, pom0];
}

/** Each row as an observation: its design row, propensity (½ where the method has no logit), predictions and weights. */
function observationsOf(method: Method, part: Part, data: TreatmentData, design: number[][]): Read<Observation[]> {
  const rows = rowsOf(design);
  const ps = method === "ra" ? data.ts.map(() => 1 / 2) : propensities(data.ts, design);
  if (isSpreadsheetErrorValue(ps)) return ps;
  const arms = ps.map((p) => armWeights(method, part, p));
  const weightsAt = (i: number): [number, number] => [arms[i]?.control[0] ?? 0, arms[i]?.treated[0] ?? 0];
  const predictions = method === "ipw" ? [data.ys.map(() => 0), data.ys.map(() => 0)] : armPredictions(rows, data, weightsAt);
  if (isSpreadsheetErrorValue(predictions)) return predictions;
  const shares = populationShares(method === "aipw" ? "ate" : part, data.ts);
  return rows.map((z, i) => ({
    z,
    y: data.ys[i] ?? 0,
    t: data.ts[i] ?? 0,
    p: ps[i] ?? 0,
    f0: predictions[0][i] ?? 0,
    f1: predictions[1][i] ?? 0,
    share: shares[i] ?? 0,
    arms: arms[i] ?? { control: [1, 0], treated: [1, 0] },
  }));
}

/** The effect and POM0 under a method and part, with their sandwich covariance; #NUM! where a model the method uses
 *  cannot be fitted or the answer is not finite. */
export function treatmentEffect(data: TreatmentData, method: Method, part: Part): Read<TreatmentEffect> {
  const { data: logit } = logitDesign(data.ts, data.columns, true);
  const observations = observationsOf(method, part, data, logit.design);
  if (isSpreadsheetErrorValue(observations)) return observations;
  const [effect, pom0] = method === "ipw" ? ipwEstimates(part, observations) : regressionEstimates(method, observations);
  if (!Number.isFinite(effect) || !Number.isFinite(pom0)) return NUM_ERROR;
  const layout = layoutOf(method, logit.design.length);
  const contributions = observations.map((o) => contribution({ method, part, effect, pom0 }, layout, o));
  const covariance = effectCovariance(contributions, layout.size);
  return isSpreadsheetErrorValue(covariance) ? covariance : { estimates: [effect, pom0], covariance };
}
