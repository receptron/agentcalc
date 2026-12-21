/**
 * Which of two solves of one linear program to answer: the simplex as given, and the same simplex on the program shifted
 * by powers of two to unit rows, columns and objective. The first is answered unless it is in doubt; the second replaces
 * it only where it settles that doubt: with an optimum that meets every row and, where the first's optimum met them too,
 * surely gains on it, or, against a small gain left, with a sure ray. So an answer the first solve gets right is kept.
 * Pure.
 */

import { isBeyondNoise, sumNoise } from "./simplex-noise-math";
import type { LinearResult } from "./simplex-math";

/** Why a solve's answer may be wrong: none; an optimum that misses a row; an optimum that may be beaten (a small gain
 *  left, or a row held tight that is not); a phase one ended with a small gain left or at a point that misses a row, so
 *  its infeasible may be wrong; a ray with an entry it did not pivot on. */
export type Doubt = "none" | "misses" | "gain" | "infeasible" | "ray";

/** One solve's result and what puts it in doubt. */
export interface Attempt {
  result: LinearResult;
  doubt: Doubt;
}

/** Whether `next` reaches a surely higher objective than `current`: the gain summed term by term past its own rounding. */
export function isSurelyHigher(objective: readonly number[], next: readonly number[], current: readonly number[]): boolean {
  const terms = objective.map((cost, at) => cost * ((next[at] ?? 0) - (current[at] ?? 0)));
  const gain = terms.reduce((total, term) => total + term, 0);
  return isBeyondNoise(gain, sumNoise(terms, []));
}

/** Whether an attempt ended at an optimum that meets every row. */
const isSoundOptimum = (attempt: Attempt): boolean => attempt.result.kind === "optimal" && attempt.doubt !== "misses";

/** The answer to give, from the solve as given and, when that was in doubt, the scaled one shifted back. */
export function chosenResult(given: Attempt, scaled: Attempt, objective: readonly number[]): LinearResult {
  if (given.doubt === "none") return given.result;
  if (given.doubt === "misses") return isSoundOptimum(scaled) ? scaled.result : { kind: "infeasible" };
  if (given.doubt === "infeasible") return isSoundOptimum(scaled) ? scaled.result : given.result;
  if (given.doubt === "ray") return isSoundOptimum(scaled) && scaled.doubt === "none" ? scaled.result : given.result;
  if (scaled.result.kind === "unbounded" && scaled.doubt === "none") return scaled.result;
  if (given.result.kind !== "optimal" || scaled.result.kind !== "optimal" || !isSoundOptimum(scaled)) return given.result;
  return isSurelyHigher(objective, scaled.result.x, given.result.x) ? scaled.result : given.result;
}
