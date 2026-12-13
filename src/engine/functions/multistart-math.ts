/**
 * A bounded minimum of an objective with several local minima, as the exponential smoothing fits need: the
 * objective is scored over candidate starts (a grid), and the bounded quasi-Newton search runs from the given start
 * and from the best candidates, as many as a work budget allows; the lowest settled answer wins. A search from one start lands in whichever basin
 * it starts in, and statsmodels' L-BFGS does no better, so the grid is what lets the answer match or beat it. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { quasiNewton, type QuasiNewtonLimits, type QuasiNewtonResult, type VectorObjective } from "./bounded-quasi-newton-math";
import { evaluationBudget } from "./minimize-math";
import type { Box } from "./nelder-mead-math";
import type { Read } from "./table-args";

/** A coordinate the grid varies, and the values it takes. */
export interface GridAxis {
  index: number;
  values: readonly number[];
}

export interface MultiStartProblem {
  objective: VectorObjective;
  /** Where the first search starts; left out, the best candidate. */
  start?: number[];
  box: Box;
  candidates: readonly number[][];
  /** The work one evaluation of the objective costs, in the units of WORK_BUDGET (the points it steps through). */
  workPerEvaluation: number;
}

export interface MultiStartMinimum {
  x: number[];
  value: number;
}

// How many of the best candidates the search also runs from.
const GRID_RUNS = 12;
// The most work, in points stepped through, before the search stops adding starts: the first search always runs,
// and a long series keeps the best of the searches made within it rather than paying for every start.
const WORK_BUDGET = 2e7;

/** The start with each axis's coordinate set to every combination of its values. */
export function gridStarts(start: readonly number[], axes: readonly GridAxis[]): number[][] {
  return axes.reduce<number[][]>(
    (points, axis) => points.flatMap((point) => axis.values.map((value) => point.map((coordinate, index) => (index === axis.index ? value : coordinate)))),
    [[...start]],
  );
}

/** The candidates with a finite objective, lowest first. */
function rankedCandidates(objective: VectorObjective, problem: MultiStartProblem): number[][] {
  const scored = problem.candidates.map((x) => ({ x, value: objective(x) }));
  return scored
    .filter(({ value }) => Number.isFinite(value))
    .toSorted((a, b) => a.value - b.value)
    .map(({ x }) => x);
}

/** The first search's start and the further starts: the given start and the best candidates, or the best candidate
 *  and the ones after it. */
function startsOf(objective: VectorObjective, problem: MultiStartProblem): Read<{ first: number[]; further: number[][] }> {
  const ranked = rankedCandidates(objective, problem);
  if (problem.start) return { first: problem.start, further: ranked.slice(0, GRID_RUNS) };
  const [best, ...rest] = ranked;
  return best ? { first: best, further: rest.slice(0, GRID_RUNS - 1) } : NUM_ERROR;
}

const settles = (run: QuasiNewtonResult, limits: QuasiNewtonLimits): boolean =>
  (run.converged || run.evaluations < limits.evaluations) && Number.isFinite(run.value) && run.x.every(Number.isFinite);

/** The lowest minimum over the first search and the further ones the work budget leaves room for. A search that
 *  stops because no lower point can be found counts, though rounding keeps its gradient above the aim (a flat
 *  direction, such as β when α is 0, does); #NUM! when every search runs out of evaluations or ends at no finite value. */
export function multiStartMinimum(problem: MultiStartProblem, meter: WorkMeter = unmetered): Read<MultiStartMinimum> {
  const spent = { work: 0 };
  const objective: VectorObjective = (x) => {
    meter(1);
    spent.work += problem.workPerEvaluation;
    return problem.objective(x);
  };
  const starts = startsOf(objective, problem);
  if (isSpreadsheetErrorValue(starts)) return starts;
  const limits = { evaluations: evaluationBudget(starts.first.length), bounds: problem.box };
  const runs = starts.further.reduce(
    (done, start) => (spent.work > WORK_BUDGET ? done : [...done, quasiNewton(objective, start, limits)]),
    [quasiNewton(objective, starts.first, limits)],
  );
  const best = runs
    .filter((run) => settles(run, limits))
    .reduce<MultiStartMinimum | null>((lowest, run) => (lowest === null || run.value < lowest.value ? { x: run.x, value: run.value } : lowest), null);
  return best ?? NUM_ERROR;
}
