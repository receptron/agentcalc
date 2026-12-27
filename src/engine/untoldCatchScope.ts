/** Whether IFERROR may catch a missing sheet's #REF! in the formula being calculated (blankChoice.ts `untoldCaught`):
 *  only in a cell whose formula, names written in, draws nothing. With a draw, held decisions and the lifted INDEX /
 *  MATCH read-ahead still refuse a formula naming a sheet the workbook lacks, so a catch would read the draw otherwise.
 *  A cell calculated on the way has its own answer; anything else (a criteria formula a database call evaluates) none. */

const scope = { catches: false };

/** `calculate`'s answer with missing sheets caught in it only where `catches`, the enclosing answer restored after. */
export function withUntoldCaught<Answer>(catches: boolean, calculate: () => Answer): Answer {
  const enclosing = scope.catches;
  scope.catches = catches;
  try {
    return calculate();
  } finally {
    scope.catches = enclosing;
  }
}

/** Whether a missing sheet may be caught here. */
export const catchesUntold = (): boolean => scope.catches;
