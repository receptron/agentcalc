/**
 * TREATMENT.EFFECT's estimates: statsmodels' TreatmentEffect(OLS(y, X), treat, results_select=Logit(treat, X).fit())
 * with its ipw, ra, aipw and ipw_ra closed forms. The propensity is the logit of treat on a constant and the
 * covariates; RA, AIPW and IPWRA fit y on a constant and the covariates in each arm (IPWRA weighting each arm to the
 * part's population). The units it fits in live in treatment-effect-scale-math.ts, the weights and the standard errors
 * beside them.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { fitRegression } from "./linest-math";
import { etasAt, fitLogit, logistic, type LogitData, type LogitFit } from "./logit-math";
import { dot } from "./projection";
import type { ScaledNumber } from "./scaledNumber";
import { augmentedMeans, layoutOf, standardErrors, type Observation } from "./treatment-effect-sandwich-math";
import { armColumns, armOutcomes, estimatesOf, preparedColumn } from "./treatment-effect-scale-math";
import { armWeight, inverseWeight, populationShares, type Method, type Part, type Propensity } from "./treatment-effect-weights-math";

type Read<T> = T | SpreadsheetError;

/** The data: outcomes, treatments (0 or 1, both present) and the covariates' columns. */
export interface TreatmentData {
  ys: number[];
  ts: number[];
  columns: number[][];
}

/** The effect (ATE, ATT or ATC), POM0 and POM1, each with its standard error, as scaled numbers in y's units. */
export interface TreatmentEffect {
  estimates: ScaledNumber[];
  errors: ScaledNumber[];
}

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The logit's design by columns and by rows, and each arm regression's by rows. */
interface Design {
  design: number[][];
  rows: number[][];
  armRows: [control: number[][], treated: number[][]];
}

/** Each row's propensity and its two arm predictions. */
interface FittedModels {
  propensity: Propensity[];
  predictions: [number, number][];
}

const byRows = (columns: readonly number[][], rows: number): number[][] => Array.from({ length: rows }, (_, row) => columns.map((column) => column[row] ?? 0));

/** The logit's design: 1, then each covariate prepared. */
const logitDesignOf = (columns: readonly number[][], ts: readonly number[]): number[][] => [ts.map(() => 1), ...columns.map(preparedColumn)];

/** The logit's design and each arm's basis, needed at the part's population. */
function designOf(columns: readonly number[][], ts: readonly number[], part: Part): Design {
  const design = logitDesignOf(columns, ts);
  const needed = populationShares(part, ts).map((share) => share > 0);
  const [control, treated] = [0, 1].map((arm) => byRows(armColumns(columns, ts, arm, needed), ts.length));
  return { design, rows: byRows(design, ts.length), armRows: [control ?? [], treated ?? []] };
}

/** Each row's propensity, p and 1 − p from opposite sides of the logistic; #NUM! when the logit is separated or does
 *  not settle. A design at least as wide as it is tall is one of those, refused before its information matrix, which
 *  would cost the width squared, is built. */
export function fittedPropensities(ts: number[], design: number[][], logitFitter: (data: LogitData) => Read<LogitFit> = fitLogit): Read<Propensity[]> {
  if (design.length >= ts.length) return NUM_ERROR;
  const fit = logitFitter({ ys: ts, design });
  if (isSpreadsheetErrorValue(fit)) return NUM_ERROR;
  return etasAt(design, fit.coefficients).map((eta) => ({ p: logistic(eta), q: logistic(-eta) }));
}

/** The propensities the weighting methods divide by: #NUM! also when a row's own arm has a probability that rounds
 *  to 0. */
function propensities(ts: number[], design: number[][]): Read<Propensity[]> {
  const all = fittedPropensities(ts, design);
  if (isSpreadsheetErrorValue(all)) return all;
  return all.every((at, row) => (ts[row] === 1 ? at.p : at.q) > 0) ? all : NUM_ERROR;
}

/** PROPENSITY: each row's fitted probability of treatment, from the same fit TREATMENT.EFFECT weights by. */
export function propensityScores(ts: number[], columns: readonly number[][]): Read<number[]> {
  const all = fittedPropensities(ts, logitDesignOf(columns, ts));
  return isSpreadsheetErrorValue(all) ? all : all.map((at) => at.p);
}

/** The weighted least-squares coefficients of y on the rows of one arm (a weight for each, null off the arm), the
 *  constant first: #NUM! when the arm has no more rows than columns or its design is rank deficient. */
function armFit(rows: readonly number[][], ys: readonly number[], weights: readonly (number | null)[]): Read<number[]> {
  const kept = weights.flatMap((weight, i) => (weight === null ? [] : [i]));
  const width = rows[0]?.length ?? 0;
  if (kept.length <= width) return NUM_ERROR;
  const roots = kept.map((i) => Math.sqrt(weights[i] ?? 0));
  const columns = Array.from({ length: width - 1 }, (_, j) => kept.map((i, k) => (rows[i]?.[j + 1] ?? 0) * (roots[k] ?? 0)));
  const fit = fitRegression({ ys: kept.map((i, k) => (ys[i] ?? 0) * (roots[k] ?? 0)), columns, byRows: false }, true, roots);
  return fit.kept.every(Boolean) ? [fit.intercept, ...fit.coefficients] : NUM_ERROR;
}

/** Each row's predictions from the control arm's fit and the treated arm's, each arm fitted in its own basis with its
 *  rows' weights. */
function armPredictions(armRows: Design["armRows"], ys: readonly number[], arms: readonly { treated: boolean; weight: number }[]): Read<[number, number][]> {
  const fits = [false, true].map((treated) =>
    armFit(
      armRows[Number(treated)],
      ys,
      arms.map((arm) => (arm.treated === treated ? arm.weight : null)),
    ),
  );
  const [control, treated] = fits;
  if (!control || !treated || isSpreadsheetErrorValue(control) || isSpreadsheetErrorValue(treated)) return NUM_ERROR;
  return ys.map((_, row) => [dot(armRows[0][row] ?? [], control), dot(armRows[1][row] ?? [], treated)]);
}

/** What a method fits besides the means: the propensities (all ½ for RA, which has none) and the arm predictions
 *  (all 0 for IPW). */
function fittedModels(method: Method, part: Part, data: TreatmentData, design: Design): Read<FittedModels> {
  const propensity = method === "ra" ? data.ts.map(() => ({ p: 1 / 2, q: 1 / 2 })) : propensities(data.ts, design.design);
  if (isSpreadsheetErrorValue(propensity)) return propensity;
  const arms = propensity.map((at, i) => ({ treated: data.ts[i] === 1, weight: armWeight(method, part, data.ts[i] === 1, at)[0] }));
  const predictions = method === "ipw" ? data.ys.map((): [number, number] => [0, 0]) : armPredictions(design.armRows, data.ys, arms);
  return isSpreadsheetErrorValue(predictions) ? predictions : { propensity, predictions };
}

/** Each row as an observation. */
function observationsOf(method: Method, part: Part, data: TreatmentData, design: Design): Read<Observation[]> {
  const models = fittedModels(method, part, data, design);
  if (isSpreadsheetErrorValue(models)) return models;
  const shares = populationShares(method === "aipw" ? "ate" : part, data.ts);
  return design.rows.map((z, i) => {
    const [treated, propensity] = [data.ts[i] === 1, models.propensity[i] ?? { p: 1 / 2, q: 1 / 2 }];
    const predictions = models.predictions[i] ?? [0, 0];
    const weights = { inverseWeight: inverseWeight(part, treated, propensity), armWeight: armWeight(method, part, treated, propensity) };
    const zArms: Observation["zArms"] = [design.armRows[0][i] ?? [], design.armRows[1][i] ?? []];
    return { z, zArms, y: data.ys[i] ?? 0, treated, propensity, predictions, share: shares[i] ?? 0, ...weights };
  });
}

/** IPW's POMs: each arm's IPW-weighted mean of y. */
function ipwMeans(observations: readonly Observation[]): number[] {
  return [false, true].map((treated) => {
    const inArm = observations.filter((o) => o.treated === treated);
    const weights = inArm.map((o) => o.inverseWeight[0]);
    return (
      dot(
        weights,
        inArm.map((o) => o.y),
      ) / weights.reduce((sum, weight) => sum + weight, 0)
    );
  });
}

/** The POMs: IPW's weighted means, AIPW's augmented means, or RA's and IPWRA's share-weighted predictions. */
function meansOf(method: Method, observations: readonly Observation[]): number[] {
  if (method === "ipw") return ipwMeans(observations);
  const means = observations.map((o) => (method === "aipw" ? augmentedMeans(o) : o.predictions.map((f) => o.share * f)));
  return [0, 1].map((arm) => mean(means.map((each) => each[arm] ?? 0)));
}

/** The effect, POM0 and POM1 under a method and part with their standard errors, as scaled numbers in y's units;
 *  #NUM! where a model the method uses cannot be fitted or an error is not finite. */
export function treatmentEffect(data: TreatmentData, method: Method, part: Part): Read<TreatmentEffect> {
  const outcomes = armOutcomes(data.ys, data.ts);
  const design = designOf(data.columns, data.ts, part);
  const observations = observationsOf(method, part, { ...data, ys: outcomes.deviations }, design);
  if (isSpreadsheetErrorValue(observations)) return observations;
  const poms = meansOf(method, observations);
  const errors = standardErrors(method, layoutOf(method, design.design.length), poms, observations, outcomes.exponents);
  return isSpreadsheetErrorValue(errors) ? errors : { estimates: estimatesOf(outcomes, poms), errors };
}
