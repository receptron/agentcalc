// The clock Excel's recorded answers were taken under, for suites whose formulas read TODAY() or NOW(), or read a date
// written without a year, and so answer by the date they run on.

import { after, before, mock } from "node:test";

/** The year the formulon golden files were recorded in. */
export const RECORDING_YEAR = 2026;
const MID_YEAR_MONTH_INDEX = 6;
const NOON_HOUR = 12;

/** A moment inside the recording year: mid-year at noon, so no time zone carries it into another year. */
export const RECORDING_MOMENT = new Date(RECORDING_YEAR, MID_YEAR_MONTH_INDEX, 1, NOON_HOUR);

/** Pins `new Date()` and `Date.now()` to the recording moment for the enclosing suite, and lets go after it. */
export function pinRecordingClock(): void {
  before(() => mock.timers.enable({ apis: ["Date"], now: RECORDING_MOMENT }));
  after(() => mock.timers.reset());
}
