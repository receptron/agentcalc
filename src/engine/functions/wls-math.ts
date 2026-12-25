/**
 * WLS's rules: weighted least squares as statsmodels' `sm.WLS(y, X, weights=w).fit()`. y and each x
 * are multiplied by √w and fitted by LINEST's own least squares, the constant's column being √w, so
 * the coefficients and standard errors are those of the whitened fit; r² and F come from the weighted
 * sums of squares, about the weighted mean with a constant (Σ w y² without one), and Durbin-Watson from
 * the whitened residuals, as statsmodels' summary computes them. A robust covariance's exact scores refit the
 * unwhitened data with the weights, so no whitened product rounds before them.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fitRegression, linestTable, type Regression, type RegressionData } from "./linest-math";
import { scaledRegression, unscaledFit, unscaledTable, type ScaledRegression } from "./linestScale";
import type { OlsFit } from "./ols-math";
import { scaleExponent, scaledBy } from "./pairScale";
import type { ScoreSource } from "./exact-scores-math";
import { designOf, robustLinestTable, type RobustCovariance } from "./robust-covariance-math";
import { dot } from "./projection";
import { withinUnitInterval } from "./unitInterval";

type Read<T> = T | SpreadsheetError;

/** Each weight's square root, weights far from 1 first brought near it by an even power of two
 *  (scaleExponent's): the estimates do not depend on the weights' scale, and an even power keeps the
 *  root exact. */
const rootWeights = (weights: readonly number[]): number[] => scaledBy(weights, scaleExponent(weights)).map(Math.sqrt);

// √w multiplies each row, so a weight below the largest by more than 1/ε² puts its row below one
// unit in the last place of that row's values: it can no longer change the fit (statsmodels' pinv
// then answers wrong coefficients without a warning).
const RESOLVABLE_WEIGHT_RATIO = Number.EPSILON ** -2;

/** Weights WLS can fit with: numbers at least 0, not all 0, the positive ones within a ratio of 1/ε²
 *  of each other. */
export function isWeighting(weights: readonly number[]): boolean {
  if (!weights.every((weight) => weight >= 0 && Number.isFinite(weight))) return false;
  const positive = weights.filter((weight) => weight > 0);
  const [smallest, largest] = positive.reduce(([low, high], weight) => [Math.min(low, weight), Math.max(high, weight)], [Infinity, 0]);
  return positive.length > 0 && largest / smallest < RESOLVABLE_WEIGHT_RATIO;
}

const times = (values: readonly number[], roots: readonly number[]): number[] => values.map((value, row) => value * (roots[row] ?? 0));

/** The weighted total sum of squares of the whitened y: about the weighted mean with a constant. */
function totalSquares(ys: readonly number[], roots: readonly number[], withConstant: boolean): number {
  if (!withConstant) return dot(ys, ys);
  const mean = dot(roots, ys) / dot(roots, roots);
  const centred = ys.map((y, row) => y - (roots[row] ?? 0) * mean);
  return dot(centred, centred);
}

/** A ratio that has no value when its denominator is 0: #NUM!. */
const ratio = (numerator: number, denominator: number): Read<number> => (denominator === 0 ? NUM_ERROR : numerator / denominator);

/** LINEST's table of the whitened fit with r², F and the sums of squares made weighted. */
function weightedTable(table: CellValue[][], fit: Regression, ys: readonly number[], roots: readonly number[]): CellValue[][] {
  const ssresid = dot(fit.residuals, fit.residuals);
  const sstotal = totalSquares(ys, roots, fit.withConstant);
  const ssreg = sstotal - ssresid;
  const share = ratio(ssresid, sstotal);
  const rSquared = isSpreadsheetErrorValue(share) ? share : withinUnitInterval(1 - share);
  const [, sey] = table[2] ?? [];
  const [, df] = table[3] ?? [];
  const meanSquares = [ratio(ssreg, fit.kept.filter(Boolean).length), ratio(ssresid, typeof df === "number" ? df : 0)];
  const [model, residual] = meanSquares;
  const f = isSpreadsheetErrorValue(model) || isSpreadsheetErrorValue(residual) ? NUM_ERROR : ratio(model, residual);
  const width = table[0]?.length ?? 0;
  const pad = (values: CellValue[]): CellValue[] => [...values, ...(table[2] ?? []).slice(values.length, width)];
  return [table[0] ?? [], table[1] ?? [], pad([rSquared, sey ?? NUM_ERROR]), pad([f, df ?? NUM_ERROR]), pad([ssreg, ssresid])];
}

/** The exact scores' source: the design, y and weights as given, each column and y read at the power of two its
 *  whitened one was scaled by, so no unwhitened value rounds on the way. */
function weightedSource(data: RegressionData, weights: readonly number[], withConstant: boolean, scaled: ScaledRegression): ScoreSource {
  const powers = withConstant ? [0, ...scaled.xExponents] : scaled.xExponents;
  return { kind: "weighted", design: designOf(data, withConstant), powers, ys: data.ys, unitsPower: scaled.yExponent, weights };
}

/** The weighted fit OLS's summary lays out: the table at the data's own scale and the whitened residuals;
 *  with `robust`, its standard errors and F from that covariance of the whitened fit. */
export function weightedFit(
  data: RegressionData,
  weights: readonly number[],
  withConstant: boolean,
  robust: RobustCovariance | null = null,
): Omit<OlsFit, "yName" | "names"> {
  const roots = rootWeights(weights);
  const scaled = scaledRegression({ ...data, ys: times(data.ys, roots), columns: data.columns.map((column) => times(column, roots)) });
  const fit = fitRegression(scaled.data, withConstant, roots);
  const weighted = weightedTable(linestTable(fit, scaled.data, true), fit, scaled.data.ys, roots);
  const robustTable = (covariance: RobustCovariance): CellValue[][] =>
    robustLinestTable(weighted, fit, designOf(scaled.data, withConstant, roots), weightedSource(data, weights, withConstant, scaled), covariance);
  const table = robust ? robustTable(robust) : weighted;
  return { table: unscaledTable(table, scaled), residuals: unscaledFit(fit, scaled).residuals, kept: fit.kept, withConstant };
}
