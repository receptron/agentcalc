/**
 * PanelOLS as linearmodels' `PanelOLS(y, X, entity_effects=…, time_effects=…).fit()` at its default
 * `debiased=True`: y and X with the effects taken out (panel-within-math.ts), fitted by least squares
 * with no constant. With df = n − k − the effects' df count (linearmodels' entities + periods − 1 with both, however
 * many parts the panel falls into), the unadjusted covariance is Σe²/df·(X̃ᵀX̃)⁻¹,
 * the robust one the sandwich times n/df, and the clustered one the sandwich of per-group score sums
 * times n/(n − k − e), e that count unless one effect alone is nested in the clusters (linearmodels'
 * auto_df). Inference is by t over df, F the robust Wald F over k and df.
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fUpper } from "./distribution-families-math";
import { coefficientTable, labelledRows } from "./econometric-table-math";
import type { ScoreSource } from "./exact-scores-math";
import { baseCovariance, fullRankCoefficients, residualsOf, rSquaredOf, scaledCovariance, type PanelCovariance } from "./full-rank-fit-math";
import { effectsInputs } from "./panel-exact-scores-math";
import { isAbsorbed, isNested, withinTransform, type PanelEffects } from "./panel-within-math";
import { robustF } from "./robust-covariance-math";

type Read<T> = T | SpreadsheetError;

/** y, the regressors' columns and names, and the panel's effects. */
export interface PanelData {
  ys: number[];
  columns: number[][];
  yName: CellValue;
  names: CellValue[];
  effects: PanelEffects;
}

/** The degrees of freedom the effects take from a clustered covariance: none when a single effect is
 *  nested in the clusters (linearmodels' auto_df), else their df count. */
function clusteredExtra(effects: PanelEffects, groups: readonly number[], rank: number): number {
  const single = effects.entityEffects !== effects.timeEffects;
  const effectGroups = effects.entityEffects ? effects.entities : effects.times;
  return single && effectGroups && isNested(effectGroups, groups) ? 0 : rank;
}

/** The fit's exact scores refit y where no effect is taken out, and otherwise take the effects out of the data as given
 *  exactly (panel-exact-scores-math.ts): demeaned columns round each value on its own, so no exact refit of them is the
 *  panel's fit. */
const withinSource = (data: PanelData, rank: number): ScoreSource =>
  rank === 0 ? { kind: "refit", ys: data.ys } : { kind: "exact", inputs: (sumRows) => effectsInputs(data.columns, data.ys, data.effects, sumRows) };

/** The covariance of the within fit at linearmodels' debiased scale; no degrees of freedom left is #NUM!. */
function panelCovariance(design: number[][], residuals: number[], type: PanelCovariance, data: PanelData, rank: number): Read<number[][]> {
  const { effects } = data;
  const source = withinSource(data, rank);
  const n = residuals.length;
  const df = n - design.length - rank;
  if (type.kind === "unadjusted") return baseCovariance(design, residuals, false, type, df, source);
  const extra = type.kind === "clustered" ? clusteredExtra(effects, type.groups, rank) : rank;
  const effective = n - design.length - extra;
  return effective <= 0 ? NUM_ERROR : scaledCovariance(baseCovariance(design, residuals, false, type, n, source), n / effective);
}

interface PanelFit {
  coefficients: number[];
  residuals: number[];
  within: number[];
  covariance: Read<number[][]>;
  df: number;
}

/** The within fit: a regressor the effects absorb, collinear regressors or no degrees of freedom left is #NUM!. */
function panelFit(data: PanelData, type: PanelCovariance): Read<PanelFit> {
  const { columns, rank } = withinTransform([data.ys, ...data.columns], data.effects);
  const [within = [], ...design] = columns;
  if (design.some((column, index) => isAbsorbed(data.columns[index] ?? [], column))) return NUM_ERROR;
  const coefficients = fullRankCoefficients(design, within, false);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const df = data.ys.length - coefficients.length - rank;
  if (df <= 0) return NUM_ERROR;
  const residuals = residualsOf(within, design, coefficients);
  return { coefficients, residuals, within, covariance: panelCovariance(design, residuals, type, data, rank), df };
}

/** R², the robust F and its p, the observations, entities, periods and residual degrees of freedom. */
function panelRows(data: PanelData, fit: PanelFit, type: PanelCovariance): [string, CellValue][] {
  const k = fit.coefficients.length;
  const f = robustF(fit.coefficients, fit.covariance, 0, type.kind === "clustered" ? type.count - 1 : Infinity);
  return [
    ["R-squared", rSquaredOf(fit.within, fit.residuals, false)],
    ["F-statistic", f],
    ["Prob (F-statistic)", isSpreadsheetErrorValue(f) ? f : fUpper(f, k, fit.df)],
    ["No. Observations", data.ys.length],
    ["Entities", data.effects.entityCount],
    ["Time periods", data.effects.times ? data.effects.timeCount : NA_ERROR],
    ["Df Residuals", fit.df],
  ];
}

/** PANELOLS's summary. */
export function panelSummary(data: PanelData, type: PanelCovariance): Read<CellValue[][]> {
  const fit = panelFit(data, type);
  if (isSpreadsheetErrorValue(fit)) return fit;
  const table = coefficientTable(data.yName, { names: data.names, coefficients: fit.coefficients, covariance: fit.covariance }, fit.df);
  return [...table, ...labelledRows(panelRows(data, fit, type))];
}
