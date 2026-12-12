/**
 * The maximum of a smooth two-parameter log-likelihood by Newton's method with step halving: each move
 * must raise the likelihood, and the search ends with the Newton step taken once it is too small to
 * matter. The parameters are meant to be of order one (fit standardised data).
 */

export type Pair = readonly [number, number];
/** A symmetric 2×2 matrix as [xx, xy, yy]. */
type Symmetric = readonly [number, number, number];

interface AscentProblem {
  logLikelihood: (at: Pair) => number;
  /** The direction to move from `at`, or null when there is none worth taking. */
  direction: (at: Pair) => Pair | null;
}

/** A Newton step this small is taken whole and ends the search. */
const SETTLED_STEP = 1e-10;
const MAX_STEPS = 1000;
const MAX_HALVINGS = 60;

const moved = (at: Pair, by: Pair, share: number): Pair => [at[0] + share * by[0], at[1] + share * by[1]];

/** The Newton step −H⁻¹g where the Hessian is negative definite, null where it is not. */
export function newtonStep(gradient: Pair, [xx, xy, yy]: Symmetric): Pair | null {
  const determinant = xx * yy - xy * xy;
  if (!(xx < 0 && determinant > 0)) return null;
  return [-(yy * gradient[0] - xy * gradient[1]) / determinant, -(xx * gradient[1] - xy * gradient[0]) / determinant];
}

/** The first of the halved moves along `by` that raises the likelihood, or null when none does. */
function raised(problem: AscentProblem, at: Pair, by: Pair): Pair | null {
  const current = problem.logLikelihood(at);
  const shares = Array.from({ length: MAX_HALVINGS }, (_, halvings) => 2 ** -halvings);
  const share = shares.find((s) => problem.logLikelihood(moved(at, by, s)) > current);
  return share === undefined ? null : moved(at, by, share);
}

/** The maximum from `start`: the point where the step settles, the last point when no move raises the
 *  likelihood further, or null when the direction fails or the steps never settle. */
export function ascend(problem: AscentProblem, start: Pair): Pair | null {
  const state = { at: start };
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const by = problem.direction(state.at);
    if (by === null || !by.every(Number.isFinite)) return null;
    if (Math.max(Math.abs(by[0]), Math.abs(by[1])) <= SETTLED_STEP) return moved(state.at, by, 1);
    const next = raised(problem, state.at, by);
    if (next === null) return state.at;
    state.at = next;
  }
  return null;
}
