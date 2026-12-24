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
import { augmentedInput, plainStep, type Step, type SubproblemInput } from "./slsqp-subproblem-math";
import { rowOutOfReach, stepMissesLinearisation } from "./slsqp-unmet-math";

// δ's least-squares weight in scipy's augmented solve starts here and grows by a fixed factor on each retry; past the last
// retry scipy stops (status 4).
const AUGMENTED_WEIGHT = 100;
const AUGMENTED_GROWTH = 10;
const AUGMENTED_RETRIES = 5;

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
  if (!isSpreadsheetErrorValue(solved) && !lost) return settledStep(input, solved, weight);
  if (retries > 0) return augmentedStep(input, weight * AUGMENTED_GROWTH, retries - 1);
  return lost ? REFUSED : solved;
}

/** Every missed row wholly relaxed (δ = 1) where the face's own multipliers press δ onto its bound at least as hard as
 *  δ's curvature ρ² pulls it off; else the augmented solve's step where its clipped direction lowers every missed row's
 *  linearisation, δ then at least the share of each row's value that direction leaves; else the face again, with the
 *  augmented solve's multipliers. The face is formed without δ, so c − c·δ cannot round into its step. */
function settledStep(input: SubproblemInput, solved: Step, weight: number): Step | Refused {
  const n = input.gradient.length;
  const face = wholeRelaxation(input);
  if (face && relaxingForce(input, face) >= weight * weight) return face;
  const d = ontoMetRows(input, clippedStep(solved.d.slice(0, n), input.box));
  const progress = leastProgress(input, d);
  if (progress > 0 && keepsMetRows(input, d)) return { ...relaxedStep(solved, n, Math.max(Math.min(Math.max(solved.d[n] ?? 0, 0), 1), 1 - progress)), d };
  if (face === undefined) return REFUSED;
  return { ...face, inequalityMultipliers: solved.inequalityMultipliers, equalityMultipliers: solved.equalityMultipliers };
}

/** The least share of a missed row's value its linearisation sheds along d (1 − δ at most), read from J·d alone so
 *  progress below one rounding of the value still counts; a value within the rounding of its own J·d is no miss,
 *  though with none left nothing is shown to move. */
function leastProgress(input: SubproblemInput, d: number[]): number {
  const missed = [
    ...input.inequalityValues.flatMap((value, j) => (value > 0 ? [{ value, row: input.inequalityGradients[j] ?? [] }] : [])),
    ...input.equalityValues.flatMap((value, i) => (value !== 0 ? [{ value, row: input.equalityGradients[i] ?? [] }] : [])),
  ];
  const resolved = missed.filter(({ value, row }) => Math.abs(value) > roundingOf(row, d));
  return resolved.length === 0 ? 0 : resolved.reduce((least, { value, row }) => Math.min(least, -dotRow(row, d) / value), Infinity);
}

/** Whether d keeps every row the relaxation leaves whole (an inequality already met, an equality at 0) within the
 *  rounding of its own terms: the augmented solve must meet those exactly, so a miss there is its rounding. */
const keepsMetRows = (input: SubproblemInput, d: number[]): boolean =>
  input.inequalityValues.every(
    (value, j) =>
      value > 0 || value + dotRow(input.inequalityGradients[j], d) <= Math.abs(value) * Number.EPSILON + roundingOf(input.inequalityGradients[j] ?? [], d),
  ) &&
  input.equalityValues.every((value, i) => value !== 0 || Math.abs(dotRow(input.equalityGradients[i], d)) <= roundingOf(input.equalityGradients[i] ?? [], d));

/** d with the solve's residual on each row the relaxation leaves whole taken back onto that row, along the coordinates
 *  the box still lets move that way, so a solver's rounding there neither discards a real step nor lends a stuck one
 *  progress. */
const ontoMetRows = (input: SubproblemInput, d: number[]): number[] =>
  metRows(input).reduce((step, { value, row }) => ontoRow(value, row, step, input.box, d.length), d);

/** d moved back onto value + row·d ≤ 0 along its movable coordinates, again where a bound stops one, at most once per
 *  coordinate. */
function ontoRow(value: number, row: number[], d: number[], box: readonly VariableBound[], passes: number): number[] {
  const excess = value + dotRow(row, d);
  const movable = row.map((entry, k) => (canLower(entry, d[k] ?? 0, box[k]) ? entry : 0));
  const norm = dotRow(movable, movable);
  if (!(excess > 0) || norm === 0 || passes === 0) return d;
  return ontoRow(
    value,
    row,
    clippedStep(
      d.map((e, k) => e - (excess / norm) * (movable[k] ?? 0)),
      box,
    ),
    box,
    passes - 1,
  );
}

/** Whether moving coordinate e against a row's entry stays inside its side of the box. */
const canLower = (entry: number, e: number, side: VariableBound | undefined): boolean =>
  (entry > 0 && e > (side?.lower ?? -Infinity)) || (entry < 0 && e < (side?.upper ?? Infinity));

/** The rows the relaxation leaves whole, each as an inequality: a met one, and a zero equality from both sides. */
const metRows = (input: SubproblemInput): { value: number; row: number[] }[] => [
  ...input.inequalityValues.flatMap((value, j) => (value > 0 ? [] : [{ value, row: input.inequalityGradients[j] ?? [] }])),
  ...input.equalityValues.flatMap((value, i) => {
    const row = input.equalityGradients[i] ?? [];
    return value === 0
      ? [
          { value, row },
          { value, row: row.map((entry) => -entry) },
        ]
      : [];
  }),
];

/** A bound on the rounding of a row's J·d summed in order. */
const roundingOf = (row: number[], d: number[]): number => Number.EPSILON * d.length * dotRow(row.map(Math.abs), d.map(Math.abs));

const dotRow = (row: number[] | undefined, d: number[]): number => d.reduce((total, e, k) => total + e * (row?.[k] ?? 0), 0);

/** The step on the δ = 1 face: each missed row's value cancelled exactly, the other rows as they are. */
function wholeRelaxation(input: SubproblemInput): Step | undefined {
  const face = plainStep({
    ...input,
    inequalityValues: input.inequalityValues.map((value) => Math.min(value, 0)),
    equalityValues: input.equalityValues.map(() => 0),
  });
  return isSpreadsheetErrorValue(face) ? undefined : { ...face, relaxation: 1, inconsistent: true };
}

/** Σ λ·c over the missed rows: how hard the face's multipliers push δ toward 1. */
const relaxingForce = (input: SubproblemInput, face: Step): number =>
  input.inequalityValues.reduce((total, value, j) => total + Math.max(value, 0) * (face.inequalityMultipliers[j] ?? 0), 0) +
  input.equalityValues.reduce((total, value, i) => total + value * (face.equalityMultipliers[i] ?? 0), 0);

/** The augmented solve's step on the first n coordinates, δ its relaxation, with the solve's own multipliers, which
 *  carry δ's curvature onto a relaxed row as scipy's penalties take them. */
const relaxedStep = (solved: Step, n: number, relaxation: number): Step => ({
  d: solved.d.slice(0, n),
  relaxation,
  inequalityMultipliers: solved.inequalityMultipliers,
  equalityMultipliers: solved.equalityMultipliers,
  heldSides: solved.heldSides?.slice(0, n),
  inconsistent: true,
});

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
