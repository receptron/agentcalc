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
import { basisMeans, layoutOf, standardErrors, type Observation } from "./treatment-effect-sandwich-math";
import { armColumns, armOutcomes, compensatedSum, estimatesOf, preparedColumn, weightedMean } from "./treatment-effect-scale-math";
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

/** The logit's design by columns and by rows, the covariates, and the arms' rows the predictions are needed at. */
interface Design {
  design: number[][];
  rows: number[][];
  columns: readonly number[][];
  needed: boolean[];
}

type ArmRows = [control: number[][], treated: number[][]];

/** Each arm regression's basis by rows, its coefficients and its predictions at every row. */
interface ArmFits {
  armRows: ArmRows;
  coefficients: [control: number[], treated: number[]];
  predictions: [number, number][];
}

/** Each row's propensity and the arm fits (none for IPW). */
interface FittedModels extends ArmFits {
  propensity: Propensity[];
}

const byRows = (columns: readonly number[][], rows: number): number[][] => Array.from({ length: rows }, (_, row) => columns.map((column) => column[row] ?? 0));

/** The logit's design: 1, then each covariate prepared. */
const logitDesignOf = (columns: readonly number[][], ts: readonly number[]): number[][] => [ts.map(() => 1), ...columns.map(preparedColumn)];

/** The logit's design, with the rows each arm's predictions are needed at: its own and the part's population. */
function designOf(columns: readonly number[][], ts: readonly number[], part: Part): Design {
  const design = logitDesignOf(columns, ts);
  return { design, rows: byRows(design, ts.length), columns, needed: populationShares(part, ts).map((share) => share > 0) };
}

/** Each arm's basis by rows, centred as the arm's fit weights its rows. */
function armRowsOf(design: Design, ts: readonly number[], weights: readonly number[]): ArmRows {
  const [control, treated] = [0, 1].map((arm) => byRows(armColumns(design.columns, ts, arm, design.needed, weights), ts.length));
  return [control ?? [], treated ?? []];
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
function armPredictions(armRows: ArmRows, ys: readonly number[], arms: readonly { treated: boolean; weight: number }[]): Read<ArmFits> {
  const fits = [false, true].map((treated) =>
    armFit(
      armRows[Number(treated)],
      ys,
      arms.map((arm) => (arm.treated === treated ? arm.weight : null)),
    ),
  );
  const [control, treated] = fits;
  if (!control || !treated || isSpreadsheetErrorValue(control) || isSpreadsheetErrorValue(treated)) return NUM_ERROR;
  const predictions = ys.map((_, row): [number, number] => [dot(armRows[0][row] ?? [], control), dot(armRows[1][row] ?? [], treated)]);
  return { armRows, coefficients: [control, treated], predictions };
}

/** Each row's propensity (all ½ for RA, which has none) and its arm and the weight its arm's regression gives it. */
interface Weighting {
  propensity: Propensity[];
  arms: { treated: boolean; weight: number }[];
}

function weightingOf(method: Method, part: Part, ts: number[], design: Design): Read<Weighting> {
  const propensity = method === "ra" ? ts.map(() => ({ p: 1 / 2, q: 1 / 2 })) : propensities(ts, design.design);
  if (isSpreadsheetErrorValue(propensity)) return propensity;
  return { propensity, arms: propensity.map((at, i) => ({ treated: ts[i] === 1, weight: armWeight(method, part, ts[i] === 1, at)[0] })) };
}

/** What a method fits besides the means: the arm predictions (all 0 for IPW), beside the propensities. */
function fittedModels(method: Method, data: TreatmentData, design: Design, { propensity, arms }: Weighting): Read<FittedModels> {
  const weights = arms.map((arm) => arm.weight);
  const fits =
    method === "ipw"
      ? {
          armRows: [[], []] satisfies ArmRows,
          coefficients: [[], []] satisfies ArmFits["coefficients"],
          predictions: data.ys.map((): [number, number] => [0, 0]),
        }
      : armPredictions(armRowsOf(design, data.ts, weights), data.ys, arms);
  return isSpreadsheetErrorValue(fits) ? fits : { propensity, ...fits };
}

/** Each row as an observation. */
function observationsOf(method: Method, part: Part, data: TreatmentData, design: Design, models: FittedModels): Observation[] {
  const shares = populationShares(method === "aipw" ? "ate" : part, data.ts);
  return design.rows.map((z, i) => {
    const [treated, propensity] = [data.ts[i] === 1, models.propensity[i] ?? { p: 1 / 2, q: 1 / 2 }];
    const predictions = models.predictions[i] ?? [0, 0];
    const weights = { inverseWeight: inverseWeight(part, treated, propensity), armWeight: armWeight(method, part, treated, propensity) };
    const zArms: Observation["zArms"] = [models.armRows[0][i] ?? [], models.armRows[1][i] ?? []];
    return { z, zArms, y: data.ys[i] ?? 0, treated, propensity, predictions, share: shares[i] ?? 0, ...weights };
  });
}

/** IPW's POMs: each arm's IPW-weighted mean of y, both sums compensated so that small outcomes after large ones count. */
function ipwMeans(observations: readonly Observation[]): number[] {
  return [false, true].map((treated) => {
    const inArm = observations.filter((o) => o.treated === treated);
    const weights = inArm.map((o) => o.inverseWeight[0]);
    return compensatedSum(inArm.map((o, i) => (weights[i] ?? 0) * o.y)) / compensatedSum(weights);
  });
}

/** AIPW's correction at a row for each arm: the row's own arm's residual over its probability, 0 for the other. */
const correctionsAt = (o: Observation): [number, number] => {
  const own = (o.y - o.predictions[Number(o.treated)]) / (o.treated ? o.propensity.p : o.propensity.q);
  return o.treated ? [0, own] : [own, 0];
};

/** The POMs: IPW's weighted means; RA's and IPWRA's fits at the population's share-weighted mean basis; AIPW's fits at
 *  the mean basis plus the mean correction. A linear fit's mean prediction is its value at the mean basis, which keeps
 *  the constant when far rows' predictions cancel. */
function meansOf(method: Method, observations: readonly Observation[], coefficients: ArmFits["coefficients"]): number[] {
  if (method === "ipw") return ipwMeans(observations);
  const weightOf = method === "aipw" ? (): number => 1 : (o: Observation): number => o.share;
  return [0, 1].map((arm) => {
    const fitted = compensatedSum(basisMeans(observations, arm, weightOf).map((m, j) => m * (coefficients[arm]?.[j] ?? 0)));
    const corrections = observations.map((o) => correctionsAt(o)[arm]);
    return method === "aipw"
      ? compensatedSum([
          fitted,
          weightedMean(
            corrections,
            corrections.map(() => 1),
          ),
        ])
      : fitted;
  });
}

/** The effect, POM0 and POM1 under a method and part with their standard errors, as scaled numbers in y's units;
 *  #NUM! where a model the method uses cannot be fitted or an error is not finite. */
export function treatmentEffect(data: TreatmentData, method: Method, part: Part): Read<TreatmentEffect> {
  const design = designOf(data.columns, data.ts, part);
  const weighting = weightingOf(method, part, data.ts, design);
  if (isSpreadsheetErrorValue(weighting)) return weighting;
  const outcomes = armOutcomes(
    data.ys,
    data.ts,
    weighting.arms.map((arm) => arm.weight),
  );
  const deviated = { ...data, ys: outcomes.deviations };
  const models = fittedModels(method, deviated, design, weighting);
  if (isSpreadsheetErrorValue(models)) return models;
  const observations = observationsOf(method, part, deviated, design, models);
  const poms = meansOf(method, observations, models.coefficients);
  const errors = standardErrors(method, layoutOf(method, design.design.length), poms, observations, outcomes.exponents);
  return isSpreadsheetErrorValue(errors) ? errors : { estimates: estimatesOf(outcomes, poms), errors };
}
