// The serial number the engine stores for a calendar date.

import { dateToSerial } from "../../src/engine/date-utils.ts";

/** The serial of the date `year`-`month`-`day`, month counted from 1. */
export const serialOf = (year: number, month: number, day: number): number => dateToSerial(new Date(Date.UTC(year, month - 1, day)));
