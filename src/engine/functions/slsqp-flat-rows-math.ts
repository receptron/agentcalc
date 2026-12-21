/**
 * Which differenced rows (a constraint LAMBDA's, linearised by forward differences) the SLSQP subproblem leaves out.
 * One kind only is permitted: a row whose forward-difference gradient over the coordinates d can move is small beside
 * its value, and whose LAMBDA, measured by a central difference along that gradient, confirms the slope is that small.
 * Such a linearisation asks for a step it cannot resolve (a zero slope at a bound, differenced one-sidedly, reads as
 * rounding), and kept it would stop the step; the search meets the row's miss by restoration instead. Every other row
 * is kept, exact or not: a row that repeats another is the subproblem's to judge, as it is in scipy. Pure, given the
 * measurement.
 */

import type { VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";

// A forward difference's gradient, against the row's value, below which the row is suspect of having no slope.
export const SUSPECT_SHARE = 1e-4;
// g's measured slope against its value, below which its linearisation asks for a step it cannot resolve (a forward
// difference's own rounding, √ε, with room).
export const NULL_SHARE = 1e-7;

/** A row of one kind by its index among that kind's rows. */
export interface RowAt {
  equality: boolean;
  index: number;
}

/** g's slope for a row along a unit direction over every coordinate, by a central difference; undefined where it cannot
 *  be measured (the box, the budget, or g failing there). */
export type SlopeAlong = (row: RowAt, direction: number[]) => number | undefined;

export interface LinearisedRows {
  inequalityGradients: Matrix;
  inequalityValues: number[];
  equalityGradients: Matrix;
  equalityValues: number[];
  /** How many rows of each kind, at the end, are differenced; the rest are exact. */
  differenced: { inequalities: number; equalities: number };
  /** The box shifted by x: d's own bounds. */
  box: VariableBound[];
  /** The measurement; without it no differenced row is left out. */
  slopeAlong?: SlopeAlong;
}

/** For each row, whether the subproblem keeps it. */
export interface KeptRows {
  inequalities: boolean[];
  equalities: boolean[];
}

const norm = (values: number[]): number => Math.sqrt(values.reduce((total, value) => total + value * value, 0));

/** The gradient over the coordinates d can move (a fixed one's entry zeroed), its slope there being no step's. */
const freeGradient = (gradient: number[], box: VariableBound[]): number[] =>
  gradient.map((entry, at) => {
    const side = box[at];
    return side && !(side.lower < side.upper) ? 0 : entry;
  });

/** Whether a differenced row has no slope a step could use: small beside its value, and measured so. */
function isNull(rows: LinearisedRows, row: RowAt, gradient: number[], value: number): boolean {
  const free = freeGradient(gradient, rows.box);
  const length = norm(free);
  const size = Math.abs(value);
  if (!(length <= SUSPECT_SHARE * size)) return false;
  if (length === 0) return true;
  const slope = rows.slopeAlong?.(
    row,
    free.map((entry) => entry / length),
  );
  return slope !== undefined && Math.abs(slope) <= NULL_SHARE * size;
}

/** For one kind's rows, which are kept: every exact one, and each differenced one unless it has no slope. */
function keptOf(rows: LinearisedRows, equality: boolean): boolean[] {
  const gradients = equality ? rows.equalityGradients : rows.inequalityGradients;
  const values = equality ? rows.equalityValues : rows.inequalityValues;
  const exactRows = gradients.length - (equality ? rows.differenced.equalities : rows.differenced.inequalities);
  return gradients.map((gradient, index) => index < exactRows || !isNull(rows, { equality, index }, gradient, values[index] ?? 0));
}

/** Which rows the subproblem keeps. */
export const keptRows = (rows: LinearisedRows): KeptRows => ({ inequalities: keptOf(rows, false), equalities: keptOf(rows, true) });
