/**
 * The quadratic subproblem of one SLSQP iteration: the step d minimising ½·dᵀ·B·d + ∇f·d subject to the constraints
 * linearised at x (c + J·d ≤ 0, c + J·d = 0) and the box shifted by x; when those are incompatible, Kraft's
 * relaxation, which scales every constraint value by (1 − δ); and the multipliers at d. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { boundedLeastSquares } from "./bounded-least-squares-math";
import type { LinearRows, VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";
import { solveQuadraticProgram } from "./quadratic-program-math";
import { keptEqualities } from "./slsqp-dependent-rows-math";

// δ's curvature in the relaxed subproblem, against B's: large, so δ stays 0 whenever the constraints allow.
const RELAXATION_WEIGHT = 1e6;
// A row counts as active at d when c + J·d is within this share of its terms; its multiplier may then be nonzero.
const ACTIVE_SHARE = 1e-8;

/** Constraint values at x and their gradients, inequalities (≤ 0) and equalities (= 0) apart. */
export interface Linearised {
  inequalityValues: number[];
  inequalityGradients: Matrix;
  equalityValues: number[];
  equalityGradients: Matrix;
}

export interface SubproblemInput extends Linearised {
  hessian: Matrix;
  gradient: number[];
  box: VariableBound[];
  // How far apart two equality values may be and still count as the same constraint (the feasibility level).
  meetLevel?: number;
}

/** The step, how far the constraints were relaxed (0: not at all, 1: wholly), and the multipliers at the step. */
export interface Step {
  d: number[];
  relaxation: number;
  inequalityMultipliers: number[];
  equalityMultipliers: number[];
}

const rowsOf = (gradients: Matrix, values: number[], shift: (value: number) => number[]): LinearRows => ({
  coefficients: gradients.map((row, at) => [...row, ...shift(values[at] ?? 0)]),
  rhs: values.map((value) => -value),
});

/** The step's quadratic program, with one more variable δ ∈ [0, 1] when relaxed. */
function program(input: SubproblemInput, relaxed: boolean) {
  const extra = (value: number): number[] => (relaxed ? [-value] : []);
  const q = input.hessian.map((row) => [...row, ...(relaxed ? [0] : [])]);
  return {
    q: relaxed ? [...q, [...input.gradient.map(() => 0), RELAXATION_WEIGHT]] : q,
    c: [...input.gradient, ...(relaxed ? [0] : [])],
    // Only a violated inequality is relaxed: a met one already holds at d = 0.
    inequalities: rowsOf(input.inequalityGradients, input.inequalityValues, (value) => extra(Math.max(value, 0))),
    equalities: rowsOf(input.equalityGradients, input.equalityValues, extra),
    bounds: [...input.box, ...(relaxed ? [{ lower: 0, upper: 1 }] : [])],
  };
}

/** The step solving the subproblem, relaxed when the linearised constraints are incompatible; the solve's error when
 *  even that fails. A dependent equality is left out, its multiplier 0. */
export function subproblemStep(input: SubproblemInput): Step | SpreadsheetError {
  const kept = keptEqualities(input.equalityGradients, input.equalityValues, input.meetLevel ?? 0);
  const reduced = {
    ...input,
    equalityGradients: input.equalityGradients.filter((_, at) => kept[at] === true),
    equalityValues: input.equalityValues.filter((_, at) => kept[at] === true),
  };
  const step = keptStep(reduced);
  if (isSpreadsheetErrorValue(step)) return step;
  const multipliers = step.equalityMultipliers.values();
  return { ...step, equalityMultipliers: kept.map((isKept) => (isKept ? (multipliers.next().value ?? 0) : 0)) };
}

function keptStep(input: SubproblemInput): Step | SpreadsheetError {
  const plain = solveQuadraticProgram(program(input, false));
  const relaxed = isSpreadsheetErrorValue(plain) ? solveQuadraticProgram(program(input, true)) : plain;
  if (isSpreadsheetErrorValue(relaxed)) return relaxed;
  const n = input.gradient.length;
  const [d, relaxation] = [relaxed.x.slice(0, n), relaxed.x[n] ?? 0];
  return { d, relaxation, ...multipliersAt(input, d, relaxation) };
}

/** Whether c + J·d is within ACTIVE_SHARE of its terms (|c| and each |Jₖ·dₖ|). */
function isActive(row: number[], value: number, d: number[]): boolean {
  const terms = row.reduce((sum, entry, k) => sum + Math.abs(entry * (d[k] ?? 0)), Math.abs(value));
  const level = row.reduce((sum, entry, k) => sum + entry * (d[k] ?? 0), value);
  return Math.abs(level) <= ACTIVE_SHARE * Math.max(terms, Number.MIN_VALUE);
}

/** The box sides d rests on: each a unit normal, −1 for a lower side and +1 for an upper one. */
const boxNormals = (box: VariableBound[], d: number[]): Matrix =>
  box.flatMap((side, at) => {
    const unit = (sign: number): number[] => d.map((_, k) => (k === at ? sign : 0));
    return [...((d[at] ?? 0) <= side.lower ? [unit(-1)] : []), ...((d[at] ?? 0) >= side.upper ? [unit(1)] : [])];
  });

/** −(B·d + ∇f): what the multipliers' combination of normals must equal. */
const stationaryTarget = (input: SubproblemInput, d: number[]): number[] =>
  input.hessian.map((row, k) => -(row.reduce((sum, entry, j) => sum + entry * (d[j] ?? 0), 0) + (input.gradient[k] ?? 0)));

/** The weights on the columns fitting the target by least squares within [lower, ∞); 0 for each when the fit fails. */
function fittedWeights(columns: Matrix, target: number[], lower: number[]): number[] {
  if (columns.length === 0) return [];
  const fit = boundedLeastSquares(
    transposed(columns, target.length),
    target,
    lower,
    lower.map(() => Infinity),
  );
  return isSpreadsheetErrorValue(fit) ? columns.map(() => 0) : fit.x;
}

/** The multipliers at d: B·d + ∇f + Σ λᵢ·∇cᵢ + box terms = 0 by least squares, λ ≥ 0 on active inequalities and box
 *  sides, free on equalities, 0 on inactive inequalities. A row is active as the subproblem held it: a violated
 *  inequality relaxed by δ, its value scaled by (1 − δ). */
function multipliersAt(input: SubproblemInput, d: number[], relaxation: number): Pick<Step, "inequalityMultipliers" | "equalityMultipliers"> {
  const held = (value: number): number => value - relaxation * Math.max(value, 0);
  const active = input.inequalityGradients.map((row, at) => isActive(row, held(input.inequalityValues[at] ?? 0), d));
  const activeRows = input.inequalityGradients.filter((_, at) => active[at] === true);
  const columns = [...activeRows, ...input.equalityGradients, ...boxNormals(input.box, d)];
  const free = activeRows.length + input.equalityGradients.length;
  const lower = columns.map((_, at) => (at >= activeRows.length && at < free ? -Infinity : 0));
  const weights = fittedWeights(columns, stationaryTarget(input, d), lower);
  const heldWeights = weights.values();
  return {
    inequalityMultipliers: active.map((isHeld) => (isHeld ? (heldWeights.next().value ?? 0) : 0)),
    equalityMultipliers: input.equalityGradients.map((_, at) => weights[activeRows.length + at] ?? 0),
  };
}

const transposed = (columns: Matrix, rows: number): Matrix => Array.from({ length: rows }, (_, k) => columns.map((column) => column[k] ?? 0));
