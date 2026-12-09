import { isRefusal } from "./functions/referencedError";
import type { SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** PHONETIC of cells, read in order: no readings are kept, so a text cell reads as its text and any other cell
 *  (a number, a logical, an error, a blank) as "", the readings joined; the first cell the engine refused
 *  (#ERROR!) instead, as it stands for no value. Pure. */
export function joinedReadings(cells: readonly (CellValue | null)[]): string | SpreadsheetError {
  return cells.find(isRefusal) ?? cells.map((cell) => (typeof cell === "string" ? cell : "")).join("");
}
