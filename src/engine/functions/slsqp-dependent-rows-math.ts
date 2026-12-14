/**
 * Which linearised equalities to keep in an SLSQP subproblem: a row that is, to difference accuracy, a combination of
 * the rows kept before it, with a value the same combination gives, says nothing more. Kept, it would fix a second
 * direction (its gradient differs from its twin's only by difference error) and stop the step on a false minimum. Pure.
 */

import type { Matrix } from "./matrix-math";

// A row is dependent when what is left of it, beside the rows kept before it, is within this share of its length:
// well above a central difference's relative error, well below a genuinely different direction.
const DEPENDENT_SHARE = 1e-7;

interface Basis {
  directions: number[][];
  values: number[];
}

const dot = (a: number[], b: number[]): number => a.reduce((total, entry, k) => total + entry * (b[k] ?? 0), 0);

/** The row and its value less their parts along the basis (one Gram–Schmidt pass). */
function residual(basis: Basis, row: number[], value: number): { row: number[]; value: number } {
  const weights = basis.directions.map((direction) => dot(row, direction));
  return {
    row: row.map((entry, k) => entry - weights.reduce((total, weight, at) => total + weight * (basis.directions[at]?.[k] ?? 0), 0)),
    value: value - weights.reduce((total, weight, at) => total + weight * (basis.values[at] ?? 0), 0),
  };
}

/** For each equality, whether the subproblem keeps it. A dependent row whose value disagrees by more than
 *  `valueTolerance` (and than its share of the value) is kept: those rows are incompatible, which the relaxation handles. */
export function keptEqualities(gradients: Matrix, values: number[], valueTolerance: number): boolean[] {
  const basis: Basis = { directions: [], values: [] };
  return gradients.map((row, at) => {
    const value = values[at] ?? 0;
    const rest = residual(basis, row, value);
    const length = Math.sqrt(dot(rest.row, rest.row));
    const dependent = length <= DEPENDENT_SHARE * Math.sqrt(dot(row, row));
    if (dependent && Math.abs(rest.value) <= Math.max(valueTolerance, DEPENDENT_SHARE * Math.abs(value))) return false;
    if (dependent) return true;
    basis.directions.push(rest.row.map((entry) => entry / length));
    basis.values.push(rest.value / length);
    return true;
  });
}
