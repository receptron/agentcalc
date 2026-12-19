/**
 * A standardised quantile kept inside its family's support. Pure.
 */

/** `y` moved into [lower, upper]: a quantile computed to the last place can round past an end of the support, and a
 *  large scale turns that last place into a large miss. The exact quantile is inside, so this never moves further from it;
 *  NaN stays NaN. */
export const intoSupport = (y: number, lower: number, upper: number): number => {
  if (y < lower) return lower;
  return y > upper ? upper : y;
};
