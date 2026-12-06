/**
 * The calendar and clock parts of a serial, as YEAR, MONTH, DAY, HOUR, MINUTE and SECOND read them.
 * Pure: a serial in, its parts or #NUM! out.
 */

import { serialMoment } from "./serialCalendar";
import { isRenderableSerial } from "./textDateFormat";
import { NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

export interface SerialParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** The parts of `serial`, its time rounded to the second (so 23:59:59.9 is the next day's 0:00:00);
 *  #NUM! for a serial no date has: below 0, or past 9999-12-31 once rounded. */
export function partsOfSerial(serial: number): SerialParts | SpreadsheetError {
  if (!Number.isFinite(serial) || !isRenderableSerial(serial)) return NUM_ERROR;
  const { year, month, day, hour, minute, second } = serialMoment(serial);
  return { year, month, day, hour, minute, second };
}
