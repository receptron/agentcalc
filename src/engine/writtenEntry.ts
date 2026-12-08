/**
 * What text written in a cell is entered as, before anything is calculated: a date first, then a
 * number written as text (see writtenNumber.ts), else text. A cell in the Text format ("@") keeps
 * its text, as Excel keeps what is typed into one. The calculation, the Excel download and
 * the profile all ask this, so they agree on which cells were dates. Pure.
 */

import { parseDate } from "./date-parser";
import { writtenNumber, type WrittenNumber } from "./writtenNumber";

export const TEXT_FORMAT = "@";

export type WrittenEntry = { kind: "date"; serial: number } | ({ kind: "number" } & WrittenNumber);

/** `text`, in a cell of `format`, as the date or number it is entered as, or null for text that
 *  stays text. */
export function writtenEntry(text: string, format: unknown, preferDDMMYYYY: boolean): WrittenEntry | null {
  if (format === TEXT_FORMAT) return null;
  const serial = parseDate(text, preferDDMMYYYY);
  if (serial !== null) return { kind: "date", serial };
  const number = writtenNumber(text);
  return number === null ? null : { kind: "number", ...number };
}
