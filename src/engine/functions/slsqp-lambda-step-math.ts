/**
 * The subproblem step with a constraint LAMBDA, in the order of scipy's lsq and its retry (slsqp.c): a failure status
 * on the rows ends the search; the plain step stands where lsq finds the rows consistent; otherwise the augmented
 * step, δ's weight growing until lsq solves it. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { VariableBound } from "./linear-program-math";
import { isEqualitySingular, isEqualitySolveUnrepresentable, isInequalityReductionUnrepresentable } from "./slsqp-equality-rank-math";
import { freeCount, isDenominatorLost } from "./slsqp-least-distance-math";
import { isLeastSquaresSingular } from "./slsqp-least-squares-math";
import { augmentedInput, plainStep, shareInput, type HeldSide, type Step, type SubproblemInput } from "./slsqp-subproblem-math";
import { rowOutOfReach, stepMissesLinearisation } from "./slsqp-unmet-math";

// δ's least-squares weight in scipy's augmented solve starts here and grows by a fixed factor on each retry; past the last
// retry scipy stops (status 4).
const AUGMENTED_WEIGHT = 100;
const AUGMENTED_GROWTH = 10;
const AUGMENTED_RETRIES = 5;
// A forward difference's relative error, √ε: a row's move along d below this share of its terms rests on that error.
const DIFFERENCE_SHARE = 2 ** -26;

/** One of scipy's failure statuses: the search ends with #NUM!. */
export interface Refused {
  refused: SpreadsheetError;
}

const REFUSED: Refused = { refused: NUM_ERROR };

export const isRefused = (outcome: Step | SpreadsheetError | Refused): outcome is Refused => "refused" in outcome;

/** The step scipy's lsq takes with a constraint LAMBDA; the solve's error where B gives none (not scipy's: B's
 *  learned curvature has lost its definiteness). */
export function lambdaSubproblemStep(input: SubproblemInput): Step | SpreadsheetError | Refused {
  const step = unclampedStep(input);
  return isRefused(step) || isSpreadsheetErrorValue(step) ? step : { ...step, d: clippedStep(step.d, input.box) };
}

// lsq clamps whatever its solve returns into the bounds before slsqp reads the step.
function unclampedStep(input: SubproblemInput): Step | SpreadsheetError | Refused {
  if (isSquare(input)) return squareStep(input);
  if (failsStatus(input)) return REFUSED;
  return consistentStep(input) ?? augmentedStep(input, AUGMENTED_WEIGHT, AUGMENTED_RETRIES);
}

const isSquare = (input: SubproblemInput): boolean =>
  input.equalityGradients.length > 0 && freeCount(input.box, input.gradient.length) === input.equalityGradients.length;

const FREE: VariableBound = { lower: -Infinity, upper: Infinity };

/** With equalities as many as the free coordinates scipy's lsei solves them alone, skipping every inequality and
 *  bound, and lsq clips the step into the box; singular ones lsq reads as inconsistent (mode 6 with n == meq). */
function squareStep(input: SubproblemInput): Step | SpreadsheetError | Refused {
  if (isFreeEqualitySingular(input)) return augmentedStep(input, AUGMENTED_WEIGHT, AUGMENTED_RETRIES);
  if (isFreeEqualitySolveUnrepresentable(input)) return REFUSED;
  const box = input.box.map((side) => (isFixed(side) ? side : FREE));
  const solved = plainStep({ ...input, box, inequalityValues: [], inequalityGradients: [] });
  if (isSpreadsheetErrorValue(solved)) return solved;
  return { ...solved, inequalityMultipliers: input.inequalityValues.map(() => 0), heldSides: undefined };
}

const clippedStep = (d: number[], box: readonly VariableBound[]): number[] =>
  d.map((entry, k) => Math.min(Math.max(entry, box[k]?.lower ?? -Infinity), box[k]?.upper ?? Infinity));

/** The plain step where lsq finds the rows consistent: the box leaves each row within reach, the step meets each
 *  within its rounding, and the least-distance solve keeps its denominator (else lsq answers mode 4). */
function consistentStep(input: SubproblemInput): Step | undefined {
  if (rowOutOfReach(input, input.box)) return undefined;
  const plain = plainStep(input);
  if (isSpreadsheetErrorValue(plain) || stepMissesLinearisation(input, plain.d, input.box) || isDenominatorLost(input, plain)) return undefined;
  return plain;
}

/** scipy's augmented step at this weight, retried heavier while lsq loses it; its own failure status ends it. */
function augmentedStep(input: SubproblemInput, weight: number, retries: number): Step | SpreadsheetError | Refused {
  const augmented = augmentedInput(input, weight);
  if (failsStatus(augmented)) return REFUSED;
  const solved = plainStep(augmented);
  const lost = !isSpreadsheetErrorValue(solved) && isDenominatorLost(augmented, solved);
  if (!isSpreadsheetErrorValue(solved) && !lost) return settledStep(input, inShareCoordinate(input, solved, weight), weight);
  if (retries > 0) return augmentedStep(input, weight * AUGMENTED_GROWTH, retries - 1);
  return lost ? REFUSED : solved;
}

/** Where the solve holds δ's upper side with δ short of 1, c − c·δ has cancelled: the same solve over h = 1 − δ
 *  instead, mapped back, h's held side becoming δ's other one; the solve as it was where that one fails. */
function inShareCoordinate(input: SubproblemInput, solved: Step, weight: number): Step {
  const n = input.gradient.length;
  if (solved.heldSides?.[n] !== "upper" || (solved.d[n] ?? 1) >= 1) return solved;
  const shared = plainStep(shareInput(input, weight));
  if (isSpreadsheetErrorValue(shared)) return solved;
  const share = shared.d[n] ?? 0;
  return { ...shared, d: [...shared.d.slice(0, n), 1 - share], heldSides: shared.heldSides?.map((side, k) => (k === n ? otherSide(side) : side)) };
}

const otherSide = (side: HeldSide): HeldSide => (side === "upper" ? "lower" : side === "lower" ? "upper" : undefined);

/** Whether the linearised rows, without f, let a step move toward a missed row: the augmented solve over h = 1 − δ at
 *  scipy's starting weight with f's gradient left out, whose step lowers some missed row by more than its terms'
 *  differencing error (a move resting on that error, as between near-twin rows, shows nothing). */
export function rowsApproachable(input: SubproblemInput): boolean {
  const n = input.gradient.length;
  const solved = plainStep(shareInput({ ...input, gradient: input.gradient.map(() => 0) }, AUGMENTED_WEIGHT));
  if (isSpreadsheetErrorValue(solved) || !((solved.d[n] ?? 0) > 0)) return false;
  const d = solved.d.slice(0, n);
  return missedRows(input).some(({ value, row }) => -Math.sign(value) * dotRow(row, d) > DIFFERENCE_SHARE * dotRow(row.map(Math.abs), d.map(Math.abs)));
}

/** The augmented step as a plain solve with each missed row's value kept at a fixed share h = 1 − δ, formed without δ
 *  so the box, the rows it leaves whole and their coupling are the solver's to hold: h = 0 where the face's own
 *  multipliers press δ onto its bound at least as hard as δ's curvature ρ² pulls it off; else the share the augmented
 *  step clamped into the box itself sheds, read from J·d (near δ = 1 the solve's own 1 − δ is mostly rounding), where
 *  that solve succeeds and lowers every missed row's linearisation; else h = 0 with the augmented solve's multipliers. */
function settledStep(input: SubproblemInput, solved: Step, weight: number): Step | Refused {
  const face = stepAtShare(input, 0);
  if (face && relaxingForce(input, face) >= weight * weight) return face;
  const multipliers = { inequalityMultipliers: solved.inequalityMultipliers, equalityMultipliers: solved.equalityMultipliers };
  const interior = interiorStep(input, clippedStep(solved.d.slice(0, input.gradient.length), input.box));
  if (interior) return { ...interior, ...multipliers };
  return face === undefined ? REFUSED : { ...face, ...multipliers };
}

/** The plain step at the share the augmented step sheds, where it lowers every missed row's linearisation; δ is 1 less
 *  the least share it sheds. */
function interiorStep(input: SubproblemInput, augmentedD: number[]): Step | undefined {
  const shed = Math.min(leastProgress(input, augmentedD), 1);
  const atShare = shed > 0 ? stepAtShare(input, shed) : undefined;
  const progress = atShare === undefined ? 0 : leastProgress(input, atShare.d);
  const shedShare = Math.min(shed, progress);
  return atShare && progress > 0 ? { ...atShare, relaxation: 1 - shedShare, shedShare } : undefined;
}

/** The least share of a missed row's value its linearisation sheds along d (1 − δ at most), read from J·d alone so
 *  progress below one rounding of the value still counts; a value within the rounding of its own J·d is no miss,
 *  though with none left nothing is shown to move. */
function leastProgress(input: SubproblemInput, d: number[]): number {
  const resolved = missedRows(input).filter(({ value, row }) => Math.abs(value) > roundingOf(row, d));
  return resolved.length === 0 ? 0 : resolved.reduce((least, { value, row }) => Math.min(least, -dotRow(row, d) / value), Infinity);
}

/** The rows the point misses, each with its value and linearised gradient. */
const missedRows = (input: SubproblemInput): { value: number; row: number[] }[] => [
  ...input.inequalityValues.flatMap((value, j) => (value > 0 ? [{ value, row: input.inequalityGradients[j] ?? [] }] : [])),
  ...input.equalityValues.flatMap((value, i) => (value !== 0 ? [{ value, row: input.equalityGradients[i] ?? [] }] : [])),
];

/** A bound on the rounding of a row's J·d summed in order. */
const roundingOf = (row: number[], d: number[]): number => Number.EPSILON * d.length * dotRow(row.map(Math.abs), d.map(Math.abs));

const dotRow = (row: number[] | undefined, d: number[]): number => d.reduce((total, e, k) => total + e * (row?.[k] ?? 0), 0);

/** The plain step with each missed row's value kept at the given share, the other rows as they are. */
function stepAtShare(input: SubproblemInput, share: number): Step | undefined {
  const step = plainStep({
    ...input,
    inequalityValues: input.inequalityValues.map((value) => (value > 0 ? value * share : value)),
    equalityValues: input.equalityValues.map((value) => value * share),
  });
  return isSpreadsheetErrorValue(step) ? undefined : { ...step, relaxation: 1 - share, shedShare: share, inconsistent: true };
}

/** Σ λ·c over the missed rows: how hard the face's multipliers push δ toward 1. */
const relaxingForce = (input: SubproblemInput, face: Step): number =>
  input.inequalityValues.reduce((total, value, j) => total + Math.max(value, 0) * (face.inequalityMultipliers[j] ?? 0), 0) +
  input.equalityValues.reduce((total, value, i) => total + value * (face.equalityMultipliers[i] ?? 0), 0);

/** Whether scipy's lsq stops on these rows with a failure status other than inconsistency: equalities singular as it
 *  judges them (status 6), a reduction or solve that overflows, or a singular least-squares factor (status 5 or 7). */
const failsStatus = (input: SubproblemInput): boolean =>
  isFreeEqualitySingular(input) || isFreeReductionUnrepresentable(input) || isFreeEqualitySolveUnrepresentable(input) || isLeastSquaresSingular(input);

const isFixed = (side: VariableBound | undefined): boolean => (side?.lower ?? -Infinity) >= (side?.upper ?? Infinity);

/** A row's entries over the coordinates the box leaves free, as scipy drops fixed ones before SLSQP. */
const freeColumnsOf =
  (box: readonly VariableBound[]) =>
  (row: readonly number[]): number[] =>
    row.filter((_, k) => !isFixed(box[k]));

/** scipy's equality rank test over the free coordinates; none free is no test (scipy answers the one point without a
 *  subproblem). */
function isFreeEqualitySingular(input: SubproblemInput): boolean {
  if (input.equalityGradients.length === 0 || !input.box.some((side) => !isFixed(side))) return false;
  return isEqualitySingular(input.equalityGradients.map(freeColumnsOf(input.box)));
}

/** Whether scipy's equality reduction overflows on an inequality row over the free coordinates (lsei goes on with the
 *  overflowed rows to a failure, status 4 or 5), though both bounds on the row's value hold. */
const isFreeReductionUnrepresentable = (input: SubproblemInput): boolean =>
  isInequalityReductionUnrepresentable(input.equalityGradients.map(freeColumnsOf(input.box)), input.inequalityGradients.map(freeColumnsOf(input.box)));

/** Whether scipy's triangular solve for the equalities' part of the step overflows over the free coordinates. */
const isFreeEqualitySolveUnrepresentable = (input: SubproblemInput): boolean =>
  isEqualitySolveUnrepresentable(input.equalityGradients.map(freeColumnsOf(input.box)), input.equalityValues);
