/**
 * TREATMENT.EFFECT's estimates: statsmodels' TreatmentEffect(OLS(y, X), treat, results_select=Logit(treat, X).fit())
 * with its ipw, ra, aipw and ipw_ra closed forms. The propensity is the logit of treat on a constant and the
 * covariates; RA, AIPW and IPWRA fit y on the same design in each arm (IPWRA weighting each arm to the part's
 * population). With a constant in every model, predictions do not depend on where the covariates start or on their
 * units, and each POM moves with its own arm's outcomes, so each covariate is centred and brought near 1, and each arm's
 * outcomes are taken about their own mean and brought near 1, by powers of two, and the answers carried back: rounding
 * then depends on neither. The rules for the weights and the standard errors live beside this file.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { fitRegression } from "./linest-math";
import { etasAt, fitLogit, logistic } from "./logit-math";
import { dot } from "./projection";
import { timesPowerOfTwo } from "./scaledNumber";
import { augmentedMeans, layoutOf, standardErrors, type Observation } from "./treatment-effect-sandwich-math";
import { armWeight, inverseWeight, populationShares, type Method, type Part, type Propensity } from "./treatment-effect-weights-math";

type Read<T> = T | SpreadsheetError;

/** The data: outcomes, treatments (0 or 1, both present) and the covariates' columns. */
export interface TreatmentData {
  ys: number[];
  ts: number[];
  columns: number[][];
}

/** The effect (ATE, ATT or ATC), POM0 and POM1, each with its standard error. */
export interface TreatmentEffect {
  estimates: number[];
  errors: number[];
}

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The power of two nearest below the values' largest magnitude, 0 for values all 0. */
function exponentOf(values: readonly number[]): number {
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  return largest > 0 ? Math.floor(Math.log2(largest)) : 0;
}

const scaledBy = (values: readonly number[], exponent: number): number[] => values.map((value) => timesPowerOfTwo(value, -exponent));
const nearOne = (values: readonly number[]): number[] => scaledBy(values, exponentOf(values));

/** A covariate brought near 1 first, so that its sum cannot overflow, then centred on its mean and brought near 1. */
function preparedColumn(column: readonly number[]): number[] {
  const scaled = nearOne(column);
  const centre = mean(scaled);
  return nearOne(scaled.map((x) => x - centre));
}

/** The outcomes as the fit sees them: each arm's about its own mean (its origin), all brought near 1 twice, once
 *  before the means are taken (`scale`) and once after (`deviationScale`). */
interface Outcome {
  origins: [number, number];
  scale: number;
  deviationScale: number;
  deviations: number[];
}

function outcomeOf(ys: readonly number[], ts: readonly number[]): Outcome {
  const scale = exponentOf(ys);
  const scaled = scaledBy(ys, scale);
  const [control = 0, treated = 0] = [0, 1].map((arm) => mean(scaled.filter((_, i) => ts[i] === arm)));
  const centred = scaled.map((y, i) => y - (ts[i] === 1 ? treated : control));
  const deviationScale = exponentOf(centred);
  return { origins: [control, treated], scale, deviationScale, deviations: scaledBy(centred, deviationScale) };
}

/** The design by columns and by rows. */
interface Design {
  design: number[][];
  rows: number[][];
}

/** Each row's propensity and its two arm predictions. */
interface FittedModels {
  propensity: Propensity[];
  predictions: [number, number][];
}

/** The design: 1, then each covariate prepared, by columns and by rows. */
function designOf(columns: readonly number[][], rows: number): Design {
  const design = [new Array<number>(rows).fill(1), ...columns.map(preparedColumn)];
  return { design, rows: Array.from({ length: rows }, (_, row) => design.map((column) => column[row] ?? 0)) };
}

/** Each row's propensity, p and 1 − p from opposite sides of the logistic; #NUM! when the logit is separated or does
 *  not settle, or a row's own arm has a probability that rounds to 0. */
function propensities(ts: number[], design: number[][]): Read<Propensity[]> {
  const fit = fitLogit({ ys: ts, design });
  if (isSpreadsheetErrorValue(fit)) return NUM_ERROR;
  const all = etasAt(design, fit.coefficients).map((eta) => ({ p: logistic(eta), q: logistic(-eta) }));
  return all.every((at, row) => (ts[row] === 1 ? at.p : at.q) > 0) ? all : NUM_ERROR;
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

/** Each row's predictions from the control arm's fit and the treated arm's, each arm fitted with its rows' weights. */
function armPredictions(rows: number[][], ys: readonly number[], arms: readonly { treated: boolean; weight: number }[]): Read<[number, number][]> {
  const fits = [false, true].map((treated) =>
    armFit(
      rows,
      ys,
      arms.map((arm) => (arm.treated === treated ? arm.weight : null)),
    ),
  );
  const [control, treated] = fits;
  if (!control || !treated || isSpreadsheetErrorValue(control) || isSpreadsheetErrorValue(treated)) return NUM_ERROR;
  return rows.map((row) => [dot(row, control), dot(row, treated)]);
}

/** What a method fits besides the means: the propensities (all ½ for RA, which has none) and the arm predictions
 *  (all 0 for IPW). */
function fittedModels(method: Method, part: Part, data: TreatmentData, design: Design): Read<FittedModels> {
  const propensity = method === "ra" ? data.ts.map(() => ({ p: 1 / 2, q: 1 / 2 })) : propensities(data.ts, design.design);
  if (isSpreadsheetErrorValue(propensity)) return propensity;
  const arms = propensity.map((at, i) => ({ treated: data.ts[i] === 1, weight: armWeight(method, part, data.ts[i] === 1, at)[0] }));
  const predictions = method === "ipw" ? data.ys.map((): [number, number] => [0, 0]) : armPredictions(design.rows, data.ys, arms);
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
    return { z, y: data.ys[i] ?? 0, treated, propensity, predictions, share: shares[i] ?? 0, ...weights };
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

/** The effect, POM0 and POM1 in y's units from those about each arm's origin; #NUM! where one is not finite. */
function restored({ origins: [control, treated], scale, deviationScale }: Outcome, [pom0, pom1]: number[], errors: number[]): Read<TreatmentEffect> {
  const fromDeviations = (value: number): number => timesPowerOfTwo(value, deviationScale);
  const estimates = [treated - control + fromDeviations((pom1 ?? 0) - (pom0 ?? 0)), control + fromDeviations(pom0 ?? 0), treated + fromDeviations(pom1 ?? 0)];
  const answer = {
    estimates: estimates.map((value) => timesPowerOfTwo(value, scale)),
    errors: errors.map((error) => timesPowerOfTwo(error, scale + deviationScale)),
  };
  return [...answer.estimates, ...answer.errors].every(Number.isFinite) ? answer : NUM_ERROR;
}

/** The effect, POM0 and POM1 under a method and part with their standard errors, in y's units; #NUM! where a model
 *  the method uses cannot be fitted or the answer is not finite. */
export function treatmentEffect(data: TreatmentData, method: Method, part: Part): Read<TreatmentEffect> {
  const outcome = outcomeOf(data.ys, data.ts);
  const design = designOf(data.columns, data.ys.length);
  const observations = observationsOf(method, part, { ...data, ys: outcome.deviations }, design);
  if (isSpreadsheetErrorValue(observations)) return observations;
  const poms = meansOf(method, observations);
  const errors = standardErrors(method, layoutOf(method, design.design.length), poms, observations);
  return isSpreadsheetErrorValue(errors) ? errors : restored(outcome, poms, errors);
}
