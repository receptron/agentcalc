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
// The documented span: coefficients within one row differing by more may be answered as a nearby program would be.
const STATED_SPAN = 1e8;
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

/** A column the fit may weigh within [lower, upper]: an active normal (a multiplier, from 0 up), or a column of Q
 *  (x_j moved by δ_j within the rounding it carries, which moves the gradient by Q's column times δ_j). */
interface FitColumn {
  vector: readonly number[];
  lower: number;
  upper: number;
  isNormal: boolean;
}

const normalColumn = (vector: readonly number[]): FitColumn => ({ vector, lower: 0, upper: Infinity, isNormal: true });

/** Per x_j, Q's column j weighed by δ_j, |δ_j| ≤ CLOSE_SHARE × x_j's coupled size and x_j + δ_j inside its box:
 *  x moved by the rounding the search leaves on it, to a point the box admits, so only Q·δ, and no independent
 *  per-entry allowance, explains a gradient residue. A column of zeros or no room to move is left out, as the fit
 *  needs lower < upper. */
const roundingColumns = (problem: QuadraticProgramSpec, x: readonly number[], sizes: readonly number[]): FitColumn[] =>
  problem.q.flatMap((_, j) => {
    const vector = problem.q.map((row) => row[j] ?? 0);
    const reach = CLOSE_SHARE * (sizes[j] ?? 0);
    const at = x[j] ?? 0;
    const lower = Math.max(-reach, (problem.bounds[j]?.lower ?? -Infinity) - at);
    const upper = Math.min(reach, (problem.bounds[j]?.upper ?? Infinity) - at);
    return lower < upper && vector.some((value) => value !== 0) ? [{ vector, lower, upper, isNormal: false }] : [];
  });

/** Whether each entry of Σ weight·column − g is within SLACK of that entry's gradient terms and of the terms the sum
 *  takes there. A normal's weight whose contribution (weight × its normal's largest entry) is below CLOSE_SHARE of the
 *  largest normal's contribution is the solve's rounding of 0, and counts as 0; judged by the weight alone, a tiny
 *  weight on a large normal would go. */
function isCombination(columns: readonly FitColumn[], rawWeights: readonly number[], gradient: readonly number[], terms: readonly number[]): boolean {
  const contributions = rawWeights.map((value, at) =>
    columns[at]?.isNormal === true ? Math.abs(value) * largestMagnitude([...(columns[at]?.vector ?? [])]) : 0,
  );
  const noise = CLOSE_SHARE * Math.max(0, ...contributions);
  const weights = rawWeights.map((value, at) => (columns[at]?.isNormal === true && (contributions[at] ?? 0) <= noise ? 0 : value));
  return gradient.every((value, k) => {
    const parts = columns.map((column, at) => (column.vector[k] ?? 0) * (weights[at] ?? 0));
    const combined = parts.reduce((sum, part) => sum + part, 0);
    const size = parts.reduce((sum, part) => sum + Math.abs(part), terms[k] ?? 0);
    return Math.abs(combined - value) <= SLACK * size;
  });
}

/** Whether every row of Q and of the constraints is within the documented span. Past it x's rounding is not
 *  CLOSE_SHARE of its coupled size (a solve divides by the large entries), so no move is allowed there. */
const isWithinStatedSpan = (problem: QuadraticProgramSpec): boolean =>
  [...problem.q, ...problem.inequalities.coefficients, ...problem.equalities.coefficients].every((row) => coefficientRatio(row) <= STATED_SPAN);

type Fit = (columns: readonly FitColumn[], gradient: number[]) => number[] | null;

/** The fit of g by the columns within their bounds; no columns fit nothing. */
const fitWeights: Fit = (columns, gradient) => {
  if (columns.length === 0) return [];
  const fit = boundedLeastSquares(
    transposed(
      columns.map((column) => [...column.vector]),
      gradient.length,
    ),
    gradient,
    columns.map((column) => column.lower),
    columns.map((column) => column.upper),
  );
  return isSpreadsheetErrorValue(fit) ? null : fit.x;
};

/** The fit, then a fit of what it leaves, within the room its weights leave: the second step recovers the weights
 *  the first loses to its own rounding where several columns share an entry. It only finds weights; the check of
 *  each entry is the same. */
const refinedWeights: Fit = (columns, gradient) => {
  const weights = fitWeights(columns, gradient);
  if (weights === null) return null;
  const residue = gradient.map((value, k) => columns.reduce((rest, column, at) => rest - (column.vector[k] ?? 0) * (weights[at] ?? 0), value));
  const room = columns.map((column, at) => ({ ...column, lower: column.lower - (weights[at] ?? 0), upper: column.upper - (weights[at] ?? 0) }));
  const steps = fitWeights(room, residue);
  if (steps === null) return weights;
  return weights.map((value, at) => Math.min(Math.max(value + (steps[at] ?? 0), columns[at]?.lower ?? -Infinity), columns[at]?.upper ?? Infinity));
};

/** Whether g is a combination of the columns, with the fitted weights. */
function fitsAsCombination(columns: readonly FitColumn[], gradient: number[], terms: readonly number[], fit: Fit): { fits: boolean; weights: number[] | null } {
  const weights = fit(columns, gradient);
  return { fits: weights !== null && isCombination(columns, weights, gradient, terms), weights };
}

interface HeldRow {
  row: readonly number[];
  rhs: number;
}

/** Whether the row is met within the documented resolution, RESOLUTION_SHARE × its coefficient ratio of its terms,
 *  plus the rounding its entries carry: the slack an answer may leave on a row it holds. A row slack by more is not
 *  active, so it takes no weight. */
const isWithinResolution = ({ row, rhs }: HeldRow, x: readonly number[], sizes: readonly number[]): boolean =>
  Math.abs(rhs - dot(row, x)) <= rowSlack(row, rhs, x, sizes, RESOLUTION_SHARE * coefficientRatio(row));

/** The KKT conditions at x moved within the rounding it carries: −(Q·(x + δ) + c) is a combination of the active
 *  normals, ≥ 0 on inequalities, by bounded least squares, each entry within SLACK of its own terms. A row is active
 *  within the documented resolution, so complementary slackness holds by construction; a box side within `boxSlack`
 *  of x (0: x equals it). */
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
  const terms = gradientTerms(problem, x);
  const atX = fitsAsCombination(normals.map(normalColumn), gradient, terms, fitWeights);
  // The bounded fit with the rounding columns may leave rounding-level residue an exact fit of the normals alone does not.
  const moved =
    atX.fits || !isWithinStatedSpan(problem)
      ? atX
      : fitsAsCombination([...normals.map(normalColumn), ...roundingColumns(problem, x, sizes)], gradient, terms, refinedWeights);
  assert.ok(
    moved.fits,
    `${label} KKT at x ${JSON.stringify(x)}: ${JSON.stringify(gradient)} vs normals ${JSON.stringify(normals)}, weights ${JSON.stringify(moved.weights)}`,
  );
}

/** Per x and side, the rounding of mapping it and that bound back from the rescaled program (bound / s, then × s): a
 *  few ε of that bound and the value, so neither another variable nor the far side loosens it; a zero bound stays 0. */
export const mappedBackSlack = (problem: QuadraticProgramSpec, x: readonly number[]): SideSlack[] =>
  problem.bounds.map((bound, j) => {
    const side = (value: number): number => (Number.isFinite(value) ? CLOSE_SHARE * Math.max(Math.abs(x[j] ?? 0), Math.abs(value)) : 0);
    return { lower: side(bound.lower), upper: side(bound.upper) };
  });
