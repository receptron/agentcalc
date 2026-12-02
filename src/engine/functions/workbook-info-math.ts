/**
 * What FORMULATEXT, ISFORMULA, SHEET and SHEETS read from a reference written in a formula: its
 * top-left cell and the sheet it names. Pure; the reference's text is all they need.
 */

import { parseRangeBounds } from "../formulaRefs";
import { columnToIndex, indexToColumn } from "../parser";
import { splitSheetReference } from "../sheetReference";

const FIRST_ROW = 1;
const FIRST_COLUMN = 0;
// One end of a range: its column letters, its row digits, or both, perhaps anchored with `$`.
const ENDPOINT = /^([A-Z]*)(\d*)$/;

/** One end of a range as a 0-based column and a row: `A` (a whole column) starts at row 1, `2` (a whole row) at column A. */
function endpointPlace(endpoint: string): { col: number; row: number } {
  const [, letters = "", digits = ""] = ENDPOINT.exec(endpoint.replaceAll("$", "").toUpperCase()) ?? [];
  return { col: letters === "" ? FIRST_COLUMN : columnToIndex(letters), row: digits === "" ? FIRST_ROW : Number(digits) };
}

/** The sheet prefix a reference is written with (`Data!`, `'My Sheet'!`), or "" for none. */
const sheetPrefixOf = (reference: string): string => {
  const bang = reference.lastIndexOf("!");
  return bang >= 0 ? reference.slice(0, bang + 1) : "";
};

/** The upper-left cell of one area, its sheet prefix kept, whichever corner is written first:
 *  `Data!$B$2:C9` and `Data!C9:B2` → `Data!B2`. */
export function topLeftCell(reference: string): string {
  const prefix = sheetPrefixOf(reference);
  const places = reference.slice(prefix.length).split(":").map(endpointPlace);
  const col = Math.min(...places.map((place) => place.col));
  const row = Math.min(...places.map((place) => place.row));
  return `${prefix}${indexToColumn(col)}${row}`;
}

const span = (first: number, last: number): number[] => Array.from({ length: last - first + 1 }, (_, offset) => first + offset);

/** Every cell of one area, row by row, its sheet prefix kept: one cell for a lone reference. */
export function areaCells(area: string): string[][] {
  const bounds = parseRangeBounds(area);
  if (bounds === null) return [[topLeftCell(area)]];
  const columns = span(bounds.startCol, bounds.endCol).map(indexToColumn);
  return span(bounds.startRow, bounds.endRow).map((row) => columns.map((column) => `${bounds.sheetPrefix}${column}${row}`));
}

/** The sheet an area is on: the one it names, or `currentSheet` when it names none. */
export const sheetOfArea = (reference: string, currentSheet: string): string => splitSheetReference(reference)?.sheetName ?? currentSheet;

/** A sheet's 1-based place among `sheetNames`, matched without case as Excel does, or null when there is none. */
export function sheetNumber(name: string, sheetNames: readonly string[]): number | null {
  const wanted = name.toUpperCase();
  const index = sheetNames.findIndex((each) => each.toUpperCase() === wanted);
  return index === -1 ? null : index + 1;
}
