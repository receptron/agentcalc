/**
 * Which of two solves of one linear program to answer: the simplex as given, and the same simplex on the program shifted
 * by powers of two to unit rows, columns and objective. The first is answered unless it is in doubt. The second, read
 * back in the given program's units, replaces it only where it settles that doubt: an optimum that meets every row and
 * is not below 0 there; against a possible gain, one that also misses no row by more and surely gains, or a ray that
 * keeps every row and surely gains. Pure.
 */

import { isNonNegative, isNoLooser, isSureRay, meetsEveryRowExactly } from "./simplex-feasibility-math";
import { isBeyondNoise, sumNoise } from "./simplex-noise-math";
import type { LinearResult, LinearRow } from "./simplex-math";

/** Why a solve's answer may be wrong: none; an optimum that misses a row; an optimum that may be beaten (a small gain
 *  left); a phase one that found a column unbounded or ended with a small gain left, so
 *  its answer may be wrong; a ray that does not surely keep every row; a ray from a phase one whose point missed a row,
 *  so no feasible point is known. */
export type Doubt = "none" | "misses" | "gain" | "infeasible" | "ray" | "unproven";

/** One solve's result, what puts it in doubt, and at a ray its direction over the program's variables. */
export interface Attempt {
  result: LinearResult;
  doubt: Doubt;
  ray?: readonly number[];
}

/** The given program's rows and objective, and the tolerance a row is judged to. */
export interface Judge {
  rows: readonly LinearRow[];
  objective: readonly number[];
  tolerance: number;
}

/** Whether `next` reaches a surely higher objective than `current`: the gain summed term by term past its own rounding. */
export function isSurelyHigher(objective: readonly number[], next: readonly number[], current: readonly number[]): boolean {
  const terms = objective.map((cost, at) => cost * ((next[at] ?? 0) - (current[at] ?? 0)));
  const gain = terms.reduce((total, term) => total + term, 0);
  return isBeyondNoise(gain, sumNoise(terms, []));
}

/** Whether an attempt ended at an optimum that, in the given program's units, meets every row and is not below 0. */
function isAcceptable(attempt: Attempt, judge: Judge): boolean {
  if (attempt.result.kind !== "optimal" || attempt.doubt === "misses") return false;
  const x = attempt.result.x;
  return isNonNegative({ x, noise: [] }, judge.tolerance) && meetsEveryRowExactly(judge.rows, x, judge.tolerance);
}

/** Whether the scaled optimum beats the given one: acceptable, no looser on any row, and surely higher. */
function beats(scaled: Attempt, given: Attempt, judge: Judge): boolean {
  if (scaled.result.kind !== "optimal" || given.result.kind !== "optimal" || !isAcceptable(scaled, judge)) return false;
  const next = scaled.result.x;
  const current = given.result.x;
  return isNoLooser(judge.rows, next, current) && isSurelyHigher(judge.objective, next, current);
}

/** Whether an attempt ended infeasible or at a ray with nothing in doubt. */
const isSettled = (attempt: Attempt): boolean => (attempt.result.kind === "infeasible" || attempt.result.kind === "unbounded") && attempt.doubt === "none";

const isSureRayOf = (attempt: Attempt, judge: Judge): boolean =>
  attempt.result.kind === "unbounded" && attempt.ray !== undefined && isSureRay(judge.rows, judge.objective, attempt.ray, judge.tolerance);

/** The answer to give, from the solve as given and, when that was in doubt, the scaled one read back in given units. */
export function chosenResult(given: Attempt, scaled: Attempt, judge: Judge): LinearResult {
  if (given.doubt === "none") return given.result;
  if (given.doubt === "misses") return isAcceptable(scaled, judge) ? scaled.result : { kind: "infeasible" };
  if (given.doubt === "infeasible") return isAcceptable(scaled, judge) ? scaled.result : given.result;
  if (given.doubt === "ray") return isAcceptable(scaled, judge) && scaled.doubt === "none" ? scaled.result : given.result;
  if (given.doubt === "unproven") return isAcceptable(scaled, judge) || isSettled(scaled) ? scaled.result : given.result;
  if (isSureRayOf(scaled, judge)) return scaled.result;
  return beats(scaled, given, judge) ? scaled.result : given.result;
}
