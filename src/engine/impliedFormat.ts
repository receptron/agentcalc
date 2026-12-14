/**
 * The number format a formula carries from the function it starts with, as Google Sheets' TO_DOLLARS,
 * TO_PERCENT, TO_DATE and EPOCHTODATE apply one ("equivalent to Format > Number > Currency"). Shown
 * where the cell has no format of its own.
 */

import { leadingCall, startsWithDateFunction } from "./dateDisplay";

// Google's Format > Number presets: Currency, Percent, and Date time as EPOCHTODATE's page shows it.
const CURRENCY_FORMAT = "$#,##0.00";
const PERCENT_FORMAT = "0.00%";
const DATE_TIME_FORMAT = "M/D/YYYY H:MM:SS";
// ISO.TODATE and TZ.CONVERT read and write ISO 8601, so their date-time shows in its order.
const ISO_DATE_TIME_FORMAT = "YYYY-MM-DD HH:MM:SS";

/** The format a date shows in where its cell has no format of its own. */
export const dateFormat = (preferDDMMYYYY: boolean): string => (preferDDMMYYYY ? "DD/MM/YYYY" : "MM/DD/YYYY");

const FORMAT_OF_CALL: Readonly<Record<string, (preferDDMMYYYY: boolean) => string>> = {
  TO_DOLLARS: () => CURRENCY_FORMAT,
  TO_PERCENT: () => PERCENT_FORMAT,
  TO_DATE: (preferDDMMYYYY) => dateFormat(preferDDMMYYYY),
  EPOCHTODATE: () => DATE_TIME_FORMAT,
  "ISO.TODATE": () => ISO_DATE_TIME_FORMAT,
  "TZ.CONVERT": () => ISO_DATE_TIME_FORMAT,
};

/** The format a formula body (without its `=`) carries from its leading call, or null for none. */
export function impliedFormatOf(body: string, preferDDMMYYYY: boolean, value?: number): string | null {
  const called = leadingCall(body);
  if (called === "DATE.RANGE") return value !== undefined && Number.isInteger(value) ? dateFormat(preferDDMMYYYY) : ISO_DATE_TIME_FORMAT;
  const format = called === null ? undefined : FORMAT_OF_CALL[called];
  return format === undefined ? null : format(preferDDMMYYYY);
}

/** The format a formula body shows its number in when nothing else formats it: the one its leading call
 *  carries, or a date's when it starts with a date function (`DATE`, `TODAY`, …); null for none. */
export function shownFormatOf(body: string, preferDDMMYYYY: boolean, value?: number): string | null {
  return impliedFormatOf(body, preferDDMMYYYY, value) ?? (startsWithDateFunction(body) ? dateFormat(preferDDMMYYYY) : null);
}
