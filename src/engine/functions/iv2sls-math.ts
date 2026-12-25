/**
 * Two-stage least squares as linearmodels' `IV2SLS(y, exog, endog, instruments).fit()` at its default
 * `debiased=False`: each endogenous column projected on the instruments (exog and the excluded
 * instruments), y fitted on exog and those projections, the residuals taken with the endogenous
 * columns themselves. The covariance is σ²(X̂ᵀX̂)⁻¹ with σ² = Σe²/n (unadjusted), or the sandwich of the
 * scores x̂ᵢeᵢ, summed per group when clustered, with no small-sample scale, the scores formed exactly from both stages
 * within the exact scores' work budget (iv-exact-scores-math.ts); inference is by z, and the
 * Wald statistic of every coefficient but the constant is tested against χ².
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { chiSquareUpper } from "./distribution-families-math";
import { coefficientTable, labelledRows } from "./econometric-table-math";
import { ivInputs } from "./iv-exact-scores-math";
import { isExactlyIdentified } from "./iv-identification-math";
import { baseCovariance, fullRankCoefficients, residualsOf, rSquaredOf, type PanelCovariance } from "./full-rank-fit-math";
import { orthogonalise } from "./linest-math";
import { projectedOut } from "./projection";
import { robustF } from "./robust-covariance-math";

type Read<T> = T | SpreadsheetError;

/** The data: y, the exogenous columns (the constant first when there is one), the endogenous columns,
 *  the excluded instruments, and every coefficient's name in order (exog, then endog). */
export interface IvData {
  ys: number[];
  exog: number[][];
  endog: number[][];
  instruments: number[][];
  withConstant: boolean;
  yName: CellValue;
  names: CellValue[];
}

/** Each endogenous column's projection on the instruments; instruments collinear with each other, or exactly not
 *  identifying every coefficient, are #NUM!. Past the exact work budget the doubles' projection decides. */
function firstStage(data: IvData): Read<number[][]> {
  const { exog, endog, instruments, withConstant } = data;
  const { basis, squaredLengths, kept } = orthogonalise([...exog, ...instruments], withConstant);
  if (!kept.every(Boolean) || isExactlyIdentified(data) === false) return NUM_ERROR;
  return endog.map((column) => {
    const { residual } = projectedOut(basis, squaredLengths, column);
    return column.map((value, row) => value - (residual[row] ?? 0));
  });
}

/** The Wald statistic of every coefficient but the constant and its χ² p. */
function waldRows(coefficients: number[], covariance: Read<number[][]>, data: IvData, type: PanelCovariance): [string, CellValue][] {
  const first = data.withConstant ? 1 : 0;
  const tested = coefficients.length - first;
  const f = robustF(coefficients, covariance, first, type.kind === "clustered" ? type.count - 1 : Infinity, tested);
  const wald = isSpreadsheetErrorValue(f) ? f : f * tested;
  return [
    ["Wald chi2", wald],
    ["Prob (Wald chi2)", isSpreadsheetErrorValue(wald) ? wald : chiSquareUpper(wald, tested)],
  ];
}

/** R², adjusted R² (n − 1 over the residual degrees of freedom with a constant, n without). */
function fitRows(data: IvData, residuals: number[], df: number): [string, CellValue][] {
  const n = data.ys.length;
  const r2 = rSquaredOf(data.ys, residuals, data.withConstant);
  const adjusted = isSpreadsheetErrorValue(r2) ? r2 : 1 - ((1 - r2) * (n - (data.withConstant ? 1 : 0))) / df;
  return [
    ["R-squared", r2],
    ["Adj. R-squared", adjusted],
  ];
}

interface IvFit {
  coefficients: number[];
  residuals: number[];
  covariance: Read<number[][]>;
  df: number;
}

/** Both stages and the covariance: a collinear design or no residual degrees of freedom is #NUM!. */
function ivFit(data: IvData, type: PanelCovariance): Read<IvFit> {
  const projected = firstStage(data);
  if (isSpreadsheetErrorValue(projected)) return projected;
  const design = [...data.exog, ...projected];
  const coefficients = fullRankCoefficients(design, data.ys, data.withConstant);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const df = data.ys.length - coefficients.length;
  if (df <= 0) return NUM_ERROR;
  const residuals = residualsOf(data.ys, [...data.exog, ...data.endog], coefficients);
  return {
    coefficients,
    residuals,
    covariance: baseCovariance(design, residuals, data.withConstant, type, {
      divisor: data.ys.length,
      source: { kind: "exact", inputs: (sumRows) => ivInputs(data, sumRows) },
    }),
    df,
  };
}

/** IV2SLS's summary: fewer instruments than endogenous columns is #VALUE!, a collinear design, instruments that
 *  exactly do not identify it, or no residual degrees of freedom #NUM!, one cluster #DIV/0!. */
export function ivSummary(data: IvData, type: PanelCovariance): Read<CellValue[][]> {
  if (data.instruments.length < data.endog.length) return VALUE_ERROR;
  if (type.kind === "clustered" && type.count < 2) return DIV_ZERO_ERROR;
  const fit = ivFit(data, type);
  if (isSpreadsheetErrorValue(fit)) return fit;
  const { coefficients, residuals, covariance, df } = fit;
  const table = coefficientTable(data.yName, { names: data.names, coefficients, covariance }, "normal");
  const counts: [string, CellValue][] = [
    ["No. Observations", data.ys.length],
    ["Df Residuals", df],
    ["Df Model", coefficients.length],
  ];
  return [...table, ...labelledRows([...fitRows(data, residuals, df), ...waldRows(coefficients, covariance, data, type), ...counts])];
}
