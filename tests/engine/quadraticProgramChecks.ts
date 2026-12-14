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
// A row the search holds may sit off it by the drift its moves carried, far above SLACK of its terms; counting a slack
// row as active only loosens the check, while missing a held one fails a right answer.
const ACTIVE_SLACK = 1e-6;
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

/** `share` of the row's own terms at x (Σ|a_k·x_k| + |b|), so a row of small figures is held to its own size, plus
 *  CLOSE_SHARE of Σ|a_k|·max|x|: an entry the search reached through solves on the others is off by a few ε of their
 *  size, not its own, so one rounded to near 0 beside large ones carries that much into the row, and no more. */
function rowSlack(row: readonly number[], rhs: number, x: readonly number[], share = SLACK): number {
  const ownTerms = row.reduce((sum, value, k) => sum + Math.abs(value * (x[k] ?? 0)), 0) + Math.abs(rhs);
  const largestEntry = x.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);
  const entryRounding = row.reduce((sum, value) => sum + Math.abs(value), 0) * largestEntry;
  return share * ownTerms + CLOSE_SHARE * entryRounding;
}

/** How far each x may sit from a box side and still count as on it: one allowance for every x, or one per x. */
export type BoxSlack = number | readonly number[];

const slackAt = (boxSlack: BoxSlack, at: number): number => (typeof boxSlack === "number" ? boxSlack : (boxSlack[at] ?? 0));

/** x meets every row within SLACK of the row's own terms, and its box within `boxSlack` (0: exactly). */
export function checkFeasible(problem: QuadraticProgramSpec, x: readonly number[], label: string, boxSlack: BoxSlack = 0): void {
  problem.inequalities.coefficients.forEach((row, at) => {
    const rhs = problem.inequalities.rhs[at] ?? 0;
    assert.ok(dot(row, x) - rhs <= rowSlack(row, rhs, x), `${label} row ${at} at x ${JSON.stringify(x)}`);
  });
  problem.equalities.coefficients.forEach((row, at) => {
    const rhs = problem.equalities.rhs[at] ?? 0;
    assert.ok(Math.abs(dot(row, x) - rhs) <= rowSlack(row, rhs, x), `${label} equality ${at}`);
  });
  problem.bounds.forEach((bound, at) =>
    assert.ok((x[at] ?? 0) >= bound.lower - slackAt(boxSlack, at) && (x[at] ?? 0) <= bound.upper + slackAt(boxSlack, at), `${label} x${at} in its box`),
  );
}

/** Each gradient entry's own terms, Σ_j |Q_ij·x_j| + |c_i|: one entry's size does not loosen the check on another. */
const gradientTerms = (problem: QuadraticProgramSpec, x: readonly number[]): number[] =>
  problem.q.map((row, at) => row.reduce((sum, value, j) => sum + Math.abs(value * (x[j] ?? 0)), Math.abs(problem.c[at] ?? 0)));

/** Whether each entry of Nᵀ·λ − g is within SLACK of that entry's gradient terms and of the terms Nᵀ·λ sums there. A
 *  weight whose contribution (weight × its normal's largest entry) is below CLOSE_SHARE of the largest contribution is
 *  the solve's rounding of 0, and counts as 0; judged by the weight alone, a tiny weight on a large normal would go. */
function isCombination(normals: readonly number[][], rawLambda: readonly number[], gradient: readonly number[], terms: readonly number[]): boolean {
  const contributions = rawLambda.map((value, at) => Math.abs(value) * largestMagnitude(normals[at] ?? []));
  const noise = CLOSE_SHARE * Math.max(0, ...contributions);
  const lambda = rawLambda.map((value, at) => ((contributions[at] ?? 0) <= noise ? 0 : value));
  return gradient.every((value, k) => {
    const parts = normals.map((normal, at) => (normal[k] ?? 0) * (lambda[at] ?? 0));
    const combined = parts.reduce((sum, part) => sum + part, 0);
    const size = parts.reduce((sum, part) => sum + Math.abs(part), terms[k] ?? 0);
    return Math.abs(combined - value) <= SLACK * size;
  });
}

interface HeldRow {
  row: readonly number[];
  rhs: number;
}

/** A row's largest coefficient over its smallest nonzero one; 1 for a row of zeros. */
function coefficientRatio(row: readonly number[]): number {
  const sizes = row.map(Math.abs).filter((value) => value > 0);
  return sizes.length === 0 ? 1 : Math.max(...sizes) / Math.min(...sizes);
}

const slackOf = ({ row, rhs }: HeldRow, x: readonly number[]): number => Math.abs(rhs - dot(row, x));

/** Whether the row is met within the documented resolution: RESOLUTION_SHARE × its coefficient ratio of its terms. */
const isWithinResolution = (held: HeldRow, x: readonly number[]): boolean =>
  slackOf(held, x) <= rowSlack(held.row, held.rhs, x, RESOLUTION_SHARE * coefficientRatio(held.row));

/** The objective terms (|x_k| × gradient entry k's terms) over the variables the row touches: moving along the row
 *  changes only those, so a variable outside it, fixed or not, does not loosen the row's check. */
const rowObjectiveTerms = (row: readonly number[], frame: KktFrame): number =>
  row.reduce((sum, value, k) => (value === 0 ? sum : sum + (frame.terms[k] ?? 0) * Math.abs(frame.x[k] ?? 0)), 0);

/** Complementary slackness: each row counted active is within the documented resolution, or its weight × slack, the
 *  objective it could hide, is within SLACK of the objective terms of the variables it touches. Without this a slack
 *  row with a large weight certifies a point far off. */
function isComplementary(held: readonly HeldRow[], lambda: readonly number[], frame: KktFrame): boolean {
  return held.every((row, at) => isWithinResolution(row, frame.x) || (lambda[at] ?? 0) * slackOf(row, frame.x) <= SLACK * rowObjectiveTerms(row.row, frame));
}

/** The point and the active sides the KKT conditions are read against. */
interface KktFrame {
  x: readonly number[];
  gradient: number[];
  terms: number[];
  fixedNormals: number[][];
}

/** The weights NNLS fits for −gradient over the held rows then the fixed normals, and whether they certify x. */
function fitsWith(frame: KktFrame, held: readonly HeldRow[]): { certified: boolean; normals: number[][]; weights: unknown } {
  const normals = [...held.map(({ row }) => [...row]), ...frame.fixedNormals];
  const zeros = normals.map(() => 0);
  const fit =
    normals.length === 0
      ? { x: [] }
      : boundedLeastSquares(
          transposed(normals, frame.x.length),
          frame.gradient,
          zeros,
          normals.map(() => Infinity),
        );
  if (isSpreadsheetErrorValue(fit)) return { certified: false, normals, weights: fit };
  const certified = isCombination(normals, fit.x, frame.gradient, frame.terms) && isComplementary(held, fit.x, frame);
  return { certified, normals, weights: fit.x };
}

/** The KKT conditions at x: −(Q·x + c) is a combination of the active normals, ≥ 0 on inequalities, by NNLS, each
 *  entry within SLACK of its own terms, with complementary slackness. The rows within the documented resolution are
 *  tried first, so a slack row never takes a share of a weight; then every row within ACTIVE_SLACK of its own terms,
 *  for one the search holds with more drift. A box side is active within `boxSlack` of x (0: x equals it). */
export function checkStationary(problem: QuadraticProgramSpec, x: readonly number[], label: string, boxSlack: BoxSlack = 0): void {
  const n = x.length;
  const isActive = (row: readonly number[], rhs: number): boolean => Math.abs(dot(row, x) - rhs) <= rowSlack(row, rhs, x, ACTIVE_SLACK);
  const heldRows = problem.inequalities.coefficients
    .map((row, at) => ({ row, rhs: problem.inequalities.rhs[at] ?? 0 }))
    .filter(({ row, rhs }) => isActive(row, rhs));
  const unit = (at: number, sign: number): number[] => Array.from({ length: n }, (_, j) => (j === at ? sign : 0));
  const held = (at: number, side: number): boolean => Math.abs((x[at] ?? 0) - side) <= slackAt(boxSlack, at);
  const boxNormals = problem.bounds.flatMap((bound, at) => [...(held(at, bound.lower) ? [unit(at, -1)] : []), ...(held(at, bound.upper) ? [unit(at, 1)] : [])]);
  const signed = problem.equalities.coefficients.flatMap((row) => [row, row.map((value) => -value)]);
  const gradient = times(problem.q, x).map((value, at) => -(value + (problem.c[at] ?? 0)));
  const frame: KktFrame = { x, gradient, terms: gradientTerms(problem, x), fixedNormals: [...boxNormals, ...signed] };
  const resolved = fitsWith(
    frame,
    heldRows.filter((row) => isWithinResolution(row, x)),
  );
  const outcome = resolved.certified ? resolved : fitsWith(frame, heldRows);
  assert.ok(
    outcome.certified,
    `${label} KKT at x ${JSON.stringify(x)}: ${JSON.stringify(gradient)} vs normals ${JSON.stringify(outcome.normals)}, λ ${JSON.stringify(outcome.weights)}`,
  );
}
