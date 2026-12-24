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
}

export interface SubproblemInput extends Linearised {
  /** B as LDLᵀ factors. */
  curvature: LdlFactor;
  gradient: number[];
  box: VariableBound[];
}

/** A box side the solve held with a positive multiplier. */
export type HeldSide = "lower" | "upper" | undefined;

/** The step, how far the constraints were relaxed (0: not at all, 1: wholly), and the multipliers at the step; on a
 *  plain step, also the box side the solve held for each coordinate, which d may miss by a rounding; `inconsistent`
 *  on scipy's augmented step, which takes the iteration out of its stationarity test. */
export interface Step {
  d: number[];
  relaxation: number;
  // 1 − δ where δ is formed from it: 1 − (1 − share) rounds away a share far below a double's spacing at 1.
  shedShare?: number;
  inequalityMultipliers: number[];
  equalityMultipliers: number[];
  heldSides?: HeldSide[];
  inconsistent?: boolean;
  // δ = 1 chosen because the face's multipliers outweigh δ's curvature: a stall there is f's, not the rows'.
  faceForced?: boolean;
}

const rowsOf = (gradients: Matrix, values: number[], shift: (value: number) => number[]): LinearRows => ({
  coefficients: gradients.map((row, at) => [...row, ...shift(values[at] ?? 0)]),
  rhs: values.map((value) => -value),
});

/** B's factors, with δ's own curvature appended when relaxed. */
const relaxedCurvature = (curvature: LdlFactor, deltaCurvature: number | undefined): LdlFactor =>
  deltaCurvature === undefined
    ? curvature
    : {
        lower: [...curvature.lower.map((row) => [...row, 0]), [...curvature.diagonal.map(() => 0), 1]],
        diagonal: [...curvature.diagonal, deltaCurvature],
      };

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
  heldSides: HeldSide[];
}

/** Each coordinate's held side from the box rows' multipliers, in boxRows' order: upper, then lower, per unpinned
 *  coordinate with that side finite. */
function heldSidesOf(box: readonly VariableBound[], boxMultipliers: readonly number[]): HeldSide[] {
  const upper: HeldSide = "upper";
  const lower: HeldSide = "lower";
  const sides = box.flatMap((side, k) =>
    side.lower === side.upper
      ? []
      : [...(Number.isFinite(side.upper) ? [{ k, held: upper }] : []), ...(Number.isFinite(side.lower) ? [{ k, held: lower }] : [])],
  );
  return box.map((_, k) => sides.find((side, at) => side.k === k && (boxMultipliers[at] ?? 0) > 0)?.held);
}

/** QUADPROG on the program in its curvature's Cholesky coordinates, the answer mapped back; #NUM! where B is not
 *  positive definite. A row a·x ≤ b is the row C⁻¹·a over y = Cᵀ·x, and the scaling by D leaves J·d alike, so each
 *  row's multiplier carries over unchanged; the box's rows follow the linearised ones and are left out. */
function solvedFactored(input: SubproblemInput, deltaCurvature?: number): ScaledSolution | SpreadsheetError {
  const lower = choleskyLower(relaxedCurvature(input.curvature, deltaCurvature));
  if (isSpreadsheetErrorValue(lower)) return lower;
  const solved = solveQuadraticProgramWithMultipliers(factoredProgram(program(input, deltaCurvature !== undefined), lower));
  if (isSpreadsheetErrorValue(solved)) return solved;
  return {
    scaledD: unfactored(lower, solved.x),
    inequalityMultipliers: solved.inequalityMultipliers.slice(0, input.inequalityValues.length),
    equalityMultipliers: solved.equalityMultipliers.slice(0, input.equalityValues.length),
    heldSides: heldSidesOf(input.box, solved.inequalityMultipliers.slice(input.inequalityValues.length)),
  };
}

/** The step solving the subproblem unrelaxed; the solve's error where the linearised rows are incompatible. */
export function plainStep(input: SubproblemInput): Step | SpreadsheetError {
  const exponents = diagonalExponents(input.curvature);
  const plain = solvedFactored(scaledSubproblem(input, exponents));
  if (isSpreadsheetErrorValue(plain)) return plain;
  const { scaledD, inequalityMultipliers, equalityMultipliers, heldSides } = plain;
  return { d: unscaledStep(scaledD.slice(0, input.gradient.length), exponents), relaxation: 0, inequalityMultipliers, equalityMultipliers, heldSides };
}

/** The step solving the subproblem, relaxed when the linearised constraints are incompatible; the solve's error when even that fails. */
export function subproblemStep(input: SubproblemInput): Step | SpreadsheetError {
  const plain = plainStep(input);
  if (!isSpreadsheetErrorValue(plain)) return plain;
  const exponents = diagonalExponents(input.curvature);
  const relaxed = solvedFactored(scaledSubproblem(input, exponents), RELAXATION_WEIGHT);
  if (isSpreadsheetErrorValue(relaxed)) return relaxed;
  // Relaxed, δ's upper side and a relaxed row can both hold at δ = 1, and QUADPROG may keep the row, whose multiplier
  // then carries δ's own large curvature; the step's own stationarity gives the rows their weights instead.
  const n = input.gradient.length;
  const [d, relaxation] = [unscaledStep(relaxed.scaledD.slice(0, n), exponents), relaxed.scaledD[n] ?? 0];
  return { d, relaxation, ...multipliersAt(input, d, relaxation) };
}

/** The subproblem scipy's lsq solves for inconsistent rows: δ ∈ [0, 1] one more coordinate with its least-squares
 *  weight squared as its curvature, each violated inequality and each equality relaxed by δ times its value. */
export const augmentedInput = (input: SubproblemInput, weight: number): SubproblemInput => ({
  curvature: relaxedCurvature(input.curvature, weight * weight),
  gradient: [...input.gradient, 0],
  box: [...input.box, { lower: 0, upper: 1 }],
  inequalityValues: input.inequalityValues,
  inequalityGradients: input.inequalityGradients.map((row, at) => [...row, -Math.max(input.inequalityValues[at] ?? 0, 0)]),
  equalityValues: input.equalityValues,
  equalityGradients: input.equalityGradients.map((row, at) => [...row, -(input.equalityValues[at] ?? 0)]),
});

/** The same augmented subproblem over h = 1 − δ, so a missed row reads c·h + J·d with no c − c·δ to cancel: h's
 *  curvature is δ's, its gradient −weight² (½ρ²δ² less a constant), each missed row's value 0 with h's coefficient c. */
export const shareInput = (input: SubproblemInput, weight: number): SubproblemInput => ({
  curvature: relaxedCurvature(input.curvature, weight * weight),
  gradient: [...input.gradient, -(weight * weight)],
  box: [...input.box, { lower: 0, upper: 1 }],
  inequalityValues: input.inequalityValues.map((value) => Math.min(value, 0)),
  inequalityGradients: input.inequalityGradients.map((row, at) => [...row, Math.max(input.inequalityValues[at] ?? 0, 0)]),
  equalityValues: input.equalityValues.map(() => 0),
  equalityGradients: input.equalityGradients.map((row, at) => [...row, input.equalityValues[at] ?? 0]),
});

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
