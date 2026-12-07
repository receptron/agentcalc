import { isBlankElement } from "./blankElement";
import { VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** RANK's order as "ascending": a number not 0 or TRUE is ascending; a blank is 0. Text, even numeric text
 *  such as `"1"`, is #VALUE!, as Excel records (the ranked number itself still reads numeric text). */
export function rankOrderAscending(order: CellValue): boolean | SpreadsheetError {
  if (typeof order === "number") return order !== 0;
  if (typeof order === "boolean") return order;
  if (isBlankElement(order)) return false;
  return typeof order === "string" ? VALUE_ERROR : order;
}
