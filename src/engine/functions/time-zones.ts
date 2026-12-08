/**
 * ISO.TODATE and TZ.CONVERT: an ISO 8601 timestamp as a date serial in UTC (isoTimestamp.ts), and a
 * date-time moved between IANA time zones with their daylight-saving rules (zoneConversion.ts,
 * zoneOffsets.ts). Neither is in Excel or Google Sheets; both answer a number shown as a date-time.
 */

import { functionRegistry, numberArgumentAt, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { LAST_SERIAL } from "../date-calendar";
import { isoTimestampSerial } from "../isoTimestamp";
import { convertedSerial, type OffsetAt } from "../zoneConversion";
import { zoneOffsetAt } from "../zoneOffsets";
import { textArgument } from "./date-text";

const CATEGORY = "Date & Time";

/** Whether a serial is a moment from serial 0 through the end of 9999-12-31. */
const isCalendarSerial = (serial: number): boolean => serial >= 0 && serial < LAST_SERIAL + 1;

const isoToDateHandler: FunctionHandler = (args, context) => {
  const text = textArgument(args, context, 0);
  if (isSpreadsheetErrorValue(text)) return text;
  const serial = isoTimestampSerial(text);
  if (serial === null) return VALUE_ERROR;
  return isCalendarSerial(serial) ? serial : NUM_ERROR;
};

/** The zone named at `index`, read through the time-zone database; a name it lacks is #VALUE!. */
function zoneAt(args: string[], context: FunctionContext, index: number): OffsetAt | SpreadsheetError {
  const name = textArgument(args, context, index);
  if (isSpreadsheetErrorValue(name)) return name;
  return zoneOffsetAt(name) ?? VALUE_ERROR;
}

const tzConvertHandler: FunctionHandler = (args, context) => {
  const serial = numberArgumentAt(context, args, 0);
  if (isSpreadsheetErrorValue(serial)) return serial;
  const [from, to] = [zoneAt(args, context, 1), zoneAt(args, context, 2)];
  if (isSpreadsheetErrorValue(from)) return from;
  if (isSpreadsheetErrorValue(to)) return to;
  const converted = convertedSerial(serial, from, to);
  return isCalendarSerial(serial) && isCalendarSerial(converted) ? converted : NUM_ERROR;
};

functionRegistry.register({
  name: "ISO.TODATE",
  handler: isoToDateHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Converts an ISO 8601 timestamp (2024-01-10T12:00:00Z, with Z or an offset such as +09:00) to its date serial in UTC",
  examples: ['ISO.TODATE("2024-03-10T12:00:00Z")', 'ISO.TODATE("2024-03-10T21:00:00+09:00")'],
  category: CATEGORY,
});

functionRegistry.register({
  name: "TZ.CONVERT",
  handler: tzConvertHandler,
  minArgs: 3,
  maxArgs: 3,
  description: "Converts a date-time from one IANA time zone to another, following daylight saving",
  examples: ['TZ.CONVERT(ISO.TODATE("2024-03-10T12:00:00Z"), "UTC", "America/New_York")', 'TZ.CONVERT(A2, "Asia/Tokyo", "Europe/London")'],
  category: CATEGORY,
});
