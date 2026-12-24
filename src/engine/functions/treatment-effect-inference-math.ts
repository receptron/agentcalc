/**
 * One row of TREATMENT.EFFECT's table from an estimate and its standard error held as scaled numbers: z, its two-sided
 * normal p and the 95% interval are formed before either is rounded into y's units, so that they keep their digits
 * where the estimate or error alone would be subnormal, and an interval end within the doubles is shown even when the
 * sum on the way to it would pass them.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { normalUpperQuantile, normalUpperTail } from "./distribution-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

const INTERVAL_TAIL = 0.025;

const valueOf = ({ mantissa, exponent }: ScaledNumber): number => timesPowerOfTwo(mantissa, exponent);
const orError = (value: number): CellValue => (Number.isFinite(value) ? value : NUM_ERROR);

/** z and p (both tails at once, so that a p near the smallest double rounds once), #NUM! for both when the error is 0. */
function tested(estimate: ScaledNumber, error: ScaledNumber): CellValue[] {
  if (error.mantissa === 0) return [NUM_ERROR, NUM_ERROR];
  const z = timesPowerOfTwo(estimate.mantissa / error.mantissa, estimate.exponent - error.exponent);
  return [z, normalUpperTail(Math.abs(z), 2)];
}

/** The interval's ends, each #NUM! past the largest double, in the units of the larger of estimate and error (a 0
 *  takes no part, so that it cannot round the other away). */
function interval(estimate: ScaledNumber, error: ScaledNumber): CellValue[] {
  const present = [estimate, error].filter((each) => each.mantissa !== 0).map((each) => each.exponent);
  const unit = present.length > 0 ? Math.max(...present) : 0;
  const centre = timesPowerOfTwo(estimate.mantissa, estimate.exponent - unit);
  const reach = normalUpperQuantile(INTERVAL_TAIL) * timesPowerOfTwo(error.mantissa, error.exponent - unit);
  return [centre - reach, centre + reach].map((end) => orError(timesPowerOfTwo(end, unit)));
}

/** The estimate, its error, z, p and the interval; #NUM! when the estimate or the error is not a finite double. */
export function scaledInference(estimate: ScaledNumber, error: ScaledNumber): CellValue[] | SpreadsheetError {
  const [value, spread] = [valueOf(estimate), valueOf(error)];
  if (!Number.isFinite(value) || !Number.isFinite(spread)) return NUM_ERROR;
  return [value, spread, ...tested(estimate, error), ...interval(estimate, error)];
}
