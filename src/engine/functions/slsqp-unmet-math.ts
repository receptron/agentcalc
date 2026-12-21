/** When SLSQP's linearised rows count as unmeetable at an infeasible iterate. Pure. */

// The relaxed subproblem leaving δ this close to 1 makes no progress toward the constraints: they cannot be met.
const RELAXATION_STUCK = 1e-6;

/** Whether the relaxed subproblem's δ says the rows cannot be met from here. With linear rows alone that is δ near 1,
 *  as before; with a constraint LAMBDA it is any δ past rounding, since a relaxed step follows only a differenced
 *  slope and can carry the search to a point where its stopping tests pass short of the minimum. */
export const isLinearisationUnmet = (relaxation: number, lambdaRows: boolean): boolean =>
  relaxation >= 1 - RELAXATION_STUCK || (lambdaRows && relaxation > RELAXATION_STUCK);
