/** Whether IFERROR may catch a missing sheet's #REF! in the formula being calculated (blankChoice.ts `untoldCaught`):
 *  only in a cell whose formula draws nothing (`catchesUntoldIn`). With a draw, held decisions and the lifted INDEX /
 *  MATCH read-ahead still refuse a formula naming a sheet the workbook lacks, so a catch would read the draw otherwise.
 *  Set in the cell's own frame (heldDecisionVeto.ts `withCellHolding`), so a cell calculated on the way has its own. */

const scope = { catches: false };

/** Sets whether a missing sheet may be caught from here, answering the enclosing setting for the caller to restore. */
export function catchUntold(catches: boolean): boolean {
  const enclosing = scope.catches;
  scope.catches = catches;
  return enclosing;
}

/** Whether a missing sheet may be caught here. */
export const catchesUntold = (): boolean => scope.catches;
