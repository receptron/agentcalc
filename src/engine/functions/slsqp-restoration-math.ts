/**
 * A step toward the constraints when the subproblem's linearisations leave none that meets them: the Gauss–Newton
 * step d minimising ‖c + J·d‖² over the violated inequalities and the equalities, within the box shifted by x. Where
 * the linearisations disagree only locally (two curves through one point, each tangent elsewhere), this moves toward
 * where the constraints meet; at a point no step improves, it is short, and the constraints cannot be met from here.
 * Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { boundedLeastSquares } from "./bounded-least-squares-math";
import type { VariableBound } from "./linear-program-math";
import type { Linearised } from "./slsqp-subproblem-math";

/** The rows a restoration step reduces: each violated inequality and every equality, as (gradient, value). */
function missedRows(linearised: Linearised): { gradients: number[][]; values: number[] } {
  const violated = linearised.inequalityValues.map((value, at) => (value > 0 ? at : -1)).filter((at) => at >= 0);
  return {
    gradients: [...violated.map((at) => linearised.inequalityGradients[at] ?? []), ...linearised.equalityGradients],
    values: [...violated.map((at) => linearised.inequalityValues[at] ?? 0), ...linearised.equalityValues],
  };
}

/** The Gauss–Newton step over the coordinates the box leaves room to move (a fixed one stays); null when no row is
 *  missed or the fit fails. */
export function restorationStep(linearised: Linearised, box: VariableBound[]): number[] | null {
  const rows = missedRows(linearised);
  if (rows.values.length === 0) return null;
  const movable = box.map((side, at) => (side.lower < side.upper ? at : -1)).filter((at) => at >= 0);
  if (movable.length === 0) return null;
  const matrix = rows.gradients.map((row) => movable.map((at) => row[at] ?? 0));
  const bounds = movable.map((at) => box[at] ?? { lower: -Infinity, upper: Infinity });
  const fit = boundedLeastSquares(
    matrix,
    rows.values.map((value) => -value),
    bounds.map((side) => side.lower),
    bounds.map((side) => side.upper),
  );
  if (isSpreadsheetErrorValue(fit)) return null;
  return box.map((_, at) => {
    const position = movable.indexOf(at);
    return position < 0 ? 0 : (fit.x[position] ?? 0);
  });
}
