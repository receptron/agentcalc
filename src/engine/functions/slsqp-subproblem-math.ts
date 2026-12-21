/**
 * The quadratic subproblem of one SLSQP iteration: the step d minimising ½·dᵀ·B·d + ∇f·d subject to the constraints
 * linearised at x (c + J·d ≤ 0, c + J·d = 0) and the box shifted by x; when those are incompatible, Kraft's
 * relaxation, which scales every constraint value by (1 − δ); and the multipliers at d: QUADPROG's own, or fitted on a relaxed step. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { boundedLeastSquares } from "./bounded-least-squares-math";
import type { LinearRows, VariableBound } from "./linear-program-math";
import { choleskyLower, factorTimes, type LdlFactor } from "./ldl-factor-math";
import type { Matrix } from "./matrix-math";
import { solveQuadraticProgramWithMultipliers } from "./quadratic-program-math";
import { factoredProgram, unfactored, type UncurvedProgram } from "./slsqp-factored-math";
import { keptRows, type KeptRows, type SlopeAlong } from "./slsqp-rank-math";
import { diagonalExponents, scaledSubproblem, unscaledStep } from "./slsqp-scaling-math";
// δ's curvature in the relaxed subproblem, against B's: large, so δ stays 0 whenever the constraints allow.
const RELAXATION_WEIGHT = 1e6;
// On a relaxed step, a row counts as active at d when c + J·d is within this share of its terms; its multiplier may then be nonzero.
const ACTIVE_SHARE = 1e-8;

/** Constraint values at x and their gradients, inequalities (≤ 0) and equalities (= 0) apart. */
export interface Linearised {
  inequalityValues: number[];
  inequalityGradients: Matrix;
  equalityValues: number[];
  equalityGradients: Matrix;
  /** How many rows of each kind, at the end, are differenced from a LAMBDA; none when left out. */
  differenced?: { inequalities: number; equalities: number };
}

export interface SubproblemInput extends Linearised {
  /** B as LDLᵀ factors. */
  curvature: LdlFactor;
  gradient: number[];
  box: VariableBound[];
  /** How far apart two values may be and still say the same, as the search judges a row met. */
  valueTolerance?: number;
  /** g's measured slope along a direction, which the rank decision confirms a twin by. */
  slopeAlong?: SlopeAlong;
}

/** The step, how far the constraints were relaxed (0: not at all, 1: wholly), and the multipliers at the step. */
export interface Step {
  d: number[];
  relaxation: number;
  inequalityMultipliers: number[];
  equalityMultipliers: number[];
  /** The rows the rank decision kept; every row when absent. */
  kept?: KeptRows;
}

const rowsOf = (gradients: Matrix, values: number[], shift: (value: number) => number[]): LinearRows => ({
  coefficients: gradients.map((row, at) => [...row, ...shift(values[at] ?? 0)]),
  rhs: values.map((value) => -value),
});

/** B's factors, with δ's own curvature appended when relaxed. */
const relaxedCurvature = (curvature: LdlFactor, relaxed: boolean): LdlFactor =>
  relaxed
    ? {
        lower: [...curvature.lower.map((row) => [...row, 0]), [...curvature.diagonal.map(() => 0), 1]],
        diagonal: [...curvature.diagonal, RELAXATION_WEIGHT],
      }
    : curvature;

/** The step's quadratic program without its curvature, with one more variable δ ∈ [0, 1] when relaxed. */
function program(input: SubproblemInput, relaxed: boolean): UncurvedProgram {
  const extra = (value: number): number[] => (relaxed ? [-value] : []);
  return {
    c: [...input.gradient, ...(relaxed ? [0] : [])],
    // Only a violated inequality is relaxed: a met one already holds at d = 0.
    inequalities: rowsOf(input.inequalityGradients, input.inequalityValues, (value) => extra(Math.max(value, 0))),
    equalities: rowsOf(input.equalityGradients, input.equalityValues, extra),
    bounds: [...input.box, ...(relaxed ? [{ lower: 0, upper: 1 }] : [])],
  };
}

/** The solution in the scaled coordinates, with QUADPROG's multipliers on the linearised rows. */
interface ScaledSolution {
  scaledD: number[];
  inequalityMultipliers: number[];
  equalityMultipliers: number[];
}

/** QUADPROG on the program in its curvature's Cholesky coordinates, the answer mapped back; #NUM! where B is not
 *  positive definite. A row a·x ≤ b is the row C⁻¹·a over y = Cᵀ·x, and the scaling by D leaves J·d alike, so each
 *  row's multiplier carries over unchanged; the box's rows follow the linearised ones and are left out. */
function solvedFactored(input: SubproblemInput, relaxed: boolean): ScaledSolution | SpreadsheetError {
  const lower = choleskyLower(relaxedCurvature(input.curvature, relaxed));
  if (isSpreadsheetErrorValue(lower)) return lower;
  const solved = solveQuadraticProgramWithMultipliers(factoredProgram(program(input, relaxed), lower));
  if (isSpreadsheetErrorValue(solved)) return solved;
  return {
    scaledD: unfactored(lower, solved.x),
    inequalityMultipliers: solved.inequalityMultipliers.slice(0, input.inequalityValues.length),
    equalityMultipliers: solved.equalityMultipliers.slice(0, input.equalityValues.length),
  };
}

const keptOnly = <T>(entries: T[], kept: boolean[]): T[] => entries.filter((_, at) => kept[at] === true);

/** Each row's multiplier, 0 for a row left out. */
const widened = (multipliers: number[], kept: boolean[]): number[] => {
  const held = multipliers.values();
  return kept.map((isKept) => (isKept ? (held.next().value ?? 0) : 0));
};

/** The step solving the subproblem over the rows the rank decision keeps (slsqp-rank-math.ts), the rest given
 *  multiplier 0; with no differenced row, every row. */
export function subproblemStep(input: SubproblemInput): Step | SpreadsheetError {
  const differenced = input.differenced ?? { inequalities: 0, equalities: 0 };
  if (differenced.inequalities + differenced.equalities === 0) return keptStep(input);
  const kept: KeptRows = keptRows({ ...input, differenced, valueTolerance: input.valueTolerance ?? 0 });
  const step = keptStep({
    ...input,
    inequalityGradients: keptOnly(input.inequalityGradients, kept.inequalities),
    inequalityValues: keptOnly(input.inequalityValues, kept.inequalities),
    equalityGradients: keptOnly(input.equalityGradients, kept.equalities),
    equalityValues: keptOnly(input.equalityValues, kept.equalities),
  });
  if (isSpreadsheetErrorValue(step)) return step;
  return {
    ...step,
    inequalityMultipliers: widened(step.inequalityMultipliers, kept.inequalities),
    equalityMultipliers: widened(step.equalityMultipliers, kept.equalities),
    kept,
  };
}

/** The step solving the subproblem, relaxed when the linearised constraints are incompatible; the solve's error when even that fails. */
function keptStep(input: SubproblemInput): Step | SpreadsheetError {
  const exponents = diagonalExponents(input.curvature);
  const scaled = scaledSubproblem(input, exponents);
  const plain = solvedFactored(scaled, false);
  const n = input.gradient.length;
  if (!isSpreadsheetErrorValue(plain)) {
    const { scaledD, inequalityMultipliers, equalityMultipliers } = plain;
    return { d: unscaledStep(scaledD.slice(0, n), exponents), relaxation: 0, inequalityMultipliers, equalityMultipliers };
  }
  const relaxed = solvedFactored(scaled, true);
  if (isSpreadsheetErrorValue(relaxed)) return relaxed;
  // Relaxed, δ's upper side and a relaxed row can both hold at δ = 1, and QUADPROG may keep the row, whose multiplier
  // then carries δ's own large curvature; the step's own stationarity gives the rows their weights instead.
  const [d, relaxation] = [unscaledStep(relaxed.scaledD.slice(0, n), exponents), relaxed.scaledD[n] ?? 0];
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
  factorTimes(input.curvature, d).map((entry, k) => -(entry + (input.gradient[k] ?? 0)));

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
