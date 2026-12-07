/**
 * Number Formatting Utilities
 *
 * Handles Excel-style format codes for currency, percentages, decimals, dates, etc.
 */

import { MONTH_NAMES_SHORT, MONTH_NAMES_FULL, DAY_NAMES_SHORT, DAY_NAMES_FULL } from "./date-utils";
import { serialMoment } from "./serialCalendar";
import { isRenderableSerial, parseDateFormat, parseDatePattern, renderDatePattern } from "./textDateFormat";
import { plainCode, sectionCondition, splitFormatSections, splitTextSection, withoutSilentBrackets } from "./formatSections";
import { formatWithPattern } from "./textFormat";
import { halfWidthFormatCode } from "./formatCodeWidth";
import { groupThousands } from "./digitGrouping";
import { withSystemDateTime } from "./systemDateTimeTag";

// Sections, colours, `_x`, `*x`, `[$…]`, quoted or escaped text: an Excel code
// the display reads as TEXT does. A plain one-section code keeps the display it always had, defaults included (`0%` is 50.00%).
const EXCEL_CODE_CHARS = /[;[\]_"\\@*]/;
// A placeholder right before `/`, or before a written numerator, makes a fraction code (`# ?/?`, `?/4`,
// `0 1/8`); a date's `/` follows a letter.
const FRACTION_CODE = /[#0?](?: +[1-9]\d*)?\/[#0?1-9]/;
const QUOTED_RUN = /"[^"]*"/g;
// What Excel shows for a number no date or time can show: below 0, or past 9999-12-31.
const NOT_A_DATE = "#####";
const OLDER_DATE_TEST = /[YMD]|MMM|DD|YYYY|h:mm|AM\/PM/i;

/** The first number section of `format` without its literal text: the `d` of `[Red]` or of a
 *  quoted word is no date part. */
const dateDecidingCode = (format: string): string => plainCode(splitTextSection(splitFormatSections(format)).numberSections[0] ?? "").replace(QUOTED_RUN, "");

/**
 * Check if a format code is for dates: one the Excel date reader accepts (a
 * time-only `ss` or `h A/P` included), or one the older test already counted.
 */
export function isDateFormat(format: string): boolean {
  const code = withSystemDateTime(format);
  return parseDateFormat(code, 1) !== null || OLDER_DATE_TEST.test(dateDecidingCode(code));
}

const hasConditions = (format: string): boolean => splitFormatSections(format).some((section) => sectionCondition(section) !== undefined);

/** `value` under an Excel code (see EXCEL_CODE_CHARS) as TEXT writes it; null for a plain code, or
 *  one TEXT's reader declines (a condition, a fraction), which keeps the display's own reading. */
function excelCodeDisplay(value: number, format: string): string | null {
  if (!EXCEL_CODE_CHARS.test(format) && !FRACTION_CODE.test(format)) return null;
  const date = parseDateFormat(format, value);
  if (!date) return formatWithPattern(value, format);
  return isRenderableSerial(date.serial, date.tokens) ? renderDatePattern(date.serial, date.tokens, date.numerals, date.names) : NOT_A_DATE;
}

/**
 * Format a number as a date according to Excel format code
 *
 * Supported formats:
 * - MM/DD/YYYY, M/D/YYYY
 * - DD/MM/YYYY, D/M/YYYY
 * - YYYY-MM-DD
 * - DD-MMM-YYYY, D-MMM-YYYY
 * - MMM D, YYYY, MMMM D, YYYY
 * - h:mm AM/PM, HH:mm:ss
 *
 * @param serial - Excel serial number
 * @param format - Date format code
 * @returns Formatted date string
 */
// Every token, longest-first within each family so `MMMM` wins over `MMM` and
// `MM`. Matched in ONE pass: a sequence of `replace` calls re-scans its own
// output, so an inserted "March" had its `M` rewritten by the later month-number
// step and "AM/PM" was destroyed before the meridiem branch could see it.
const DATE_TOKEN_RE = /YYYY|YY|MMMM|MMM|MM|M|dddd|ddd|DD|D|AM\/PM|am\/pm|HH|H|hh|h|mm|ss/g;

function formatDate(serial: number, format: string): string {
  const moment = serialMoment(serial);

  const { year, day, weekday: dayOfWeek } = moment;
  const month = moment.month - 1;
  const { hour: hours, minute: minutes, second: seconds } = moment;

  // `h` means the 12-hour clock only when the format also asks for a meridiem;
  // decided from the ORIGINAL format, before any substitution.
  const uses12Hour = /AM\/PM|am\/pm/.test(format);
  const hours12 = hours % 12 || 12; // 0 becomes 12
  const isPM = hours >= 12;

  const replacements: Record<string, string> = {
    YYYY: year.toString(),
    YY: (year % 100).toString().padStart(2, "0"),
    MMMM: MONTH_NAMES_FULL[month] ?? MONTH_NAMES_FULL[0],
    MMM: MONTH_NAMES_SHORT[month] ?? MONTH_NAMES_SHORT[0],
    MM: (month + 1).toString().padStart(2, "0"),
    M: (month + 1).toString(),
    dddd: DAY_NAMES_FULL[dayOfWeek] ?? DAY_NAMES_FULL[0],
    ddd: DAY_NAMES_SHORT[dayOfWeek] ?? DAY_NAMES_SHORT[0],
    DD: day.toString().padStart(2, "0"),
    D: day.toString(),
    "AM/PM": isPM ? "PM" : "AM",
    "am/pm": isPM ? "pm" : "am",
    HH: hours.toString().padStart(2, "0"),
    H: hours.toString(),
    hh: (uses12Hour ? hours12 : hours).toString().padStart(2, "0"),
    h: (uses12Hour ? hours12 : hours).toString(),
    mm: minutes.toString().padStart(2, "0"),
    ss: seconds.toString().padStart(2, "0"),
  };

  return format.replace(DATE_TOKEN_RE, (token) => replacements[token] ?? token);
}

/** A date code read the way Excel reads it (any letter case, `m` as minutes beside
 *  an hour or a second), as TEXT does. A code that reader declines (a condition, one
 *  carrying `0` or `#`) keeps the case-sensitive reading it always displayed with. */
function formatExcelDate(serial: number, format: string): string {
  const tokens = parseDatePattern(format);
  if (!tokens) return formatDate(serial, format);
  return isRenderableSerial(serial, tokens) ? renderDatePattern(serial, tokens) : NOT_A_DATE;
}

/** Group the integer part of a formatted number ("1234567.89" → "1,234,567.89"),
 *  leaving any fractional part after the decimal point untouched. */
export const addThousandSeparators = (formatted: string): string => {
  const [whole, ...fraction] = formatted.split(".");
  if (whole === undefined) return formatted;
  return [groupThousands(whole), ...fraction].join(".");
};

/**
 * Format a number according to Excel format code
 *
 * Supported formats:
 * - Currency: $#,##0.00, $#,##0
 * - Percentage: 0.00%, 0.0%
 * - Integer with commas: #,##0
 * - Decimal: 0.00, 0.000
 * - Dates: MM/DD/YYYY, DD-MMM-YYYY, etc.
 *
 * @param value - The numeric value to format
 * @param writtenFormat - The Excel format code, as written
 * @returns Formatted string representation
 */
export function formatNumber(value: number, writtenFormat: string): string {
  if (!writtenFormat) return value.toString();
  const format = withSystemDateTime(halfWidthFormatCode(writtenFormat));

  try {
    const excelCode = excelCodeDisplay(value, format);
    if (excelCode !== null) return excelCode;
    // A code with conditions that takes no section for this number shows it as General, as TEXT does.
    if (hasConditions(format)) return value.toString();
    return ownReading(value, withoutSilentBrackets(format));
  } catch (error) {
    console.error("Format error:", error);
    return value.toString();
  }
}

/** The display's own reading of a code: a few fixed shapes, each with its own defaults. */
function ownReading(value: number, format: string): string {
  // Check if it's a date format
  if (isDateFormat(format)) {
    return formatExcelDate(value, format);
  }

  // Handle currency formats
  if (format.includes("$")) {
    const decimals = (format.match(/\.0+/) || [""])[0].length - 1;
    const magnitude = Math.abs(value).toFixed(decimals >= 0 ? decimals : 0);
    const grouped = format.includes(",") ? addThousandSeparators(magnitude) : magnitude;
    const withSymbol = "$" + grouped;
    return value < 0 ? "-" + withSymbol : withSymbol;
  }

  // Handle percentage
  if (format.includes("%")) {
    const decimals = (format.match(/\.0+/) || [""])[0].length - 1;
    return (value * 100).toFixed(decimals >= 0 ? decimals : 2) + "%";
  }

  // Handle comma separator
  if (format.includes(",")) {
    const decimals = (format.match(/\.0+/) || [""])[0].length - 1;
    const grouped = addThousandSeparators(Math.abs(value).toFixed(decimals >= 0 ? decimals : 0));
    return value < 0 ? "-" + grouped : grouped;
  }

  // Handle decimal places
  const decimals = (format.match(/\.0+/) || [""])[0].length - 1;
  if (decimals >= 0) {
    return value.toFixed(decimals);
  }

  return value.toString();
}
