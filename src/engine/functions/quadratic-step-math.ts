/**
 * The active-set search's linear algebra over the null space of the working constraints' normals: the objective's
 * minimiser there, or a ray along which it falls without curving; whether x is already stationary; and the working
 * constraints' multipliers with their rounding. Every test compares a quantity with the rounding of the very terms it
 * is summed from, never with a global scale, so a large coefficient elsewhere cannot hide a small effect. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { symmetricEigen } from "./eigen-math";
import { orthogonalComplement } from "./factorization-math";
import { largestMagnitude, scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";
import { dot, transpose } from "./linear-algebra-math";
import { exactDot, exactResidual } from "./exact-residual-math";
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
export const productNoise = (u: readonly number[], v: readonly number[]): number => ROUNDING_SHARE * sumOfProducts(u, v);

/** Σ|uᵢ·vᵢ|: the size of the terms u·v sums. */
export function sumOfProducts(u: readonly number[], v: readonly number[]): number {
  return u.reduce((sum, value, at) => sum + Math.abs(value * (v[at] ?? 0)), 0);
}

/** Σ|uᵢ|·driftᵢ: how far u·x can move when each xᵢ is off by up to driftᵢ. */
export const carried = (u: readonly number[], drift: readonly number[]): number => u.reduce((sum, value, at) => sum + Math.abs(value) * (drift[at] ?? 0), 0);

// A least-squares solve, an eigen solve or a null space is exact to a few ε of its largest entry: weights against
// other normals, a direction, and g + Nᵀλ carry that much through each term, and no more.
const DEPENDENCE_SHARE = 64 * Number.EPSILON;

/** Each gradient entry's rounding at x: DEPENDENCE_SHARE of Σ_k |Q_jk·x_k| + |c_j|. Where x drifted from its exact
 *  path does not enter: the gradient is evaluated at the x the search holds, so only that sum rounds, and a share as
 *  large as ROUNDING_SHARE would let an entry of large cancelling terms hide a descent along another. */
export function gradientNoise(curvature: Curvature, c: readonly number[], x: readonly number[]): number[] {
  return curvature.q.map((row, j) => DEPENDENCE_SHARE * (sumOfProducts(row, x) + Math.abs(c[j] ?? 0)));
}

const sumOfMagnitudes = (values: readonly number[]): number => values.reduce((sum, value) => sum + Math.abs(value), 0);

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
    noise: raw.noise.map((value, k) => value + DEPENDENCE_SHARE * (Math.abs(raw.gradient[k] ?? 0) + sumOfProducts(columns[k] ?? [], lambda))),
  };
}

/** An orthonormal basis of the directions every normal is perpendicular to, one column each; n×n identity for none. */
export function nullSpace(normals: Matrix, n: number): Matrix {
  const columnsOfNormals = Array.from({ length: n }, (_, at) => normals.map((normal) => normal[at] ?? 0));
  const basis = orthogonalComplement(columnsOfNormals);
  if (normals.length === 0 || (basis[0]?.length ?? 0) === 0) return basis;
  const refined = transpose(basis).map((direction) => withoutNormalPart(columnsOfNormals, direction));
  return transpose(refined);
}

/** The direction less its least-squares part along the normals (the columns of `columnsOfNormals`): a complement
 *  computed in one pass drops an entry far smaller than the rest, which a normal with entries of very different sizes
 *  still feels; the refined least-squares solve restores it. */
function withoutNormalPart(columnsOfNormals: Matrix, direction: readonly number[]): number[] {
  const weights = leastSquaresSolution(columnsOfNormals, direction);
  if (isSpreadsheetErrorValue(weights)) return [...direction];
  return direction.map((value, k) => value - dot(columnsOfNormals[k] ?? [], weights));
}

/** The equations Nᵀ·w = v of the working normals, one per variable, each shifted by a power of two to a largest
 *  coefficient near 1, and the same shift for a right-hand side: a least-squares solve then reads equations of very
 *  different sizes as the rank they have, and a consistent system keeps its solution and, entry by entry, its residual.
 *  The independence test and the multipliers both solve these, so both read the same rank. */
function shiftedEquations(normals: Matrix): { columns: Matrix; shifted: (values: readonly number[]) => number[] } {
  const exponents = transpose(normals).map((row) => -scaleExponent(row));
  const shifted = (values: readonly number[]): number[] => values.map((value, k) => timesPowerOfTwo(value, exponents[k] ?? 0));
  const columns = transpose(normals).map((row, k) => row.map((value) => timesPowerOfTwo(value, exponents[k] ?? 0)));
  return { columns, shifted };
}

/** Whether `normal` reaches outside the span of the working normals: some entry of its least-squares residual against
 *  them, over the shifted equations, passes the solve's rounding of that entry's own terms and of the weights. The
 *  normals are the program's own figures, exact, so only the solve rounds: ROUNDING_SHARE, the search's drift in x,
 *  would read a row that large cancelling weights leave just outside the span as inside it. */
export function isIndependent(normals: Matrix, normal: readonly number[]): boolean {
  if (normals.length === 0) return normal.some((value) => value !== 0);
  const { columns, shifted } = shiftedEquations(normals);
  const target = shifted(normal);
  const weights = leastSquaresSolution(columns, target);
  if (isSpreadsheetErrorValue(weights)) return false;
  const weightNoise = DEPENDENCE_SHARE * largestMagnitude(weights);
  return target.some((value, k) => {
    const row = columns[k] ?? [];
    const allowed = DEPENDENCE_SHARE * (Math.abs(value) + sumOfProducts(row, weights)) + weightNoise * sumOfMagnitudes(row);
    return Math.abs(value - dot(row, weights)) > allowed;
  });
}

/** Whether g has no part along w beyond rounding: g's own (Σ|w_k|·η_k), and w's, since a direction computed by an
 *  eigen solve or a null space is exact only to DEPENDENCE_SHARE of its largest entry (that times Σ|g_k|), and an
 *  eigenvector only to that times `spread`, Q's scale over the gap to the nearest curved eigenvalue. */
const isLevelAlong = (w: readonly number[], gradient: readonly number[], noise: readonly number[], spread = 1): boolean => {
  const gradientRounding = w.reduce((sum, value, k) => sum + Math.abs(value) * (noise[k] ?? 0), 0);
  const directionRounding = DEPENDENCE_SHARE * spread * largestMagnitude(w) * sumOfMagnitudes(gradient);
  return Math.abs(dot(w, gradient)) <= gradientRounding + directionRounding;
};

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

/** Q's scale over the smallest curved eigenvalue, at least 1: a flat eigenvector leans on the curved ones by about
 *  that many times ε (Davis–Kahan), so its level test allows that much more. 1 when no eigenvalue is curved. */
function eigenvectorSpread(scale: number, values: readonly number[], flat: readonly boolean[]): number {
  const gap = values.reduce((smallest, value, j) => (flat[j] === true ? smallest : Math.min(smallest, value)), Infinity);
  return Number.isFinite(gap) && gap > 0 ? Math.max(1, scale / gap) : 1;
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
  const spread = eigenvectorSpread(curvature.scale, eigen.values, flat);
  const ray = directions.some((w, j) => flat[j] === true && !isLevelAlong(w, gradient, noise, spread));
  const weights = eigen.values.map((value, j) => {
    if (flat[j] !== ray) return 0;
    return ray ? -(pulls[j] ?? 0) : -(pulls[j] ?? 0) / value;
  });
  return { direction: summed(directions, weights, n), ray };
}

/** A working constraint's multiplier and its rounding; and the exact correction its solve leaves (the stationarity
 *  residual carried back through the solve), with that correction's own rounding. */
export interface Multiplier {
  value: number;
  noise: number;
  correction: number;
  correctionRounding: number;
}

/** The multipliers λ with Nᵀ·λ = −g, least squares over the working normals N, each with the rounding g's noise carries
 *  into it through (Nᵀ)⁺: λ_i ≥ 0 on an inequality at the optimum. The equations are shifted (shiftedEquations): at a
 *  stationary point the system is consistent, so its solution is unchanged. */
export function workingMultipliers(normals: Matrix, gradient: readonly number[], noise: readonly number[]): Multiplier[] | SpreadsheetError {
  if (normals.length === 0) return [];
  const { columns, shifted } = shiftedEquations(normals);
  const values = leastSquaresSolution(columns, shifted(gradient.map((value) => -value)));
  if (isSpreadsheetErrorValue(values)) return values;
  const reach = noise.map((_, k) => leastSquaresSolution(columns, shifted(unitVector(noise.length, k))));
  const failed = reach.find(isSpreadsheetErrorValue);
  if (failed !== undefined) return failed;
  const residual = exactResidual(
    transpose(normals),
    gradient.map((value) => -value),
    values,
  );
  return values.map((value, i) => {
    const reachOfI = reach.map((column) => (Array.isArray(column) ? (column[i] ?? 0) : 0));
    return {
      value,
      noise: sumOfProducts(reachOfI, noise),
      correction: exactDot(reachOfI, residual),
      correctionRounding: DEPENDENCE_SHARE * sumOfProducts(reachOfI, residual),
    };
  });
}

export const unitVector = (n: number, at: number, sign = 1): number[] => Array.from({ length: n }, (_, j) => (j === at ? sign : 0));
