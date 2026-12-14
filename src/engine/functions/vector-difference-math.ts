/**
 * The Jacobian of a vector function by differences within a box, to second order either way: central where both
 * sides have room for the step, else the three-point one-sided formula toward the room the box leaves. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import type { VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";
import type { Read } from "./table-args";

export type VectorValues = (x: number[]) => Read<number[]>;

export const DIFFERENCE_STEP = Math.cbrt(Number.EPSILON);

const finite = (values: Read<number[]>): Read<number[]> => (isSpreadsheetErrorValue(values) || values.every(Number.isFinite) ? values : NUM_ERROR);

/** The first error among `reads`, or each read's values. */
function readAll(reads: Read<number[]>[]): Read<number[][]> {
  const failed = reads.find(isSpreadsheetErrorValue);
  return failed ?? reads.filter((read): read is number[] => !isSpreadsheetErrorValue(read));
}

interface Sample {
  values: Read<number[]>;
  offset: number;
}

/** f with coordinate `index` moved by `offset`, the moved coordinate kept in its side (at + offset can round past a
 *  side the room was measured to), and the offset the move really made. */
function sampled(f: VectorValues, x: number[], index: number, offset: number, side: VariableBound): Sample {
  const at = x[index] ?? 0;
  const target = Math.min(Math.max(at + offset, side.lower), side.upper);
  const point = x.map((entry, position) => (position === index ? target : entry));
  return { values: finite(f(point)), offset: target - at };
}

/** (f(a) − f(b)) / (a − b) for two samples on either side. */
function centralDifference(ahead: Sample, behind: Sample, size: number): Read<number[]> {
  const both = readAll([ahead.values, behind.values]);
  if (isSpreadsheetErrorValue(both)) return both;
  const width = ahead.offset - behind.offset;
  if (!(width > 0)) return Array.from({ length: size }, () => 0);
  return (both[0] ?? []).map((entry, row) => (entry - (both[1]?.[row] ?? 0)) / width);
}

/** The derivative at 0 from f(0) and two samples on one side, to second order for any two offsets (the three-point
 *  formula, h₁ and 2h₁ being the usual case); one sample alone gives the first-order difference. */
function oneSidedDifference(value: number[], near: Sample, far: Sample): Read<number[]> {
  const both = readAll([near.values, far.values]);
  if (isSpreadsheetErrorValue(both)) return both;
  const [h1, h2] = [near.offset, far.offset];
  if (h1 === 0) return value.map(() => 0);
  const [nearValues, farValues] = [both[0] ?? [], both[1] ?? []];
  if (h2 === h1) return nearValues.map((entry, row) => (entry - (value[row] ?? 0)) / h1);
  // The weights sum to zero, so they act on differences from f(0): summing f's own large values would cancel into a slope.
  const [w1, w2] = [h2 / (h1 * (h2 - h1)), -h1 / (h2 * (h2 - h1))];
  return nearValues.map((entry, row) => w1 * (entry - (value[row] ?? 0)) + w2 * ((farValues[row] ?? 0) - (value[row] ?? 0)));
}

/** The central difference; where only one side reads (the other outside f's domain), the first-order difference
 *  toward the side that does, from the samples already taken: a further one could leave the domain or the budget. */
function centralOrOneSided(sample: (offset: number) => Sample, value: number[], central: number): Read<number[]> {
  const [ahead, behind] = [sample(central), sample(-central)];
  const reads = (side: Sample): boolean => !isSpreadsheetErrorValue(side.values);
  if (reads(ahead) === reads(behind)) return centralDifference(ahead, behind, value.length);
  const near = reads(ahead) ? ahead : behind;
  return oneSidedDifference(value, near, near);
}

/** f's partials along coordinate `index`: f's error at a step, or #NUM! for a value that is not finite. */
function column(f: VectorValues, x: number[], value: number[], index: number, side: VariableBound): Read<number[]> {
  const at = x[index] ?? 0;
  const [below, above] = [at - side.lower, side.upper - at];
  const standard = DIFFERENCE_STEP * Math.max(1, Math.abs(at));
  const [central, oneSided] = [Math.min(standard, below, above), Math.min(standard, Math.max(below, above) / 2)];
  const sample = (offset: number): Sample => sampled(f, x, index, offset, side);
  if (central > 0 && central >= oneSided) return centralOrOneSided(sample, value, central);
  if (!(oneSided > 0)) return value.map(() => 0);
  const h = above >= below ? oneSided : -oneSided;
  return nearOrBoth(value, sample(h), () => sample(2 * h));
}

/** The second-order one-sided difference; where the farther sample is outside f's domain, the first-order one from
 *  the near sample. */
function nearOrBoth(value: number[], near: Sample, far: () => Sample): Read<number[]> {
  if (isSpreadsheetErrorValue(near.values)) return near.values;
  const farther = far();
  return oneSidedDifference(value, near, isSpreadsheetErrorValue(farther.values) ? near : farther);
}

/** How far each central-difference partial of a scalar f can be from the true one by rounding alone: the sample
 *  x ± h rounds by a unit in x's last place, which the slope carries into f, and f itself rounds by `valueNoise`;
 *  both over the step. */
export function differenceError(x: number[], gradient: number[], valueNoise: number): number[] {
  return x.map((at, k) => {
    const rounding = Number.EPSILON * Math.abs(gradient[k] ?? 0) * Math.max(1, Math.abs(at)) + valueNoise;
    return rounding / (DIFFERENCE_STEP * Math.max(1, Math.abs(at)));
  });
}

/** ∂fᵢ/∂xₖ as rows i and columns k; f's error at a step, or #NUM! for a value there that is not finite. */
export function differencedJacobian(f: VectorValues, x: number[], value: number[], box: VariableBound[]): Read<Matrix> {
  const columns = readAll(x.map((_, index) => column(f, x, value, index, box[index] ?? { lower: -Infinity, upper: Infinity })));
  if (isSpreadsheetErrorValue(columns)) return columns;
  return value.map((_, row) => columns.map((entries) => entries[row] ?? 0));
}
