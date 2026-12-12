/**
 * MIXEDLM's and MIXEDLM.RANDOM's tables from a fit, as statsmodels' MixedLMResults reports them: the fixed
 * effects with standard errors from the inverse of minus the Hessian over (β, Ψ), z, p and the 95% interval;
 * then the random-effects covariance (scaled) with its standard errors, the scale and the log-likelihood.
 * The predicted random effects (BLUPs) of a group are Ψ Zᵀ V⁻¹ r. The fit is of y / unit: β, the residuals
 * and the standard deviations scale back by unit, the variances by unit² (#NUM! past the largest number). Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { dot, transpose } from "./linear-algebra-math";
import { inverse } from "./matrix-math";
import { lowerPairs } from "./mixedlm-curvature-math";
import type { MixedFit } from "./mixedlm-fit-math";
import { residuals, scaleDegrees, type MixedDesign } from "./mixedlm-likelihood-math";
import { testedRow } from "./tested-coefficients-math";

/** The names: the fixed-effect variables (constant first) and the random-effect ones (the group first). */
export interface MixedNames {
  fixed: CellValue[];
  random: string[];
}

const HEADER: CellValue[] = ["", "Coef.", "Std.Err.", "z", "P>|z|", "[0.025", "0.975]"];
const BLANKS: CellValue[] = ["", "", "", ""];

const finiteOrNum = (value: number): CellValue => (Number.isFinite(value) ? value : NUM_ERROR);
const rootOrNum = (value: number, unit: number): CellValue => (value >= 0 ? finiteOrNum(Math.sqrt(value) * unit) : NUM_ERROR);

/** statsmodels' names for cov_re's entries: "Group Var", "Group x a Cov", "a Var", … */
const covarianceName = (names: readonly string[], [i, j]: [number, number]): string =>
  i === j ? `${names[i] ?? ""} Var` : `${names[j] ?? ""} x ${names[i] ?? ""} Cov`;

/** The diagonal of the inverse of minus the full Hessian; NaN entries where it is singular. */
function covarianceDiagonal(fit: MixedFit): number[] {
  const inverted = inverse(fit.curvature.full.map((row) => row.map((value) => -value)));
  return fit.curvature.full.map((_, i) => (isSpreadsheetErrorValue(inverted) ? Number.NaN : (inverted[i]?.[i] ?? Number.NaN)));
}

/** The scale of y / unit. */
const scaleOf = (design: MixedDesign, fit: MixedFit): number => fit.profile.quadratic / scaleDegrees(design);

/** The fixed effects' rows, a standard error that does not exist as #NUM!. */
function fixedRows(fit: MixedFit, diagonal: readonly number[], names: MixedNames): CellValue[][] {
  return fit.profile.beta.map((coefficient, i) => {
    const row = testedRow(names.fixed[i] ?? "", coefficient * fit.unit, Math.sqrt(diagonal[i] ?? Number.NaN) * fit.unit, { df: null });
    return row.map((cell) => (typeof cell === "number" ? finiteOrNum(cell) : cell));
  });
}

/** The random-effects covariance rows: each entry scaled, and its standard error √(scale · cov). */
function randomRows(fit: MixedFit, diagonal: readonly number[], names: MixedNames, scale: number): CellValue[][] {
  const width = fit.profile.beta.length;
  return lowerPairs(fit.psi.length).map(([i, j], a) => {
    const value = scale * (fit.psi[i]?.[j] ?? 0) * fit.unit * fit.unit;
    const entry: CellValue[] = [covarianceName(names.random, [i, j]), finiteOrNum(value), rootOrNum(scale * (diagonal[width + a] ?? Number.NaN), fit.unit)];
    return entry.concat(BLANKS);
  });
}

/** MIXEDLM's table. */
export function mixedTable(design: MixedDesign, fit: MixedFit, names: MixedNames): CellValue[][] {
  const diagonal = covarianceDiagonal(fit);
  const scale = scaleOf(design, fit);
  const summary: [string, CellValue][] = [
    ["Scale", finiteOrNum(scale * fit.unit * fit.unit)],
    ["Log-Likelihood", fit.profile.value - scaleDegrees(design) * Math.log(fit.unit)],
    ["No. Observations", design.ys.length],
    ["No. Groups", design.groups.length],
  ];
  return [
    HEADER,
    ...fixedRows(fit, diagonal, names),
    ...randomRows(fit, diagonal, names, scale),
    ...summary.map(([label, value]) => {
      const entry: CellValue[] = [label, value, ""];
      return entry.concat(BLANKS);
    }),
  ];
}

/** MIXEDLM.RANDOM's table: a header of the random-effect names, then each group's label and predicted effects. */
export function randomEffectsTable(fit: MixedFit, labels: readonly CellValue[], names: MixedNames): CellValue[][] {
  const rows = fit.profile.pieces.map((piece) => {
    const u = piece.vInverse.map((row) => dot(row, residuals(piece, fit.profile.beta)));
    const projected = transpose(piece.zs).map((column) => dot(column, u));
    return fit.psi.map((row) => finiteOrNum(dot(row, projected) * fit.unit));
  });
  const labelled = rows.map((effects, g) => {
    const label: CellValue[] = [labels[g] ?? ""];
    return label.concat(effects);
  });
  return [["", ...names.random], ...labelled];
}
