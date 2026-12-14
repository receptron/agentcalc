/**
 * QUADPROG's active-set steps, over the null space of the working constraints' normals: the objective's minimiser
 * there, or a ray along which it falls without curving; and the working constraints' multipliers. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { symmetricEigen } from "./eigen-math";
import { orthogonalComplement } from "./factorization-math";
import { dot, euclidean, transpose } from "./linear-algebra-math";
import { leastSquaresSolution } from "./least-squares-solve-math";
import type { Matrix } from "./matrix-math";

// The share of a scale below which a curvature, a gradient component or a normal's reach is taken for rounding: far
// above what a computed covariance or Gram matrix leaves (a few ε of its norm), far below what a sheet's own figures make.
export const ROUNDING_SHARE = 1e-10;

/** A step from x: to the subspace's minimiser (`ray` false, its full length), or along a ray that never curves up. */
export interface SubspaceStep {
  direction: number[];
  ray: boolean;
}

/** The curvature the step works with: Q, symmetric, and its largest eigenvalue's magnitude. */
export interface Curvature {
  q: Matrix;
  scale: number;
}

const times = (matrix: Matrix, vector: readonly number[]): number[] => matrix.map((row) => dot(row, vector));

/** An orthonormal basis of the directions every normal is perpendicular to, one column each; n×n identity for none. */
export function nullSpace(normals: Matrix, n: number): Matrix {
  return orthogonalComplement(Array.from({ length: n }, (_, at) => normals.map((normal) => normal[at] ?? 0)));
}

/** Whether `normal` reaches outside the span of the working normals, by more than rounding. */
export function isIndependent(basis: Matrix, normal: readonly number[]): boolean {
  return euclidean(times(transpose(basis), normal)) > ROUNDING_SHARE * euclidean(normal);
}

/** Zᵀ·Q·Z made exactly symmetric, so the eigen solve reads it as symmetric whatever the rounding. */
function reducedHessian(q: Matrix, basis: Matrix): Matrix {
  const columns = transpose(basis);
  const qz = columns.map((column) => times(q, column));
  const product = columns.map((left) => qz.map((right) => dot(left, right)));
  return product.map((row, i) => row.map((value, j) => value / 2 + (product[j]?.[i] ?? 0) / 2));
}

/** Σ weight_j·column_j over the basis' columns, back in x's coordinates. */
const combined = (basis: Matrix, weights: readonly number[]): number[] => basis.map((row) => dot(row, weights));

/** The weights over Zᵀ·Q·Z's eigenvectors: −s/λ on curved ones (the minimiser), −s on flat ones (the ray). */
function eigenWeights(values: readonly number[], components: readonly number[], floor: number, ray: boolean): number[] {
  return values.map((value, j) => {
    const flat = value <= floor;
    if (flat !== ray) return 0;
    return ray ? -(components[j] ?? 0) : -(components[j] ?? 0) / value;
  });
}

/** The step from x with gradient g over the null space Z of the working normals: a ray when a flat direction lowers
 *  the objective by more than rounding of `gradientScale`, else the minimiser, the minimum-norm one when Q is flat there. */
export function subspaceStep(curvature: Curvature, basis: Matrix, gradient: readonly number[], gradientScale: number): SubspaceStep | SpreadsheetError {
  const zero = gradient.map(() => 0);
  if ((basis[0]?.length ?? 0) === 0) return { direction: zero, ray: false };
  const eigen = symmetricEigen(reducedHessian(curvature.q, basis));
  if (isSpreadsheetErrorValue(eigen)) return eigen;
  const vectors = transpose(eigen.vectors);
  const components = vectors.map((vector) => dot(vector, times(transpose(basis), gradient)));
  const floor = ROUNDING_SHARE * curvature.scale;
  const flatPull = euclidean(components.filter((_, j) => (eigen.values[j] ?? 0) <= floor));
  const ray = flatPull > ROUNDING_SHARE * gradientScale;
  const weights = eigenWeights(eigen.values, components, floor, ray);
  const reduced = eigen.vectors.map((row) => dot(row, weights));
  return { direction: combined(basis, reduced), ray };
}

/** The multipliers λ with Nᵀ·λ = −g, least squares over the working normals N: λ_i ≥ 0 on an inequality at the optimum. */
export function workingMultipliers(normals: Matrix, gradient: readonly number[]): number[] | SpreadsheetError {
  if (normals.length === 0) return [];
  return leastSquaresSolution(
    transpose(normals),
    gradient.map((value) => -value),
  );
}
