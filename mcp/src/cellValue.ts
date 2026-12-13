import { isSpreadsheetErrorValue, type CellValue, type SpreadsheetErrorCode } from "agentcalc";

/** A computed cell as JSON: an error is an object, so it never reads as text that spells it. */
export type JsonCellValue = number | string | boolean | null | { error: SpreadsheetErrorCode };

// isSpreadsheetErrorValue, not errorCodeOf: errorCodeOf also answers for text that spells an error.
export const toJsonCellValue = (value: CellValue | null | undefined): JsonCellValue => {
  if (isSpreadsheetErrorValue(value)) return { error: value.code };
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  return null;
};
