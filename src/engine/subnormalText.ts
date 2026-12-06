/**
 * How Excel's number formats (TEXT, and the cell display that reads a code the same way) see a
 * subnormal number, one below the smallest normal double (formulon `subnormal_text_render`, Mac and
 * Windows alike): a positive one below 2^-1026 is 0, so it takes the zero section and `0.00E+00`;
 * 2^-1026 itself and every negative one are not, yet they have no digits to write: `0.00E-01`,
 * `-0.00E-01`, `-0    ` under `# ?/?`, `0.000`. Pure.
 */

import { SMALLEST_NORMAL } from "./decimalText";

/** The positive numbers below this are 0 to a number format. */
const FORMAT_ZERO_BELOW = 2 ** -1026;

/** `value` as a number format reads it: a positive one below 2^-1026 is 0. */
export const formatReadValue = (value: number): number => (value > 0 && value < FORMAT_ZERO_BELOW ? 0 : value);

/** Whether a number format writes no digits of `magnitude` (not negative): it is subnormal, and not 0. */
export const writesNoDigits = (magnitude: number): boolean => magnitude > 0 && magnitude < SMALLEST_NORMAL;
