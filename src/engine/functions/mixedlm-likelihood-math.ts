/**
 * The Gaussian linear mixed model's log-likelihood as statsmodels' MixedLM computes it, with the scale
 * profiled out and the fixed effects at their generalised least squares estimate: y = Xβ + Zb + e per group,
 * b ~ N(0, σ²Ψ), e ~ N(0, σ²I), so each group's covariance is σ²V with V = I + ZΨZᵀ. Under REML the
 * restricted log-likelihood. Also its gradient and Hessian over the entries of Ψ (its lower triangle, an
 * off-diagonal entry standing for both), and the Hessian over (β, Ψ) that statsmodels inverts for its
 * standard errors. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { cholesky, dot, transpose } from "./linear-algebra-math";
import { inverse, type Matrix } from "./matrix-math";

/** The data: y, the fixed-effect design X (a constant first), the random-effect design Z, the members of
 *  each group (row indexes), and whether the likelihood is restricted. */
export interface MixedDesign {
  ys: number[];
  xs: number[][];
  zs: number[][];
  groups: number[][];
  reml: boolean;
}

/** One group's pieces at a Ψ: V⁻¹, its rows of X and Z, and y. */
interface GroupPiece {
  vInverse: Matrix;
  xs: Matrix;
  zs: Matrix;
  ys: number[];
}

/** The profile at a Ψ: β, XᵀV⁻¹X, the quadratic form of the residuals, and the log-likelihood. */
export interface Profile {
  beta: number[];
  information: Matrix;
  quadratic: number;
  value: number;
  pieces: GroupPiece[];
}

const LOG_TWO_PI = Math.log(2 * Math.PI);

const times = (matrix: Matrix, vector: readonly number[]): number[] => matrix.map((row) => dot(row, vector));

const sumMatrices = (matrices: readonly Matrix[], size: number): Matrix =>
  matrices.reduce(
    (sum, matrix) => sum.map((row, i) => row.map((value, j) => value + (matrix[i]?.[j] ?? 0))),
    Array.from({ length: size }, () => Array.from({ length: size }, () => 0)),
  );

/** log |M| of a positive definite M; null when it is not one. */
export function logDeterminant(matrix: Matrix): number | null {
  const lower = cholesky(matrix);
  return isSpreadsheetErrorValue(lower) ? null : 2 * lower.reduce((sum, row, i) => sum + Math.log(row[i] ?? 0), 0);
}

/** A group's V = I + ZΨZᵀ, its inverse and log determinant; null when V is not positive definite. */
function groupPiece(design: MixedDesign, members: readonly number[], psi: Matrix): { piece: GroupPiece; logDet: number } | null {
  const zs = members.map((row) => design.zs[row] ?? []);
  const v = zs.map((left, i) => zs.map((right, j) => (i === j ? 1 : 0) + dot(times(psi, left), right)));
  const logDet = logDeterminant(v);
  const vInverse = inverse(v);
  if (logDet === null || isSpreadsheetErrorValue(vInverse)) return null;
  return { piece: { vInverse, xs: members.map((row) => design.xs[row] ?? []), zs, ys: members.map((row) => design.ys[row] ?? 0) }, logDet };
}

/** Σ XᵀV⁻¹X and Σ XᵀV⁻¹y over the groups. */
function normalEquations(pieces: readonly GroupPiece[], width: number): { information: Matrix; moment: number[] } {
  const parts = pieces.map(({ vInverse, xs, ys }) => {
    const weighted = transpose(xs).map((column) => times(vInverse, column));
    return { information: weighted.map((row) => transpose(xs).map((column) => dot(row, column))), moment: weighted.map((row) => dot(row, ys)) };
  });
  const information = sumMatrices(
    parts.map((part) => part.information),
    width,
  );
  const moment = parts.reduce(
    (sum, part) => sum.map((value, i) => value + (part.moment[i] ?? 0)),
    Array.from({ length: width }, () => 0),
  );
  return { information, moment };
}

/** The residuals of a group at β. */
export const residuals = (piece: GroupPiece, beta: readonly number[]): number[] => piece.ys.map((y, i) => y - dot(piece.xs[i] ?? [], beta));

/** The degrees of freedom the scale is estimated on: n − p under REML, n under ML. */
export const scaleDegrees = (design: MixedDesign): number => design.ys.length - (design.reml ? (design.xs[0]?.length ?? 0) : 0);

/** statsmodels' log-likelihood from its parts: the groups' log determinants, the quadratic form and, under
 *  REML, log |XᵀV⁻¹X|. */
function likelihoodValue(design: MixedDesign, logDets: number, quadratic: number, informationLogDet: number): number {
  const fac = scaleDegrees(design);
  const restricted = design.reml ? informationLogDet : 0;
  return -logDets / 2 - (fac * Math.log(quadratic)) / 2 - restricted / 2 - (fac * LOG_TWO_PI) / 2 + (fac * Math.log(fac)) / 2 - fac / 2;
}

/** The profile log-likelihood at Ψ; null where a V or XᵀV⁻¹X is not positive definite or the value is not finite. */
export function profileAt(design: MixedDesign, psi: Matrix): Profile | null {
  const found = design.groups.map((members) => groupPiece(design, members, psi));
  if (!found.every((entry) => entry !== null)) return null;
  const pieces = found.flatMap((entry) => (entry ? [entry.piece] : []));
  const { information, moment } = normalEquations(pieces, design.xs[0]?.length ?? 0);
  const informationInverse = inverse(information);
  const informationLogDet = logDeterminant(information);
  if (isSpreadsheetErrorValue(informationInverse) || informationLogDet === null) return null;
  const beta = times(informationInverse, moment);
  const quadratic = pieces.reduce((sum, piece) => {
    const r = residuals(piece, beta);
    return sum + dot(r, times(piece.vInverse, r));
  }, 0);
  const logDets = found.reduce((sum, entry) => sum + (entry?.logDet ?? 0), 0);
  const value = likelihoodValue(design, logDets, quadratic, informationLogDet);
  return Number.isFinite(value) ? { beta, information, quadratic, value, pieces } : null;
}
