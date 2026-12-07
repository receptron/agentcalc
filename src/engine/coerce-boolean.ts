import type { CellValue } from "./types";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import { isBlankElement } from "./blankElement";
import { testsAsZero } from "./subnormalFlush";

/** Excel-style truthiness, shared by IF and AND/OR/NOT so the same value cannot
 *  read as true in one function and false in another. A number is false only
 *  when Excel's zero test reads it as 0 (subnormalFlush.ts); blank and empty text are false; the words `true`/`false` are their
 *  logical values (case-insensitively); a numeric string follows its number
 *  (`"0"` → false); any other non-empty text is true. */
export function coerceToBoolean(value: CellValue | null | undefined): boolean {
  if (typeof value === "boolean") return value;
  if (value === null || value === undefined) return false;
  if (typeof value === "number") return !testsAsZero(value);
  // Pinned: an error reads as non-empty text, i.e. true — the same answer the
  // error strings gave before they became values.
  if (isSpreadsheetErrorValue(value)) return true;
  if (isBlankElement(value)) return false;

  const text = value.trim();
  if (text === "") return false;

  const lowered = text.toLowerCase();
  if (lowered === "true") return true;
  if (lowered === "false") return false;

  const asNumber = Number(text);
  return Number.isNaN(asNumber) ? true : !testsAsZero(asNumber);
}
