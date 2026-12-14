/**
 * The active-set search's linear algebra over the null space of the working constraints' normals: the objective's
 * minimiser there, or a ray along which it falls without curving; whether x is already stationary; and the working
 * constraints' multipliers with their rounding. Every test compares a quantity with the rounding of the very terms it
 * is summed from, never with a global scale, so a large coefficient elsewhere cannot hide a small effect. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { symmetricEigen } from "./eigen-math";
import { orthogonalComplement } from "./factorization-math";
import { dot, transpose } from "./linear-algebra-math";
import { leastSquaresSolution } from "./least-squares-solve-math";
import type { Matrix } from "./matrix-math";

// The share of a sum's own terms within which it is taken for rounding: far above the few ε a dot product, a covariance
// or an eigen solve leaves, far below what a sheet's own figures make.
export const ROUNDING_SHARE = 1e-10;

/** A step from x: to the subspace's minimiser (`ray` false, its full length), or along a ray that never curves up. */
export interface SubspaceStep {
  direction: number[];
  ray: boolean;
}

/** The objective's curvature: Q, symmetric, and its largest eigenvalue's magnitude. */
export interface Curvature {
  q: Matrix;
  scale: number;
}

export const times = (matrix: Matrix, vector: readonly number[]): number[] => matrix.map((row) => dot(row, vector));

/** ROUNDING_SHARE of Σ|uᵢ·vᵢ|: how far u·v can be from its exact value, generously. */
export const productNoise = (u: readonly number[], v: readonly number[]): number =>
  ROUNDING_SHARE * u.reduce((sum, value, at) => sum + Math.abs(value * (v[at] ?? 0)), 0);

/** Σ|uᵢ|·driftᵢ: how far u·x can move when each xᵢ is off by up to driftᵢ. */
export const carried = (u: readonly number[], drift: readonly number[]): number => u.reduce((sum, value, at) => sum + Math.abs(value) * (drift[at] ?? 0), 0);

/** Each gradient entry's rounding at x: ROUNDING_SHARE of Σ_k |Q_jk·x_k| + |c_j|. Where x drifted from its exact path
 *  does not enter: the gradient is evaluated at the x the search holds. */
export function gradientNoise(curvature: Curvature, c: readonly number[], x: readonly number[]): number[] {
  return curvature.q.map((row, j) => productNoise(row, x) + ROUNDING_SHARE * Math.abs(c[j] ?? 0));
}

/** A gradient and each entry's rounding. */
export interface NoisyGradient {
  gradient: number[];
  noise: number[];
}

/** g + Nᵀ·λ for the least-squares λ: g with its part along the working normals taken out, so a basis direction that
 *  leans on a normal by rounding meets no large component there. Each entry's rounding grows by that of its terms. */
export function reducedGradient(normals: Matrix, raw: NoisyGradient): NoisyGradient | SpreadsheetError {
  if (normals.length === 0) return raw;
  const lambda = leastSquaresSolution(
    transpose(normals),
    raw.gradient.map((value) => -value),
  );
  if (isSpreadsheetErrorValue(lambda)) return lambda;
  const columns = transpose(normals);
  return {
    gradient: raw.gradient.map((value, k) => value + dot(columns[k] ?? [], lambda)),
    noise: raw.noise.map((value, k) => value + ROUNDING_SHARE * Math.abs(raw.gradient[k] ?? 0) + productNoise(columns[k] ?? [], lambda)),
  };
}

/** An orthonormal basis of the directions every normal is perpendicular to, one column each; n×n identity for none. */
export function nullSpace(normals: Matrix, n: number): Matrix {
  return orthogonalComplement(Array.from({ length: n }, (_, at) => normals.map((normal) => normal[at] ?? 0)));
}

// The least-squares weights of a normal against others are exact to a few ε of the normal's own size; a residual entry
// within this share of its largest entry can be their rounding.
const DEPENDENCE_SHARE = 64 * Number.EPSILON;

/** Whether `normal` reaches outside the span of the working normals: some entry of its least-squares residual against
 *  them passes the rounding of that entry's own terms and of the weights. */
export function isIndependent(normals: Matrix, normal: readonly number[]): boolean {
  if (normals.length === 0) return normal.some((value) => value !== 0);
  const columns = transpose(normals);
  const weights = leastSquaresSolution(columns, normal);
  if (isSpreadsheetErrorValue(weights)) return false;
  const weightNoise = DEPENDENCE_SHARE * Math.max(...normal.map(Math.abs));
  return normal.some((value, k) => {
    const row = columns[k] ?? [];
    return Math.abs(value - dot(row, weights)) > ROUNDING_SHARE * Math.abs(value) + productNoise(row, weights) + weightNoise;
  });
}

/** Whether g has no component along a direction w beyond the rounding its entries carry. */
const isLevelAlong = (w: readonly number[], gradient: readonly number[], noise: readonly number[]): boolean =>
  Math.abs(dot(w, gradient)) <= w.reduce((sum, value, k) => sum + Math.abs(value) * (noise[k] ?? 0), 0);

/** Whether x is stationary over the null space: g has no component along any basis direction beyond its rounding. */
export function isStationary(basis: Matrix, gradient: readonly number[], noise: readonly number[]): boolean {
  return transpose(basis).every((w) => isLevelAlong(w, gradient, noise));
}

/** Zᵀ·Q·Z made exactly symmetric, so the eigen solve reads it as symmetric whatever the rounding. */
function reducedHessian(q: Matrix, basis: Matrix): Matrix {
  const columns = transpose(basis);
  const qz = columns.map((column) => times(q, column));
  const product = columns.map((left) => qz.map((right) => dot(left, right)));
  return product.map((row, i) => row.map((value, j) => value / 2 + (product[j]?.[i] ?? 0) / 2));
}

const summed = (vectors: readonly number[][], weights: readonly number[], n: number): number[] =>
  Array.from({ length: n }, (_, k) => vectors.reduce((sum, vector, j) => sum + (weights[j] ?? 0) * (vector[k] ?? 0), 0));

/** The step from x with gradient g over the null space Z of the working normals: a ray when a flat direction (curvature
 *  within ROUNDING_SHARE of Q's scale) lowers the objective beyond g's rounding, else the minimiser, the minimum-norm one
 *  when Q is flat there. */
export function subspaceStep(curvature: Curvature, basis: Matrix, gradient: readonly number[], noise: readonly number[]): SubspaceStep | SpreadsheetError {
  const n = gradient.length;
  if ((basis[0]?.length ?? 0) === 0) return { direction: summed([], [], n), ray: false };
  const eigen = symmetricEigen(reducedHessian(curvature.q, basis));
  if (isSpreadsheetErrorValue(eigen)) return eigen;
  const directions = transpose(eigen.vectors).map((vector) => times(basis, vector));
  const pulls = directions.map((w) => dot(w, gradient));
  const flat = eigen.values.map((value) => value <= ROUNDING_SHARE * curvature.scale);
  const ray = directions.some((w, j) => flat[j] === true && !isLevelAlong(w, gradient, noise));
  const weights = eigen.values.map((value, j) => {
    if (flat[j] !== ray) return 0;
    return ray ? -(pulls[j] ?? 0) : -(pulls[j] ?? 0) / value;
  });
  return { direction: summed(directions, weights, n), ray };
}

/** A working constraint's multiplier and its rounding. */
export interface Multiplier {
  value: number;
  noise: number;
}

/** The multipliers λ with Nᵀ·λ = −g, least squares over the working normals N, each with the rounding g's noise carries
 *  into it through (Nᵀ)⁺: λ_i ≥ 0 on an inequality at the optimum. */
export function workingMultipliers(normals: Matrix, gradient: readonly number[], noise: readonly number[]): Multiplier[] | SpreadsheetError {
  if (normals.length === 0) return [];
  const columns = transpose(normals);
  const values = leastSquaresSolution(
    columns,
    gradient.map((value) => -value),
  );
  if (isSpreadsheetErrorValue(values)) return values;
  const reach = noise.map((_, k) => leastSquaresSolution(columns, unitVector(noise.length, k)));
  const failed = reach.find(isSpreadsheetErrorValue);
  if (failed !== undefined) return failed;
  return values.map((value, i) => ({
    value,
    noise: reach.reduce((sum, column, k) => sum + (Array.isArray(column) ? Math.abs(column[i] ?? 0) : 0) * (noise[k] ?? 0), 0),
  }));
}

export const unitVector = (n: number, at: number, sign = 1): number[] => Array.from({ length: n }, (_, j) => (j === at ? sign : 0));
