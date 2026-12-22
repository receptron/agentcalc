/**
 * QUADPROG's starting point: a point meeting every row and box, or #N/A when there is none. Found by the active-set
 * search itself on the feasibility program "minimise t over (x, t) with each row's excess at most t, x in its boxes,
 * t ≥ 0", from x clipped into its boxes. Each row is first scaled by a power of two (exactly) to a largest coefficient
 * in [1, 2) (unitScaled), so a row of tiny coefficients counts as much as any other. The answer is then checked against every row in
 * its own terms. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { activeSetSearch, constraintNoise, type Constraint, type Point } from "./active-set-math";
import { correctedPoint } from "./feasibility-correction-math";
import { dot } from "./linear-algebra-math";
import type { VariableBound } from "./linear-program-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";
import { ROUNDING_SHARE, unitVector } from "./quadratic-step-math";

/** The row with its normal and rhs shifted by one power of two to a largest coefficient in [1, 2): the same constraint,
 *  whose products neither overflow nor underflow where x does not. A row of zeros is kept. */
export function unitScaled(constraint: Constraint): Constraint {
  const exponent = -scaleExponent(constraint.normal);
  return {
    ...constraint,
    normal: constraint.normal.map((value) => timesPowerOfTwo(value, exponent)),
    rhs: timesPowerOfTwo(constraint.rhs, exponent),
  };
}

/** Whether unitScaled loses nothing on this row: each scaled entry shifted back is the entry itself. */
export function scalesLosslessly(constraint: Constraint): boolean {
  const exponent = -scaleExponent(constraint.normal);
  const back = (value: number): boolean => timesPowerOfTwo(timesPowerOfTwo(value, exponent), -exponent) === value;
  return [...constraint.normal, constraint.rhs].every(back);
}

/** A row, scaled, with t subtracted: normal·x − t ≤ rhs; an equality gives the row and its negation. */
function relaxedRows(constraint: Constraint): Constraint[] {
  const scaled = unitScaled(constraint);
  const relaxed = (sign: number): Constraint => ({
    normal: [...scaled.normal.map((value) => sign * value), -1],
    rhs: sign * scaled.rhs,
    equality: false,
  });
  return constraint.equality ? [relaxed(1), relaxed(-1)] : [relaxed(1)];
}

/** A box row over (x, t): the same row with t's coefficient 0. */
const boxRow = (constraint: Constraint): Constraint => ({ ...constraint, normal: [...constraint.normal, 0] });

/** x clipped into its boxes from 0 (exact), and t the largest scaled excess there (0 when x already meets every row). */
function relaxedStart(rows: readonly Constraint[], bounds: readonly VariableBound[]): Point {
  const x = bounds.map((bound) => Math.min(bound.upper, Math.max(bound.lower, 0)));
  const excess = rows.map((row) => dot(row.normal, [...x, 0]) - row.rhs);
  const t = excess.reduce((largest, value) => Math.max(largest, value), 0);
  return { x: [...x, t], drift: [...x.map(() => 0), ROUNDING_SHARE * t] };
}

/** Whether the point meets the row within the rounding of the row's own terms and the point's drift. */
function meets(constraint: Constraint, point: Point): boolean {
  const excess = dot(constraint.normal, point.x) - constraint.rhs;
  const allowed = constraintNoise(constraint, point);
  return constraint.equality ? Math.abs(excess) <= allowed : excess <= allowed;
}

/** Whether the point meets every row within its own allowance. */
export const meetsEveryRow = (rows: readonly Constraint[], point: Point): boolean => rows.every((row) => meets(row, point));

/** The point's correction that meets every row: zeroing every held row, else only those past their rounding (a row of
 *  small figures beside one that holds the miss within its rounding); undefined when neither does. */
function meetingCorrection(rows: readonly Constraint[], bounds: readonly VariableBound[], point: Point): Point | undefined {
  const everyHeldRow = correctedPoint(rows, bounds, point);
  if (meetsEveryRow(rows, everyHeldRow)) return everyHeldRow;
  const pastRounding = correctedPoint(rows, bounds, point, "rows past their rounding");
  return meetsEveryRow(rows, pastRounding) ? pastRounding : undefined;
}

/** The point if it meets every row within its own allowance; else its correction, if that does; else the point. */
export function onEveryRow(rows: readonly Constraint[], bounds: readonly VariableBound[], point: Point): Point {
  if (meetsEveryRow(rows, point)) return point;
  return meetingCorrection(rows, bounds, point) ?? point;
}

/** A point meeting every row (the non-box constraints) and box: #N/A when there is none, #NUM! past the move budget. */
export function feasibleStart(rows: readonly Constraint[], boxes: readonly Constraint[], bounds: readonly VariableBound[]): Point | SpreadsheetError {
  if (bounds.some((bound) => !(bound.lower <= bound.upper))) return NA_ERROR;
  const n = bounds.length;
  const relaxed = rows.flatMap(relaxedRows);
  const tFloor: Constraint = { normal: unitVector(n + 1, n, -1), rhs: 0, equality: false, bound: { variable: n, value: 0 } };
  const constraints = [...boxes.map(boxRow), tFloor, ...relaxed];
  const zero = Array.from({ length: n + 1 }, () => 0);
  const problem = { q: zero.map(() => [...zero]), scale: 0, c: unitVector(n + 1, n), constraints };
  const found = activeSetSearch(problem, relaxedStart(relaxed, bounds));
  if (found === "unbounded") return NUM_ERROR;
  if (isSpreadsheetErrorValue(found)) return found;
  const x = found.x.slice(0, n).map((value, at) => Math.min(bounds[at]?.upper ?? Infinity, Math.max(bounds[at]?.lower ?? -Infinity, value)));
  const point = { x, drift: found.drift.slice(0, n) };
  const corrected = meetingCorrection(rows, bounds, point);
  if (corrected !== undefined) return corrected;
  return rows.every((row) => meets(row, point)) ? point : NA_ERROR;
}
