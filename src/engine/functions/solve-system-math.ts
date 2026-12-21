/**
 * SOLVE.SYSTEM's rules: which search runs, the counts of equations each method takes, what a failing system
 * means (its error at the start is the answer; later, the point counts as failed), and when a stop is a root.
 * Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { leastSquares, type ResidualsAt } from "./levenberg-marquardt";
import { euclidean } from "./linear-algebra-math";
import { powellHybrid } from "./powell-hybrid-math";
import type { Read } from "./table-args";

export const SOLVE_METHODS = ["hybr", "lm"] as const;
export type SolveMethod = (typeof SOLVE_METHODS)[number];

export interface SystemProblem {
  /** F at x: one number per equation, or the system's own error. */
  system: (x: number[]) => Read<number[]>;
  start: number[];
  method: SolveMethod;
  tolerance: number;
}

export interface SystemRoot {
  x: number[];
  residuals: number[];
  /** Calls of the system, the first at the start included. */
  evaluations: number;
}

/** Whether a method takes this many equations: hybr exactly as many as unknowns, lm at least as many. */
export const takesEquations = (method: SolveMethod, equations: number, unknowns: number): boolean =>
  method === "hybr" ? equations === unknowns : equations >= unknowns;

/** Whether a stop is the answer: a square system's residual norm within tolerance; an overdetermined one's least-squares point as found. */
export const isRoot = (residuals: readonly number[], unknowns: number, tolerance: number): boolean =>
  residuals.length > unknowns || euclidean(residuals) <= tolerance;

/** The system as a search sees it, its calls counted: null for an error, a value that is not finite, or another count of equations. */
function counted(system: SystemProblem["system"], equations: number): { at: ResidualsAt; calls: () => number } {
  const record = { calls: 0 };
  const at: ResidualsAt = (x) => {
    record.calls += 1;
    const values = system([...x]);
    return !isSpreadsheetErrorValue(values) && values.length === equations && values.every(Number.isFinite) ? values : null;
  };
  return { at, calls: () => record.calls };
}

/** Where the method's search stops from start: x and F(x), or null where F fails at a difference point or the
 *  budget runs out; a hybr stop out of progress is returned too, for the residual test to judge. */
function stopOf(method: SolveMethod, at: ResidualsAt, start: number[], meter: WorkMeter): { x: number[]; residuals: number[] } | null {
  if (method === "hybr") return powellHybrid(at, start, meter);
  const fit = leastSquares(at, start, meter);
  return isSpreadsheetErrorValue(fit) ? null : { x: fit.parameters, residuals: fit.residuals };
}

/** The root of the system from start: its error at the start, #NUM! where it is not finite there, #VALUE! for
 *  a count of equations the method does not take, and #NUM! where the search fails or stops short of a root. */
export function solvedSystem(problem: SystemProblem, meter: WorkMeter = unmetered): Read<SystemRoot> {
  const first = problem.system([...problem.start]);
  if (isSpreadsheetErrorValue(first)) return first;
  if (!first.every(Number.isFinite)) return NUM_ERROR;
  if (!takesEquations(problem.method, first.length, problem.start.length)) return VALUE_ERROR;
  // A start that is already a root needs no Jacobian, whose difference points may lie outside F's domain.
  if (first.every((value) => value === 0)) return { x: problem.start, residuals: first, evaluations: 1 };
  const { at, calls } = counted(problem.system, first.length);
  const stop = stopOf(problem.method, at, problem.start, meter);
  if (stop === null || !isRoot(stop.residuals, problem.start.length, problem.tolerance)) return NUM_ERROR;
  return { x: stop.x, residuals: stop.residuals, evaluations: calls() + 1 };
}
