/**
 * DATE's month and day arguments as Excel 365 reads them, each already truncated to a whole number:
 * a month outside -32767 through 32766 is rejected (Excel answers #NUM!), and a day outside the
 * 16-bit range -32768 through 32767 is read as 32767 rather than wrapping, so `DATE(2025,1,32768)`
 * and `DATE(2025,1,-1000000)` are both `DATE(2025,1,32767)`.
 */

const LOWEST_MONTH = -32767;
const HIGHEST_MONTH = 32766;
const LOWEST_DAY = -32768;
const HIGHEST_DAY = 32767;
const DAY_OUT_OF_RANGE = HIGHEST_DAY;

const isWithin = (value: number, lowest: number, highest: number): boolean => value >= lowest && value <= highest;

/** The whole month DATE counts, or null when Excel rejects it. */
export function dateMonthArgument(month: number): number | null {
  const whole = Math.trunc(month);
  return isWithin(whole, LOWEST_MONTH, HIGHEST_MONTH) ? whole : null;
}

/** The whole day DATE counts. */
export function dateDayArgument(day: number): number {
  const whole = Math.trunc(day);
  return isWithin(whole, LOWEST_DAY, HIGHEST_DAY) ? whole : DAY_OUT_OF_RANGE;
}
