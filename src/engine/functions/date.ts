/**
 * Date and Time Functions
 * Excel stores dates as sequential serial numbers so they can be used in calculations.
 * Serials follow Excel's 1900 date system: 1900-01-01 is serial 1 and 60 is its 1900-02-29 (see serialCalendar.ts).
 */

import { functionRegistry, requiredArg, toString, type FunctionContext, type FunctionHandler } from "../registry";
import { dateTimeArgument } from "../numericCoercion";
import { readingNow } from "../timeText";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { computeDatedif } from "../datedif";
import { dateToSerial } from "../date-utils";
import { partsOfSerial, type SerialParts } from "../serialParts";
import { dateSerialOf, timeFractionOf } from "../dateTimeParts";
import { numericHandler } from "./distribution-args";
import { snappedToWhole } from "../digitCount";

const nowHandler: FunctionHandler = () => {
  // Return current date and time as serial number
  // We need to adjust for timezone offset because Excel dates are "local" usually
  // But for simplicity we'll use local time converted to serial
  const now = new Date();
  // Create a UTC date that matches the local time components
  const localAsUtc = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()));
  return dateToSerial(localAsUtc);
};

const todayHandler: FunctionHandler = () => {
  const now = new Date();
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  return dateToSerial(today);
};

// Each part is snapped to a whole number it lies near before it is truncated, as Excel reads it:
// `TIME(0,59.9999999,0)` is one hour.
const dateHandler = numericHandler(3, (parts) => {
  const [year = 0, month = 0, day = 0] = parts.map(snappedToWhole);
  return dateSerialOf(year, month, day);
});

const timeHandler = numericHandler(3, (parts) => {
  const [hour = 0, minute = 0, second = 0] = parts.map(snappedToWhole);
  return timeFractionOf(hour, minute, second);
});

// A date argument is read as Excel reads it: a date written as text (`2025-01`) is that date, and
// other text is #VALUE!, not serial 0.
const serialArg = (args: string[], context: FunctionContext, index: number): number | SpreadsheetError =>
  dateTimeArgument(context.evaluateFormula(requiredArg(context, args, index)), readingNow(context.preferDDMMYYYY));

/** A handler answering one part of its argument's serial (see `partsOfSerial`). */
const partOf =
  (part: keyof SerialParts): FunctionHandler =>
  (args, context) => {
    const serial = serialArg(args, context, 0);
    if (isSpreadsheetErrorValue(serial)) return serial;
    const parts = partsOfSerial(serial);
    return isSpreadsheetErrorValue(parts) ? parts : parts[part];
  };

const yearHandler = partOf("year");
const monthHandler = partOf("month");
const dayHandler = partOf("day");
const hourHandler = partOf("hour");
const minuteHandler = partOf("minute");
const secondHandler = partOf("second");

const datedifHandler: FunctionHandler = (args, context) => {
  const startSerial = serialArg(args, context, 0);
  if (isSpreadsheetErrorValue(startSerial)) return startSerial;
  const endSerial = serialArg(args, context, 1);
  if (isSpreadsheetErrorValue(endSerial)) return endSerial;
  const unit = context.evaluateFormula(requiredArg(context, args, 2));
  return isSpreadsheetErrorValue(unit) ? unit : computeDatedif(startSerial, endSerial, toString(unit));
};

// Register functions
functionRegistry.register({
  name: "NOW",
  handler: nowHandler,
  minArgs: 0,
  maxArgs: 0,
  description: "Returns the serial number of the current date and time",
  examples: ["NOW()"],
  category: "Date & Time",
});

functionRegistry.register({
  name: "TODAY",
  handler: todayHandler,
  minArgs: 0,
  maxArgs: 0,
  description: "Returns the serial number of today's date",
  examples: ["TODAY()"],
  category: "Date & Time",
});

functionRegistry.register({
  name: "DATE",
  handler: dateHandler,
  minArgs: 3,
  maxArgs: 3,
  description: "Returns the serial number that represents a particular date",
  examples: ["DATE(2023, 11, 25)"],
  category: "Date & Time",
});

functionRegistry.register({
  name: "TIME",
  handler: timeHandler,
  minArgs: 3,
  maxArgs: 3,
  description: "Returns the serial number of a particular time",
  examples: ["TIME(14, 30, 0)"],
  category: "Date & Time",
});

functionRegistry.register({
  name: "YEAR",
  handler: yearHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Converts a serial number to a year",
  examples: ["YEAR(TODAY())", "YEAR(A1)"],
  category: "Date & Time",
});

functionRegistry.register({
  name: "MONTH",
  handler: monthHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Converts a serial number to a month",
  examples: ["MONTH(TODAY())", "MONTH(A1)"],
  category: "Date & Time",
});

functionRegistry.register({
  name: "DAY",
  handler: dayHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Converts a serial number to a day of the month",
  examples: ["DAY(TODAY())", "DAY(A1)"],
  category: "Date & Time",
});

functionRegistry.register({
  name: "HOUR",
  handler: hourHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Converts a serial number to an hour",
  examples: ["HOUR(NOW())", "HOUR(A1)"],
  category: "Date & Time",
});

functionRegistry.register({
  name: "MINUTE",
  handler: minuteHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Converts a serial number to a minute",
  examples: ["MINUTE(NOW())", "MINUTE(A1)"],
  category: "Date & Time",
});

functionRegistry.register({
  name: "SECOND",
  handler: secondHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Converts a serial number to a second",
  examples: ["SECOND(NOW())", "SECOND(A1)"],
  category: "Date & Time",
});

functionRegistry.register({
  name: "DATEDIF",
  handler: datedifHandler,
  minArgs: 3,
  maxArgs: 3,
  description: "Calculates the number of days, months, or years between two dates",
  examples: ['DATEDIF(A1, B1, "Y")', 'DATEDIF(DATE(2020,1,1), TODAY(), "D")'],
  category: "Date & Time",
});
