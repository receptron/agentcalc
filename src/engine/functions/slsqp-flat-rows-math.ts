/**
 * Which differenced rows (a constraint LAMBDA's, linearised by forward differences) the SLSQP subproblem leaves out.
 * One kind only is permitted: a row with no slope a measurement can detect. Its forward-difference gradient over the
 * coordinates d can move is zero, or small beside its value and a second-order difference of its LAMBDA along it is
 * within that difference's own rounding of zero. Such a linearisation is rounding (a zero slope at a bound,
 * differenced one-sidedly), and kept it would stop the step; the search meets the row's miss without it. Every other
 * row is kept, exact or not: a row that repeats another is the subproblem's to judge. Pure, given the measurement.
 */

import type { VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";

// A forward difference's gradient, against the row's value, below which the row is suspect of having no slope.
export const SUSPECT_SHARE = 1e-4;
// How many times its own rounding a measured slope may be and still read as none: room for the truncation of a
// second-order difference of a slope that is truly zero.
export const ROUNDING_ROOM = 4;

/** A row of one kind by its index among that kind's rows. */
export interface RowAt {
  equality: boolean;
  index: number;
}

/** A measured slope and the rounding of the values it was measured from. */
export interface MeasuredSlope {
  slope: number;
  rounding: number;
}

/** g's slope for a row along a unit direction over every coordinate, by a second-order difference; undefined where it
 *  cannot be measured (the box, the budget, or g failing there). */
export type SlopeAlong = (row: RowAt, direction: number[]) => MeasuredSlope | undefined;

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

// Scaled by the largest entry, so a tiny but nonzero gradient does not square to 0.
const norm = (values: number[]): number => {
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  if (largest === 0 || !Number.isFinite(largest)) return largest;
  return largest * Math.sqrt(values.reduce((total, value) => total + (value / largest) ** 2, 0));
};

/** The gradient over the coordinates d can move (a fixed one's entry zeroed), its slope there being no step's. */
const freeGradient = (gradient: number[], box: VariableBound[]): number[] =>
  gradient.map((entry, at) => {
    const side = box[at];
    return side && !(side.lower < side.upper) ? 0 : entry;
  });

/** Whether a differenced row has no slope a measurement can detect. */
function isNull(rows: LinearisedRows, row: RowAt, gradient: number[], value: number): boolean {
  const free = freeGradient(gradient, rows.box);
  const length = norm(free);
  const size = Math.abs(value);
  if (!(length <= SUSPECT_SHARE * size)) return false;
  if (length === 0) return true;
  const measured = rows.slopeAlong?.(
    row,
    free.map((entry) => entry / length),
  );
  return measured !== undefined && Math.abs(measured.slope) <= ROUNDING_ROOM * measured.rounding;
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
