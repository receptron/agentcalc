/**
 * What text written in a cell is entered as, before anything is calculated: a date first, then a
 * number written as text (see writtenNumber.ts), else text. The calculation, the Excel download and
 * the profile all ask this, so they agree on which cells were dates. Pure.
 */

import { parseDate } from "./date-parser";
import { writtenNumber, type WrittenNumber } from "./writtenNumber";

export type WrittenEntry = { kind: "date"; serial: number } | ({ kind: "number" } & WrittenNumber);

/** `text` as the date or number it is entered as, or null for text that stays text. */
export function writtenEntry(text: string, preferDDMMYYYY: boolean): WrittenEntry | null {
  const serial = parseDate(text, preferDDMMYYYY);
  if (serial !== null) return { kind: "date", serial };
  const number = writtenNumber(text);
  return number === null ? null : { kind: "number", ...number };
}
