/**
 * The key a source cell takes in a pivot's date group, as the pivot's formula labels it (pivotOptions.ts):
 * for GETPIVOTDATA, which reads the source rather than the drawn table. Pure.
 */

import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import { partsOfSerial } from "./serialParts";
import type { DateGroup } from "./pivotOptions";
import type { CellValue } from "./types";

const MONTHS_PER_QUARTER = 3;
const MONTH_DIGITS = 2;

/** `value`'s label in `group`, or `value` when it is no number or no date has it; any value when `group` is null. */
export function dateGroupKey(value: CellValue, group: DateGroup | null): CellValue {
  if (group === null || typeof value !== "number") return value;
  const parts = partsOfSerial(value);
  if (isSpreadsheetErrorValue(parts)) return value;
  if (group === "year") return parts.year;
  if (group === "quarter") return `${parts.year}-Q${Math.ceil(parts.month / MONTHS_PER_QUARTER)}`;
  return `${parts.year}-${String(parts.month).padStart(MONTH_DIGITS, "0")}`;
}
