/**
 * The sweep loop the Jacobi methods of eigen-math.ts and svd-math.ts share, and its bound.
 */

// Jacobi's off-diagonal entries shrink quadratically once small, so a converging matrix needs far fewer
// sweeps than this; it only bounds the work.
const MAX_SWEEPS = 100;

/** The sweeps a decomposition has run, counted for a caller that passes its own; `mayRun`, when given, is asked
 *  before each sweep and stops the decomposition, unsettled, when it says no. */
export interface SweepWork {
  sweeps: number;
  mayRun?: () => boolean;
}

/** Runs `sweep` until one rotates nothing, or the limit; false when the limit is reached first or a sweep is refused. */
export function sweepUntilSettled(sweep: () => boolean, work: SweepWork): boolean {
  const state = { refused: false };
  const settled = Array.from({ length: MAX_SWEEPS }).some(() => {
    if (work.mayRun?.() === false) return (state.refused = true);
    work.sweeps += 1;
    return !sweep();
  });
  return settled && !state.refused;
}
