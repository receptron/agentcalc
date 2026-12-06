/**
 * Slash dates with a long year a cell may take but Excel refuses, as its en-US and ja-JP readings
 * agree (ja-JP takes no `a/b/yyyy` at all): in the month-first reading, a first number past 12
 * (`13/2/2026`, `31/12/2023`: no day-first fallback), and a year below 1900 (`1/2/0026` is the year
 * 26, not 2026). A two-digit year is left alone: there the two readings part ways. Pure.
 */

const SLASH_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/;
const MONTHS_PER_YEAR = 12;
const SHORT_YEAR_DIGITS = 2;
const FIRST_YEAR = 1900;

/** Whether Excel refuses the slash date `text`, read day first or not. */
export function refusesSlashDate(text: string, preferDDMMYYYY: boolean): boolean {
  const [, first = "", , year = ""] = SLASH_DATE.exec(text) ?? [];
  if (year.length <= SHORT_YEAR_DIGITS) return false;
  const dayFirstFallback = !preferDDMMYYYY && Number(first) > MONTHS_PER_YEAR;
  return dayFirstFallback || Number(year) < FIRST_YEAR;
}
