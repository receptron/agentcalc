/**
 * LINEST, LOGEST, TREND and GROWTH over data far from 1: y and each x variable divided by their own
 * power of two (pairScale.ts), the fit made, and each answer multiplied back as it scales — a
 * coefficient with y over its x, the constant and the standard error of y with y, r², F and the
 * degrees of freedom not at all, the sums of squares with y². Data within range is not touched.
 */

import type { CellValue } from "../types";
import type { Regression, RegressionData } from "./linest-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";

/** Regression data scaled near 1, with the exponent each side was divided by. */
export interface ScaledRegression {
  data: RegressionData;
  yExponent: number;
  xExponents: number[];
}

export function scaledRegression(data: RegressionData): ScaledRegression {
  const yExponent = scaleExponent(data.ys);
  const xExponents = data.columns.map(scaleExponent);
  const columns = data.columns.map((column, index) => scaledBy(column, xExponents[index] ?? 0));
  return { data: { ...data, ys: scaledBy(data.ys, yExponent), columns }, yExponent, xExponents };
}

const isUnscaled = ({ yExponent, xExponents }: ScaledRegression): boolean => yExponent === 0 && xExponents.every((exponent) => exponent === 0);

const unscaledCell = (cell: CellValue, exponent: number): CellValue => (typeof cell === "number" ? timesPowerOfTwo(cell, exponent) : cell);

/** The exponent each cell of LINEST's table is multiplied back by, row by row: coefficients (last x
 *  first) and the constant, their standard errors, r² and the error of y, F and df, the sums of squares. */
function tableExponents({ yExponent, xExponents }: ScaledRegression): number[][] {
  const coefficients = [...xExponents.map((xExponent) => yExponent - xExponent).toReversed(), yExponent];
  return [coefficients, coefficients, [0, yExponent], [0, 0], [2 * yExponent, 2 * yExponent]];
}

/** LINEST's table over scaled data, multiplied back to the data's own scale. */
export function unscaledTable(table: CellValue[][], scaled: ScaledRegression): CellValue[][] {
  if (isUnscaled(scaled)) return table;
  const exponents = tableExponents(scaled);
  return table.map((row, rowIndex) => row.map((cell, column) => unscaledCell(cell, exponents[rowIndex]?.[column] ?? 0)));
}

/** A fit over scaled data given back at the data's own scale: each coefficient multiplied by y over
 *  its x, the constant and the residuals by y. A prediction then takes new x as written, which scaling could overflow. */
export function unscaledFit(fit: Regression, scaled: ScaledRegression): Regression {
  if (isUnscaled(scaled)) return fit;
  const coefficients = fit.coefficients.map((coefficient, index) => timesPowerOfTwo(coefficient, scaled.yExponent - (scaled.xExponents[index] ?? 0)));
  const residuals = fit.residuals.map((residual) => timesPowerOfTwo(residual, scaled.yExponent));
  return { ...fit, coefficients, intercept: timesPowerOfTwo(fit.intercept, scaled.yExponent), residuals };
}
