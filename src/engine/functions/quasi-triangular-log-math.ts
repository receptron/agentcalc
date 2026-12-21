/**
 * The principal logarithm of a real quasi upper triangular matrix T with no real eigenvalue at or below 0, by
 * inverse scaling and squaring (Kenney and Laub 1989): T's square root taken k times until it lies within a quarter
 * of I in the 1-norm, then log(I + X) by the Gauss–Legendre rule, which equals the diagonal Padé approximant, times
 * 2^k. The diagonal blocks are then set from their closed forms (Higham 2008, §11.4): repeated roots round an
 * eigenvalue toward 1 and so lose its logarithm. The entries above are accurate normwise only. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { gaussRule } from "./gauss-nodes-math";
import { shiftedMatrix, transpose } from "./linear-algebra-math";
import { identity, inverse, multiply, type Matrix } from "./matrix-math";
import { diagonalBlocks, pairParts, quasiTriangularRoot, tinyHalfShift, type Block } from "./quasi-triangular-root-math";
import { timesPowerOfTwo } from "./scaledNumber";

// With ‖X‖₁ at most this, the [m/m] Padé approximant of log(I + X) for the degree below is accurate to rounding.
const CLOSE_TO_IDENTITY = 0.25;
const PADE_DEGREE = 8;
// Each root halves log(T), whose entries are below 2^1024; this many brings any of them within CLOSE_TO_IDENTITY.
const MAX_ROOTS = 1100;
// Gauss–Legendre nodes lie on [−1, 1]; the logarithm's integral runs over [0, 1].
const HALF_INTERVAL = 0.5;
const SMALLEST_NORMAL = 2 ** -1022;
// Where |λ| lies in this range, (θ − 1)(θ + 1) + μ² is |λ|² − 1 without the rounding of |λ|² to 1.
const NEAR_ONE = { low: 0.5, high: 2 };

const oneNorm = (m: Matrix): number =>
  transpose(m).reduce(
    (most, column) =>
      Math.max(
        most,
        column.reduce((sum, value) => sum + Math.abs(value), 0),
      ),
    0,
  );

const minusIdentity = (m: Matrix): Matrix => m.map((row, i) => row.map((value, j) => (i === j ? value - 1 : value)));

/** a·b for two square matrices of one size, which multiply cannot refuse. */
const times = (a: Matrix, b: Matrix): Matrix => {
  const product = multiply(a, b);
  return isSpreadsheetErrorValue(product) ? a : product;
};

/** T's root taken until it lies within CLOSE_TO_IDENTITY of I: that root and how many were taken. */
function rootsTowardIdentity(t: Matrix, count = 0): { root: Matrix; count: number } | SpreadsheetError {
  if (oneNorm(minusIdentity(t)) <= CLOSE_TO_IDENTITY) return { root: t, count };
  if (count >= MAX_ROOTS) return NUM_ERROR;
  const next = quasiTriangularRoot(t);
  return isSpreadsheetErrorValue(next) ? next : rootsTowardIdentity(next, count + 1);
}

/** One node's term w·X·(I + s·X)⁻¹ of log(I + X) = ∫₀¹ X·(I + s·X)⁻¹ ds, the rule moved to [0, 1]. */
function padeTerm(x: Matrix, node: number, weight: number): Matrix | SpreadsheetError {
  const at = HALF_INTERVAL * (1 + node);
  const shifted = identity(x.length).map((row, i) => row.map((value, j) => value + at * (x[i]?.[j] ?? 0)));
  const inv = inverse(shifted);
  return isSpreadsheetErrorValue(inv) ? inv : times(x, inv).map((row) => row.map((value) => HALF_INTERVAL * weight * value));
}

/** log(I + X) by the PADE_DEGREE-point Gauss–Legendre rule; X itself where its norm is subnormal, as every weighted
 *  term would round to 0 there while X² and beyond underflow. */
function padeLogarithm(x: Matrix): Matrix | SpreadsheetError {
  if (oneNorm(x) < SMALLEST_NORMAL) return x;
  const rule = gaussRule("legendre", PADE_DEGREE, 0);
  if (rule === null) return NUM_ERROR;
  const zero = x.map((row) => row.map(() => 0));
  return rule.nodes.reduce<Matrix | SpreadsheetError>((sum, node, index) => {
    const term = isSpreadsheetErrorValue(sum) ? sum : padeTerm(x, node, rule.weights[index] ?? 0);
    return isSpreadsheetErrorValue(sum) || isSpreadsheetErrorValue(term) ? term : sum.map((row, i) => row.map((value, j) => value + (term[i]?.[j] ?? 0)));
  }, zero);
}

/** log of T's standard 2×2 block at `start`: log of the block shifted by 2^-2h for its tiny half shift h, plus
 *  2h·ln 2 on the diagonal. */
function pairLogarithm(t: Matrix, start: number): Matrix {
  const block = [0, 1].map((i) => [0, 1].map((j) => t[start + i]?.[start + j] ?? 0));
  const half = tinyHalfShift(block);
  return pairLogarithmInRange(shiftedMatrix(block, -2 * half)).map((row, i) => row.map((value, j) => value + (i === j ? 2 * half * Math.LN2 : 0)));
}

/** ln|θ + μi|, as ½·log1p((θ − 1)(θ + 1) + μ²) where |λ| is near 1, since |λ| itself rounds to 1 there. */
const logModulus = (theta: number, mu: number): number => {
  const modulus = Math.hypot(theta, mu);
  return modulus >= NEAR_ONE.low && modulus <= NEAR_ONE.high ? HALF_INTERVAL * Math.log1p((theta - 1) * (theta + 1) + mu * mu) : Math.log(modulus);
};

/** atan(x)/x, 1 at 0. */
const atanRatio = (x: number): number => (x === 0 ? 1 : Math.atan(x) / x);

/** log of a standard 2×2 block B with eigenvalues θ ± μi: ln|λ|·I + (arg λ/μ)·(B − θ·I). Where θ > 0 and μ < θ, arg λ/μ
 *  is atan(μ/θ)/μ, taken as (B − θ·I)/θ times atan(x)/x, since (B − θ·I)/μ can overflow while arg λ is tiny. */
function pairLogarithmInRange(block: Matrix): Matrix {
  const { theta, mu, overMu } = pairParts(block);
  const nearAxis = theta > 0 && mu < theta;
  const modulus = logModulus(theta, mu);
  const part = (shifted: number, scaled: number): number => (nearAxis ? (shifted / theta) * atanRatio(mu / theta) : Math.atan2(mu, theta) * scaled);
  return block.map((row, i) => row.map((value, j) => (i === j ? modulus : 0) + part(value - (i === j ? theta : 0), overMu[i]?.[j] ?? 0)));
}

function setEntry(m: Matrix, i: number, j: number, value: number): void {
  const row = m[i];
  if (row) row[j] = value;
}

/** log(T)'s diagonal block at `block`, from its closed form. */
function restoreBlock(log: Matrix, t: Matrix, { start, size }: Block): void {
  if (size === 1) setEntry(log, start, start, Math.log(t[start]?.[start] ?? 0));
  else pairLogarithm(t, start).forEach((values, i) => values.forEach((value, j) => setEntry(log, start + i, start + j, value)));
}

/** log(T)'s diagonal blocks, written from their closed forms. */
const restoreFromClosedForms = (log: Matrix, t: Matrix, blocks: readonly Block[]): void => blocks.forEach((block) => restoreBlock(log, t, block));

/** log(A) by the Padé rule on A − I itself where A is within CLOSE_TO_IDENTITY of I, as a Schur form's rounding would
 *  be as large as the whole logarithm there; null for any other A. */
export function nearIdentityLogarithm(a: Matrix): Matrix | SpreadsheetError | null {
  const x = minusIdentity(a);
  return oneNorm(x) <= CLOSE_TO_IDENTITY ? padeLogarithm(x) : null;
}

/** log(T) for quasi triangular T; #NUM! for a real eigenvalue at or below zero. */
export function quasiTriangularLogarithm(t: Matrix): Matrix | SpreadsheetError {
  const blocks = diagonalBlocks(t);
  if (blocks.some(({ start, size }) => size === 1 && !((t[start]?.[start] ?? 0) > 0))) return NUM_ERROR;
  const scaled = rootsTowardIdentity(t);
  if (isSpreadsheetErrorValue(scaled)) return scaled;
  const approximant = padeLogarithm(minusIdentity(scaled.root));
  if (isSpreadsheetErrorValue(approximant)) return approximant;
  const log = approximant.map((row) => row.map((value) => timesPowerOfTwo(value, scaled.count)));
  restoreFromClosedForms(log, t, blocks);
  return log;
}
