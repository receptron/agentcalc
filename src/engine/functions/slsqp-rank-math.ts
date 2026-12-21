/**
 * The SLSQP subproblem's rank decision, as Kraft's least-squares solver makes one with a tolerance: which differenced
 * rows (a constraint LAMBDA's, linearised by forward differences) the subproblem leaves out. A differenced row may be
 * left out only where a measurement confirms it says nothing the rows kept before it do not:
 * - its value is implied by kept rows (equalities either way; inequalities and the box sides x rests on with weights
 *   ≥ 0) that its forward-difference gradient is a combination of, to within SUSPECT_SHARE, and g's own slope along
 *   the direction the row adds to them, measured by a central difference there, is zero to CONFIRM_SHARE; or
 * - its gradient is that small beside its value, and so is g's measured slope along it (NULL_SHARE).
 * A forward difference cannot tell a twin whose rounding differs from a row with a small slope of its own; the
 * measurement along that one direction can. Kept, a twin fixes a direction by its rounding alone and stops the step on
 * a false minimum. Exact rows (linear ones, the box) are always kept: QUADPROG judges their dependence itself.
 * Coordinates the box fixes are left out before rank is judged, since d cannot move them. Pure, given the measurement.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { boundedLeastSquares } from "./bounded-least-squares-math";
import type { VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";

// A forward difference's gradient is a combination of other rows to within this share of its length: a twin, or a
// row with a small slope of its own, which the measurement then tells apart.
export const SUSPECT_SHARE = 1e-4;
// g's measured slope along the direction a twin adds, against the larger of its row's length and its value: a central
// difference's rounding, with room to spare.
export const CONFIRM_SHARE = 1e-9;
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

export interface RankRows {
  inequalityGradients: Matrix;
  inequalityValues: number[];
  equalityGradients: Matrix;
  equalityValues: number[];
  /** How many rows of each kind, at the end, are differenced; the rest are exact. */
  differenced: { inequalities: number; equalities: number };
  /** The box shifted by x: d's own bounds. */
  box: VariableBound[];
  /** How far apart two values may be and still say the same, as the search judges a row met. */
  valueTolerance: number;
  /** The measurement; without it no differenced row is left out. */
  slopeAlong?: SlopeAlong;
}

/** For each row, whether the subproblem keeps it. */
export interface KeptRows {
  inequalities: boolean[];
  equalities: boolean[];
}

/** A row v + r·d ≤ 0 (or = 0) over the free coordinates. */
interface Row {
  gradient: number[];
  value: number;
  equality: boolean;
}

interface Candidate extends Row {
  index: number;
  differenced: boolean;
  keep: (kept: boolean) => void;
}

interface Judged {
  redundant: boolean;
  // Measured to add a direction of its own, so it may imply those after it.
  independent: boolean;
}

interface Context {
  rows: RankRows;
  free: number[];
  references: Row[];
}

const norm = (values: number[]): number => Math.sqrt(values.reduce((total, value) => total + value * value, 0));

/** The coordinates d can move: those whose box is not one point. */
const freeCoordinates = (box: VariableBound[]): number[] => box.flatMap((side, at) => (side.lower < side.upper ? [at] : []));

/** The box sides d rests on at 0, over the free coordinates: −dₖ + lower ≤ 0 and dₖ − upper ≤ 0. */
function activeSides(box: VariableBound[], free: number[], valueTolerance: number): Row[] {
  const unit = (at: number, sign: number): number[] => free.map((k) => (k === at ? sign : 0));
  return free.flatMap((at) => {
    const side = box[at] ?? { lower: -Infinity, upper: Infinity };
    const lower = side.lower >= -valueTolerance ? [{ gradient: unit(at, -1), value: side.lower, equality: false }] : [];
    const upper = side.upper <= valueTolerance ? [{ gradient: unit(at, 1), value: -side.upper, equality: false }] : [];
    return [...lower, ...upper];
  });
}

interface Fit {
  // The references the fit leans on, its weight on each nonzero.
  used: Row[];
  residual: number;
  implied: number;
  weighed: number;
}

/** The fit of `row` by the references (weights ≥ 0 on inequalities): what is left of it and the values it implies. */
function fitted(references: Row[], row: number[]): Fit {
  if (references.length === 0) return { used: [], residual: norm(row), implied: 0, weighed: 0 };
  const columns = row.map((_, k) => references.map((reference) => reference.gradient[k] ?? 0));
  const lower = references.map((reference) => (reference.equality ? -Infinity : 0));
  const fit = boundedLeastSquares(
    columns,
    row,
    lower,
    references.map(() => Infinity),
  );
  if (isSpreadsheetErrorValue(fit)) return { used: [], residual: Infinity, implied: 0, weighed: 0 };
  const used = references.filter((_, at) => fit.x[at] !== 0);
  const terms = fit.x.map((weight, at) => weight * (references[at]?.value ?? 0));
  return { used, residual: fit.residualNorm, implied: terms.reduce((a, b) => a + b, 0), weighed: terms.reduce((a, b) => a + Math.abs(b), 0) };
}

const dot = (a: number[], b: number[]): number => a.reduce((total, entry, k) => total + entry * (b[k] ?? 0), 0);

/** `vector` less its parts along the orthonormal `basis`, twice over so the rounding of the first pass goes too. */
function orthogonalised(vector: number[], basis: number[][]): number[] {
  const once = (v: number[]): number[] => basis.reduce((rest, unit) => rest.map((entry, k) => entry - dot(rest, unit) * (unit[k] ?? 0)), v);
  return once(once(vector));
}

/** An orthonormal basis of the span of `vectors`, by Gram–Schmidt; a vector inside the span so far adds nothing. */
const orthonormal = (vectors: number[][]): number[][] =>
  vectors.reduce<number[][]>((basis, vector) => {
    const rest = orthogonalised(vector, basis);
    const length = norm(rest);
    return length > CONFIRM_SHARE * norm(vector) ? [...basis, rest.map((entry) => entry / length)] : basis;
  }, []);

/** The direction the row adds to the references its fit leans on, exactly at right angles to them: along it the fit
 *  says nothing, so a twin's g is flat there. */
const addedDirection = (row: number[], fit: Fit): number[] => orthogonalised(row, orthonormal(fit.used.map((reference) => reference.gradient)));

/** g's measured slope along `free`-coordinate vector `along`, made a unit direction over every coordinate; 0 for a
 *  zero vector (the forward differences are exactly dependent). */
function measuredSlope(context: Context, candidate: Candidate, along: number[]): number | undefined {
  const length = norm(along);
  if (length === 0) return 0;
  const direction = context.rows.box.map(() => 0);
  context.free.forEach((k, at) => {
    direction[k] = (along[at] ?? 0) / length;
  });
  return context.rows.slopeAlong?.({ equality: candidate.equality, index: candidate.index }, direction);
}

const isSmall = (slope: number | undefined, level: number): boolean => slope !== undefined && Math.abs(slope) <= level;

/** Whether the fit's values imply the row's: equal for an equality, no looser for an inequality, within the search's
 *  tolerance and the weights' own uncertainty (the gradients' measured disagreement, or a difference's rounding). */
function isImplied(fit: Fit, candidate: Candidate, valueTolerance: number): boolean {
  const room = valueTolerance + (fit.residual / norm(candidate.gradient) + NULL_SHARE) * fit.weighed;
  const gap = candidate.value - fit.implied;
  return candidate.equality ? Math.abs(gap) <= room : gap <= room;
}

/** A differenced row judged against the references and, where it is suspect, the measurement. */
function judged(context: Context, candidate: Candidate): Judged {
  const length = norm(candidate.gradient);
  const value = Math.abs(candidate.value);
  if (length <= SUSPECT_SHARE * value && isSmall(measuredSlope(context, candidate, candidate.gradient), NULL_SHARE * value))
    return { redundant: true, independent: false };
  const fit = fitted(
    context.references.filter((reference) => reference.equality || !candidate.equality),
    candidate.gradient,
  );
  if (!(fit.residual <= SUSPECT_SHARE * length)) return { redundant: false, independent: true };
  if (!isImplied(fit, candidate, context.rows.valueTolerance)) return { redundant: false, independent: false };
  const slope = measuredSlope(context, candidate, addedDirection(candidate.gradient, fit));
  if (slope === undefined) return { redundant: false, independent: false };
  const redundant = Math.abs(slope) <= CONFIRM_SHARE * Math.max(length, value);
  return { redundant, independent: !redundant };
}

/** Whether an exact row adds a direction to the references: an equality any way, an inequality as a ray. */
const addsDirection = (references: Row[], row: Row): boolean => {
  const usable = references.map((reference) => (row.equality ? { ...reference, equality: true } : reference));
  return fitted(usable, row.gradient).residual > CONFIRM_SHARE * norm(row.gradient);
};

/** Each candidate in turn: an exact one is kept, a differenced one kept unless redundant; a kept one adding a
 *  direction becomes a reference for those after it. */
function decided(context: Context, candidates: Candidate[]): void {
  candidates.forEach((candidate) => {
    const verdict = candidate.differenced ? judged(context, candidate) : { redundant: false, independent: addsDirection(context.references, candidate) };
    candidate.keep(!verdict.redundant);
    if (verdict.independent) context.references.push(candidate);
  });
}

/** The rows of one kind as candidates over the free coordinates, the tightest inequalities first. */
function candidatesOf(gradients: Matrix, values: number[], differenced: number, equality: boolean, kept: boolean[], free: number[]): Candidate[] {
  const exactRows = gradients.length - differenced;
  const candidates = gradients.map((row, index) => ({
    gradient: free.map((k) => row[k] ?? 0),
    value: values[index] ?? 0,
    equality,
    index,
    differenced: index >= exactRows,
    keep: (isKept: boolean): void => {
      kept[index] = isKept;
    },
  }));
  return equality ? candidates : candidates.sort((a, b) => b.value - a.value);
}

/** Which rows the subproblem keeps: equalities judged first, exact before differenced, then the box sides x rests on
 *  as references, then inequalities, exact before differenced and each the tightest first. */
export function keptRows(rows: RankRows): KeptRows {
  const kept: KeptRows = { inequalities: rows.inequalityValues.map(() => true), equalities: rows.equalityValues.map(() => true) };
  const free = freeCoordinates(rows.box);
  const context: Context = { rows, free, references: [] };
  const equalities = candidatesOf(rows.equalityGradients, rows.equalityValues, rows.differenced.equalities, true, kept.equalities, free);
  const inequalities = candidatesOf(rows.inequalityGradients, rows.inequalityValues, rows.differenced.inequalities, false, kept.inequalities, free);
  decided(
    context,
    equalities.filter((candidate) => !candidate.differenced),
  );
  decided(
    context,
    equalities.filter((candidate) => candidate.differenced),
  );
  context.references.push(...activeSides(rows.box, free, rows.valueTolerance));
  decided(
    context,
    inequalities.filter((candidate) => !candidate.differenced),
  );
  decided(
    context,
    inequalities.filter((candidate) => candidate.differenced),
  );
  return kept;
}
