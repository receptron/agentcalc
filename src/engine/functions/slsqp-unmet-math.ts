/** When SLSQP's linearised rows count as unmeetable. Pure. */

// The relaxed subproblem leaving δ this close to 1 makes no progress toward the constraints: they cannot be met.
const RELAXATION_STUCK = 1e-6;

/** Whether the relaxed subproblem's δ says the rows cannot be met from here. With linear rows alone that is δ near 1
 *  at a point that misses a row, as before. With a constraint LAMBDA it is any δ above 0, at any point: the
 *  subproblem answers δ = 0 wherever it meets the rows unrelaxed, and a relaxed step follows only a differenced slope,
 *  which can carry the search to a point where its stopping tests pass short of the minimum. */
export const isLinearisationUnmet = (relaxation: number, lambdaRows: boolean, feasible: boolean): boolean =>
  lambdaRows ? relaxation > 0 : !feasible && relaxation >= 1 - RELAXATION_STUCK;
