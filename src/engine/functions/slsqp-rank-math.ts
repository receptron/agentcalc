/**
 * The SLSQP subproblem's rank decision, as Kraft's least-squares solver makes one with a tolerance: which differenced
 * rows (a constraint LAMBDA's, linearised by differences) the subproblem leaves out. A differenced row may be left out
 * only where, to a difference's accuracy, it says nothing the rows kept before it do not: its gradient is noise beside
 * its value, or it is a combination of kept rows (equalities either way, inequalities and the box sides x rests on
 * with weights ≥ 0) whose values imply its own. Kept, such a row fixes a direction by its noise alone and stops the step
 * on a false minimum. Exact rows (linear ones, the box) are always kept: QUADPROG judges their dependence itself.
 * Coordinates the box fixes are left out before rank is judged, since d cannot move them. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { boundedLeastSquares } from "./bounded-least-squares-math";
import type { VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";

// A forward difference's error, against the larger of its row's length and its value: √ε's share, with room to spare.
export const DIFFERENCE_SHARE = 1e-7;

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
  differenced: boolean;
  keep: (kept: boolean) => void;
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

/** The fit of `row` by the references (weights ≥ 0 on inequalities): its residual and the values it implies. */
function fitted(references: Row[], row: number[]): { residual: number; implied: number; weighed: number } {
  if (references.length === 0) return { residual: norm(row), implied: 0, weighed: 0 };
  const columns = row.map((_, k) => references.map((reference) => reference.gradient[k] ?? 0));
  const lower = references.map((reference) => (reference.equality ? -Infinity : 0));
  const fit = boundedLeastSquares(
    columns,
    row,
    lower,
    references.map(() => Infinity),
  );
  if (isSpreadsheetErrorValue(fit)) return { residual: Infinity, implied: 0, weighed: 0 };
  const terms = fit.x.map((weight, at) => weight * (references[at]?.value ?? 0));
  return { residual: fit.residualNorm, implied: terms.reduce((a, b) => a + b, 0), weighed: terms.reduce((a, b) => a + Math.abs(b), 0) };
}

/** Whether a differenced row says nothing the references do not: noise beside its value, or implied by them. */
function isRedundant(references: Row[], row: Row, valueTolerance: number): { redundant: boolean; dependent: boolean } {
  const noise = DIFFERENCE_SHARE * Math.max(norm(row.gradient), Math.abs(row.value));
  if (norm(row.gradient) <= noise) return { redundant: true, dependent: true };
  const fit = fitted(
    references.filter((reference) => reference.equality || !row.equality),
    row.gradient,
  );
  const dependent = fit.residual <= noise;
  // The weights are known only to the difference's accuracy, and so is what they imply.
  const room = valueTolerance + DIFFERENCE_SHARE * fit.weighed;
  const gap = row.value - fit.implied;
  return { redundant: dependent && (row.equality ? Math.abs(gap) <= room : gap <= room), dependent };
}

/** Whether `row` adds a direction to the references, to a difference's accuracy. */
const addsDirection = (references: Row[], row: Row): boolean =>
  fitted(
    references.map((reference) => ({ ...reference, equality: true })),
    row.gradient,
  ).residual >
  DIFFERENCE_SHARE * norm(row.gradient);

/** Each candidate in turn: an exact one is kept, a differenced one kept unless redundant; a kept one adding a
 *  direction becomes a reference for those after it. */
function decided(candidates: Candidate[], references: Row[], valueTolerance: number): void {
  candidates.forEach((candidate) => {
    const judged = candidate.differenced ? isRedundant(references, candidate, valueTolerance) : { redundant: false, dependent: false };
    candidate.keep(!judged.redundant);
    if (!judged.redundant && (candidate.differenced ? !judged.dependent : addsDirection(references, candidate))) references.push(candidate);
  });
}

/** The rows of one kind as candidates over the free coordinates, the tightest inequalities first. */
function candidatesOf(gradients: Matrix, values: number[], differenced: number, equality: boolean, kept: boolean[], free: number[]): Candidate[] {
  const exactRows = gradients.length - differenced;
  const candidates = gradients.map((row, at) => ({
    gradient: free.map((k) => row[k] ?? 0),
    value: values[at] ?? 0,
    equality,
    differenced: at >= exactRows,
    keep: (isKept: boolean): void => {
      kept[at] = isKept;
    },
  }));
  return equality ? candidates : candidates.sort((a, b) => b.value - a.value);
}

/** Which rows the subproblem keeps: equalities judged first, exact before differenced, then the box sides x rests on
 *  as references, then inequalities, exact before differenced and each the tightest first. */
export function keptRows(rows: RankRows): KeptRows {
  const kept: KeptRows = { inequalities: rows.inequalityValues.map(() => true), equalities: rows.equalityValues.map(() => true) };
  const free = freeCoordinates(rows.box);
  const equalities = candidatesOf(rows.equalityGradients, rows.equalityValues, rows.differenced.equalities, true, kept.equalities, free);
  const inequalities = candidatesOf(rows.inequalityGradients, rows.inequalityValues, rows.differenced.inequalities, false, kept.inequalities, free);
  const references: Row[] = [];
  decided(
    equalities.filter((candidate) => !candidate.differenced),
    references,
    rows.valueTolerance,
  );
  decided(
    equalities.filter((candidate) => candidate.differenced),
    references,
    rows.valueTolerance,
  );
  references.push(...activeSides(rows.box, free, rows.valueTolerance));
  decided(
    inequalities.filter((candidate) => !candidate.differenced),
    references,
    rows.valueTolerance,
  );
  decided(
    inequalities.filter((candidate) => candidate.differenced),
    references,
    rows.valueTolerance,
  );
  return kept;
}
