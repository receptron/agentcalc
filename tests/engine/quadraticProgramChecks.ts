/** Feasibility and KKT checks on a QUADPROG answer, shared by the reference and the scale tests. */

import assert from "node:assert/strict";
import { boundedLeastSquares } from "../../src/engine/functions/bounded-least-squares-math.ts";
import { largestMagnitude } from "../../src/engine/functions/equilibration.ts";
import type { QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { dot, times, transposed } from "./quadraticProgramGenerator.ts";

export const SLACK = 1e-9;
// The documented slack resolution: a row slack by less than this share × its coefficient ratio of its terms may be read as active.
const RESOLUTION_SHARE = 1e-10;
// An answer reached through several moves is exact to a few ε of each entry; an entry expected 0 must be 0.
export const CLOSE_SHARE = 64 * Number.EPSILON;

export const spilled = (formula: string): CellValue[] => spilledBeside(formula, [[""]]).flat();

/** The formula spills numbers each within CLOSE_SHARE of its own expected entry, the objective included. */
export function assertClose(formula: string, expected: readonly number[]): void {
  const actual = spilled(formula);
  const isNear = (value: CellValue, at: number): boolean => {
    const target = expected[at] ?? 0;
    return typeof value === "number" && Math.abs(value - target) <= CLOSE_SHARE * Math.abs(target);
  };
  const close = actual.length === expected.length && actual.every(isNear);
  assert.ok(close, `${formula}: ${JSON.stringify(actual)} vs ${JSON.stringify(expected)}`);
}

export const objective = (problem: QuadraticProgramSpec, x: readonly number[]): number => dot(x, times(problem.q, x)) / 2 + dot(problem.c, x);

export const scaleOf = (problem: QuadraticProgramSpec, x: readonly number[]): number =>
  Math.max(1, ...problem.q.flat().map(Math.abs), ...problem.c.map(Math.abs)) * Math.max(1, ...x.map(Math.abs)) * x.length;

const ownTermsOf = (row: readonly number[], rhs: number, x: readonly number[]): number =>
  row.reduce((sum, value, k) => sum + Math.abs(value * (x[k] ?? 0)), 0) + Math.abs(rhs);

const coefficientSum = (row: readonly number[]): number => row.reduce((sum, value) => sum + Math.abs(value), 0);

/** The largest of `sizes` over the row's nonzero entries. */
const largestOver = (row: readonly number[], sizes: readonly number[]): number =>
  row.reduce((largest, value, k) => (value === 0 ? largest : Math.max(largest, sizes[k] ?? 0)), 0);

/** A row's largest coefficient over its smallest nonzero one; 1 for a row of zeros. */
function coefficientRatio(row: readonly number[]): number {
  const sizes = row.map(Math.abs).filter((value) => value > 0);
  return sizes.length === 0 ? 1 : Math.max(...sizes) / Math.min(...sizes);
}

/** Whether an inequality holds x within the documented resolution on its own entries' rounding alone: a row the
 *  search could have solved on, so it links its variables. */
function holdsOnOwnEntries(row: readonly number[], rhs: number, x: readonly number[]): boolean {
  const ownRounding = CLOSE_SHARE * coefficientSum(row) * largestOver(row, x.map(Math.abs));
  return Math.abs(rhs - dot(row, x)) <= RESOLUTION_SHARE * coefficientRatio(row) * ownTermsOf(row, rhs, x) + ownRounding;
}

const nonzeroAt = (row: readonly number[]): number[] => row.flatMap((value, k) => (value === 0 ? [] : [k]));

/** The variable groups the search solves together: each pair Q links, each equality, and each inequality that holds
 *  x on its own entries. A slack row is not in any solve, so it links nothing. */
function solvedGroups(problem: QuadraticProgramSpec, x: readonly number[]): number[][] {
  const linked = problem.q.flatMap((row, j) => row.flatMap((value, k) => (value === 0 || j === k ? [] : [[j, k]])));
  const held = problem.inequalities.coefficients.filter((row, at) => holdsOnOwnEntries(row, problem.inequalities.rhs[at] ?? 0, x));
  return [...linked, ...problem.equalities.coefficients.map(nonzeroAt), ...held.map(nonzeroAt)];
}

/** Per x_k, the largest |x_j| solved together with it, through any chain of groups: an entry the search reached
 *  through solves on those is off by a few ε of their size, not its own. A variable in no solve with x_k adds nothing. */
function coupledSizes(problem: QuadraticProgramSpec, x: readonly number[]): number[] {
  const groups = solvedGroups(problem, x);
  const spread = (sizes: number[]): number[] =>
    groups.reduce((current, group) => {
      const largest = Math.max(0, ...group.map((k) => current[k] ?? 0));
      return current.map((size, k) => (group.includes(k) ? largest : size));
    }, sizes);
  return x.reduce<number[]>((sizes) => spread(sizes), x.map(Math.abs));
}

/** `share` of the row's own terms at x (Σ|a_k·x_k| + |b|), so a row of small figures is held to its own size, plus
 *  CLOSE_SHARE of Σ|a_k| × the largest coupled size among its entries: the rounding its entries carry, and no more. */
const rowSlack = (row: readonly number[], rhs: number, x: readonly number[], sizes: readonly number[], share: number): number =>
  share * ownTermsOf(row, rhs, x) + CLOSE_SHARE * coefficientSum(row) * largestOver(row, sizes);

/** How far x may sit from one side of its box and still count as on it, per side: one side's bound does not loosen
 *  the other. */
export interface SideSlack {
  lower: number;
  upper: number;
}

/** How far each x may sit from a box side: one allowance for every side, or one per x and side. */
export type BoxSlack = number | readonly SideSlack[];

const slackAt = (boxSlack: BoxSlack, at: number, side: keyof SideSlack): number => (typeof boxSlack === "number" ? boxSlack : (boxSlack[at]?.[side] ?? 0));

/** x meets every row within SLACK of the row's own terms, and its box within `boxSlack` (0: exactly). */
export function checkFeasible(problem: QuadraticProgramSpec, x: readonly number[], label: string, boxSlack: BoxSlack = 0): void {
  const sizes = coupledSizes(problem, x);
  problem.inequalities.coefficients.forEach((row, at) => {
    const rhs = problem.inequalities.rhs[at] ?? 0;
    assert.ok(dot(row, x) - rhs <= rowSlack(row, rhs, x, sizes, SLACK), `${label} row ${at} at x ${JSON.stringify(x)}`);
  });
  problem.equalities.coefficients.forEach((row, at) => {
    const rhs = problem.equalities.rhs[at] ?? 0;
    assert.ok(Math.abs(dot(row, x) - rhs) <= rowSlack(row, rhs, x, sizes, SLACK), `${label} equality ${at}`);
  });
  problem.bounds.forEach((bound, at) =>
    assert.ok(
      (x[at] ?? 0) >= bound.lower - slackAt(boxSlack, at, "lower") && (x[at] ?? 0) <= bound.upper + slackAt(boxSlack, at, "upper"),
      `${label} x${at} in its box`,
    ),
  );
}

/** Each gradient entry's own terms, Σ_j |Q_ij·x_j| + |c_i|: one entry's size does not loosen the check on another. */
const gradientTerms = (problem: QuadraticProgramSpec, x: readonly number[]): number[] =>
  problem.q.map((row, at) => row.reduce((sum, value, j) => sum + Math.abs(value * (x[j] ?? 0)), Math.abs(problem.c[at] ?? 0)));

/** Whether each entry of Nᵀ·λ − g is within `share` of that entry's gradient terms and of the terms Nᵀ·λ sums there. */
function isCombination(normals: readonly number[][], lambda: readonly number[], gradient: readonly number[], terms: readonly number[], share = SLACK): boolean {
  return gradient.every((value, k) => {
    const parts = normals.map((normal, at) => (normal[k] ?? 0) * (lambda[at] ?? 0));
    const combined = parts.reduce((sum, part) => sum + part, 0);
    const size = parts.reduce((sum, part) => sum + Math.abs(part), terms[k] ?? 0);
    return Math.abs(combined - value) <= share * size;
  });
}

// Below the smallest normal double a product keeps fewer digits, down to none at all once it underflows to 0.
const SMALLEST_NORMAL = 2 ** -1022;

/** Whether a coefficient × weight product kept its digits: either factor 0, or a finite normal double. */
const isNormalProduct = (coefficient: number, weight: number): boolean => {
  const part = coefficient * weight;
  return coefficient === 0 || weight === 0 || (Number.isFinite(part) && Math.abs(part) >= SMALLEST_NORMAL);
};

// Half of CLOSE_SHARE for the residual a new candidate leaves, half for the rounding of the sums it is computed from.
const HELD_SHARE = CLOSE_SHARE / 2;

/** isCombination for a λ main's check never tried, met within HELD_SHARE of the rounding it is tried for, as SLACK at
 *  an entry with large terms can hide a real descent; and held to arithmetic that keeps its digits: an overflowing
 *  entry size would allow anything there, and a product lost to underflow would hide a residue. */
function isHeldCombination(normals: readonly number[][], lambda: readonly number[], gradient: readonly number[], terms: readonly number[]): boolean {
  const finite = gradient.every((_, k) =>
    Number.isFinite(normals.reduce((sum, normal, at) => sum + Math.abs((normal[k] ?? 0) * (lambda[at] ?? 0)), terms[k] ?? 0)),
  );
  const kept = normals.every((normal, at) => normal.every((coefficient) => isNormalProduct(coefficient, lambda[at] ?? 0)));
  return finite && kept && isCombination(normals, lambda, gradient, terms, HELD_SHARE);
}

/** λ with each weight whose contribution (weight × its normal's largest entry) is at most `noise` as 0: the solve's
 *  rounding of 0. Judged by the weight alone, a tiny weight on a large normal would go. */
function withoutNoise(normals: readonly number[][], lambda: readonly number[], noiseOf: (contributions: number[]) => number): number[] {
  const contributions = lambda.map((value, at) => Math.abs(value) * largestMagnitude(normals[at] ?? []));
  const noise = noiseOf(contributions);
  return lambda.map((value, at) => ((contributions[at] ?? 0) <= noise ? 0 : value));
}

/** min ‖Nᵀ·λ − g‖ over λ ≥ 0; no normals fit nothing. */
function fitLambda(normals: readonly number[][], gradient: number[]): number[] | null {
  if (normals.length === 0) return [];
  const fit = boundedLeastSquares(
    transposed([...normals], gradient.length),
    gradient,
    normals.map(() => 0),
    normals.map(() => Infinity),
  );
  return isSpreadsheetErrorValue(fit) ? null : fit.x;
}

/** Whether some λ ≥ 0 certifies x: main's (the fit with the rounding of 0 judged against the largest contribution)
 *  as main judges it; or the fit as it is; or, for a gradient that is 0 up to its rounding, which takes no weight
 *  though a fit may give it one, the fit with weights at the rounding of the largest gradient term as 0. The new ones
 *  are held as isHeldCombination holds them, and need the gradient's own arithmetic kept (`gradientKept`). */
function isCertified(normals: readonly number[][], gradient: number[], terms: readonly number[], gradientKept: boolean): boolean {
  const fitted = fitLambda(normals, gradient);
  if (fitted === null) return false;
  const bySize = (contributions: number[]): number => CLOSE_SHARE * Math.max(0, ...contributions);
  const byGradient = (contributions: number[]): number => CLOSE_SHARE * Math.max(0, ...contributions, ...terms);
  if (isCombination(normals, withoutNoise(normals, fitted, bySize), gradient, terms)) return true;
  return gradientKept && [fitted, withoutNoise(normals, fitted, byGradient)].some((lambda) => isHeldCombination(normals, lambda, gradient, terms));
}

// A sum of m rounded products errs by less than m ulps of their total; past this many it could take the rest of CLOSE_SHARE.
const SUMMED_LIMIT = (CLOSE_SHARE - HELD_SHARE) / Number.EPSILON;

/** Whether every Q_kj × x_j product of the gradient kept its digits, and each entry's sums, the gradient's and the
 *  `normalCount` parts of Nᵀ·λ, take few enough terms that their rounding stays within the rest of CLOSE_SHARE. */
const isKeptGradient = (problem: QuadraticProgramSpec, x: readonly number[], normalCount: number): boolean =>
  problem.q.every(
    (row, at) =>
      row.every((value, j) => isNormalProduct(value, x[j] ?? 0)) &&
      row.filter((value, j) => value * (x[j] ?? 0) !== 0).length + (problem.c[at] ? 1 : 0) + normalCount <= SUMMED_LIMIT,
  );

interface HeldRow {
  row: readonly number[];
  rhs: number;
}

/** Whether the row is met within the documented resolution, RESOLUTION_SHARE × its coefficient ratio of its terms,
 *  plus the rounding its entries carry: the slack an answer may leave on a row it holds. A row slack by more is not
 *  active, so it takes no weight. */
const isWithinResolution = ({ row, rhs }: HeldRow, x: readonly number[], sizes: readonly number[]): boolean =>
  Math.abs(rhs - dot(row, x)) <= rowSlack(row, rhs, x, sizes, RESOLUTION_SHARE * coefficientRatio(row));

/** The KKT conditions at x: −(Q·x + c) is a combination of the active normals, ≥ 0 on inequalities, by NNLS, each
 *  entry within SLACK of its own terms. A row is active within the documented resolution, so complementary slackness
 *  holds by construction; a box side within `boxSlack` of x (0: x equals it). */
export function checkStationary(problem: QuadraticProgramSpec, x: readonly number[], label: string, boxSlack: BoxSlack = 0): void {
  const n = x.length;
  const sizes = coupledSizes(problem, x);
  const heldRows = problem.inequalities.coefficients
    .map((row, at) => ({ row, rhs: problem.inequalities.rhs[at] ?? 0 }))
    .filter((row) => isWithinResolution(row, x, sizes));
  const unit = (at: number, sign: number): number[] => Array.from({ length: n }, (_, j) => (j === at ? sign : 0));
  const held = (at: number, bound: number, side: keyof SideSlack): boolean => Math.abs((x[at] ?? 0) - bound) <= slackAt(boxSlack, at, side);
  const boxNormals = problem.bounds.flatMap((bound, at) => [
    ...(held(at, bound.lower, "lower") ? [unit(at, -1)] : []),
    ...(held(at, bound.upper, "upper") ? [unit(at, 1)] : []),
  ]);
  const signed = problem.equalities.coefficients.flatMap((row) => [row, row.map((value) => -value)]);
  const normals = [...heldRows.map(({ row }) => [...row]), ...boxNormals, ...signed];
  const gradient = times(problem.q, x).map((value, at) => -(value + (problem.c[at] ?? 0)));
  assert.ok(
    isCertified(normals, gradient, gradientTerms(problem, x), isKeptGradient(problem, x, normals.length)),
    `${label} KKT at x ${JSON.stringify(x)}: ${JSON.stringify(gradient)} vs normals ${JSON.stringify(normals)}, fitted λ ${JSON.stringify(fitLambda(normals, gradient))}`,
  );
}

/** Per x and side, the rounding of mapping it and that bound back from the rescaled program (bound / s, then × s): a
 *  few ε of that bound and the value, so neither another variable nor the far side loosens it; a zero bound stays 0. */
export const mappedBackSlack = (problem: QuadraticProgramSpec, x: readonly number[]): SideSlack[] =>
  problem.bounds.map((bound, j) => {
    const side = (value: number): number => (Number.isFinite(value) ? CLOSE_SHARE * Math.max(Math.abs(x[j] ?? 0), Math.abs(value)) : 0);
    return { lower: side(bound.lower), upper: side(bound.upper) };
  });
