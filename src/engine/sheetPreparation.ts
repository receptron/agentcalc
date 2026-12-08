/**
 * A workbook's sheets made ready to calculate: dates and numbers written as text become serials and
 * numbers, and where a date's format comes from for display.
 */
import { type DateSource } from "./dateDisplay";
import { parseSingleCellRef } from "./formulaRefs";
import { getDefaultDateFormat } from "./date-parser";
import type { SheetData, SpreadsheetCell } from "./types";
import { isObj } from "./guards";
import { bareCellAsObject } from "./bareCells";
import { splitSheetReference } from "./sheetReference";
import { sheetNameMatching } from "./sheetNames";
import { writtenEntry } from "./writtenEntry";

/** A cell's format and formula, read off the sheets as they were given (dates already carrying
 *  the format they were typed in). A reference names its sheet, or is on `sheet`. */
export function sheetsDateSource(sheets: SheetData[]): DateSource {
  return (ref, sheet) => {
    const qualified = splitSheetReference(ref);
    const names = sheets.map((each) => each.name);
    const target = qualified === null ? sheet : (sheetNameMatching(names, qualified.sheetName) ?? qualified.sheetName);
    const coord = parseSingleCellRef(qualified?.ref ?? ref);
    const cell = coord ? sheets.find((candidate) => candidate.name === target)?.data[coord.row]?.[coord.col] : undefined;
    if (!isObj(cell)) return null;
    const formula = typeof cell.v === "string" && cell.v.startsWith("=") ? cell.v : null;
    return { format: typeof cell.f === "string" ? cell.f : "", formula, sheet: target };
  };
}

const TEXT_FORMAT = "@";

/** A written text cell as a cell entry reads it: a date's serial in the format it was typed in, or a
 *  number's value in the format that shows it as written; null for text that stays text. A cell in
 *  the Text format keeps its text. */
function enteredValue(text: string, format: unknown, preferDDMMYYYY: boolean): SpreadsheetCell | null {
  const entry = writtenEntry(text, preferDDMMYYYY);
  const given = typeof format === "string" ? format : "";
  if (entry?.kind === "date") return { v: entry.serial, f: given || getDefaultDateFormat(text, preferDDMMYYYY) };
  if (entry === null || format === TEXT_FORMAT) return null;
  const shown = given || entry.format;
  return shown ? { v: entry.value, f: shown } : { v: entry.value };
}

/** Sheet data made ready to calculate: text written in a cell that is a date or a number becomes that
 *  date's serial or that number, as every formula reading the cell already reads it, so the calculated
 *  grid, the profile, explain and the Excel download agree with the formulas. */
export function preprocessWrittenText(data: SpreadsheetCell[][], preferDDMMYYYY: boolean): SpreadsheetCell[][] {
  return data.map((row) =>
    row.map((stored) => {
      const cell = bareCellAsObject(stored);
      if (!isObj(cell) || !("v" in cell)) return cell;
      const value = cell.v;
      if (typeof value !== "string" || value.startsWith("=")) return cell;
      return enteredValue(value, cell.f, preferDDMMYYYY) ?? cell;
    }),
  );
}
