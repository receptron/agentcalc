/**
 * A statistic whose squared deviations leave the double range is worked on its values shifted by a power of two to
 * unit scale: the shift is exact, so a ratio of spreads, or of a mean and a spread, is the same there, and a spread
 * is shifted back by the same power. Pure.
 */

import { scaleExponent } from "./equilibration";
import { plainSumHolds } from "./rangeSafeSpread";
import { timesPowerOfTwo } from "./scaledNumber";

const isConstant = (values: readonly number[]): boolean => values.every((value) => value === values[0]);

/** The values times 2^−exponent, by default the power that brings the largest magnitude into [1, 2). */
export const atUnitScale = (values: readonly number[], exponent: number = scaleExponent(values)): number[] =>
  values.map((value) => timesPowerOfTwo(value, -exponent));

/** Whether the squared deviations `plainSum` of finite values summed in doubles left the range: past the largest
 *  double, or among the subnormals where they lose their bits. A constant's 0 is exact. */
export const squaresLeaveRange = (values: readonly number[], plainSum: number): boolean =>
  values.every(Number.isFinite) && !plainSumHolds(plainSum, values.length) && !(plainSum === 0 && isConstant(values));

/** Whether they left it on the small side only. */
export const squaresFallAmongSubnormals = (values: readonly number[], plainSum: number): boolean =>
  squaresLeaveRange(values, plainSum) && plainSum <= Number.MAX_VALUE;
