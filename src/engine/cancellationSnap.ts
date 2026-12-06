/**
 * Excel's cancellation snap in SUM-style sums: the final addition answers 0 when its result is smaller
 * than 8 ulps of its left operand (formulon `cancellation_snap_rule`: `SUM(1.3,1E16,-1E16)` is 0,
 * `SUM(2^53,8*2,-(2^53))` keeps its 16). Only the final addition snaps; every earlier one is plain. Pure.
 */

const SNAP_ULPS = 8;
const MANTISSA_BITS = 52;
const EXPONENT_BIAS = 1023;
const EXPONENT_MASK = 0x7ff;
const EXPONENT_SHIFT = 4;
const FLOAT64_BYTES = 8;
const RESIDUE_BITS = 4;
const SMALLEST_NORMAL = 2 ** -1022;
const SUBNORMAL_LIFT = 2 ** 64;

const bitView = new DataView(new ArrayBuffer(FLOAT64_BYTES));

/** The binary exponent of `value`'s binade (finite); subnormals and 0 share the smallest normal one. */
function binaryExponent(value: number): number {
  bitView.setFloat64(0, value);
  const biased = (bitView.getUint16(0) >> EXPONENT_SHIFT) & EXPONENT_MASK;
  return Math.max(biased, 1) - EXPONENT_BIAS;
}

/** The gap between `value` and the next double away from 0 in its binade (finite). */
const unitInLastPlace = (value: number): number => 2 ** (binaryExponent(value) - MANTISSA_BITS);

/** `result`, an addition with `left` as its left operand, or 0 when it cancelled to under 8 ulps of a finite, non-zero `left`. */
export function cancellationSnapped(left: number, result: number): number {
  if (left === 0 || !Number.isFinite(left) || !Number.isFinite(result)) return result;
  return Math.abs(result) < SNAP_ULPS * unitInLastPlace(left) ? 0 : result;
}

/** `left + right`, or 0 when it cancels to under 8 ulps of a finite, non-zero `left`. */
export const snappedAddition = (left: number, right: number): number => cancellationSnapped(left, left + right);

/** Whether `result` could be one `cancellationSnapped` turns to 0: a cancellation that close is exact
 *  (Sterbenz), a multiple of half the left operand's ulp under 16 of them, so it has at most 4 significant bits. */
export function mayBeCancelled(result: number): boolean {
  if (result === 0 || !Number.isFinite(result)) return false;
  const magnitude = Math.abs(result);
  const normal = magnitude < SMALLEST_NORMAL ? magnitude * SUBNORMAL_LIFT : magnitude;
  return Number.isInteger(normal / 2 ** (binaryExponent(normal) - (RESIDUE_BITS - 1)));
}

/** The values added left to right from 0, the final addition snapped. */
export function snappedSum(values: readonly number[]): number {
  const last = values.at(-1);
  if (last === undefined) return 0;
  const partial = values.slice(0, -1).reduce((sum, value) => sum + value, 0);
  return snappedAddition(partial, last);
}
