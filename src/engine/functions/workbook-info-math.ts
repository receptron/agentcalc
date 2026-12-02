/**
 * What FORMULATEXT, ISFORMULA, SHEET and SHEETS read from a reference written in a formula: its
 * top-left cell and the sheet it names. Pure; the reference's text is all they need.
 */

import { splitSheetReference } from "../sheetReference";

const FIRST_ROW = "1";
const FIRST_COLUMN = "A";
const ROW_ONLY = /^\d+$/;
const COLUMN_ONLY = /^[A-Z]+$/;

/** The first endpoint of a range body as a cell: `A:A` starts at A1, `2:2` at A2. */
function endpointCell(endpoint: string): string {
  const plain = endpoint.replaceAll("$", "").toUpperCase();
  if (COLUMN_ONLY.test(plain)) return `${plain}${FIRST_ROW}`;
  return ROW_ONLY.test(plain) ? `${FIRST_COLUMN}${plain}` : plain;
}

/** The sheet prefix a reference is written with (`Data!`, `'My Sheet'!`), or "" for none. */
const sheetPrefixOf = (reference: string): string => {
  const bang = reference.lastIndexOf("!");
  return bang >= 0 ? reference.slice(0, bang + 1) : "";
};

/** The top-left cell of one area, its sheet prefix kept: `Data!$B$2:C9` → `Data!B2`. */
export function topLeftCell(reference: string): string {
  const prefix = sheetPrefixOf(reference);
  const [first = ""] = reference.slice(prefix.length).split(":");
  return `${prefix}${endpointCell(first)}`;
}

/** The sheet an area is on: the one it names, or `currentSheet` when it names none. */
export const sheetOfArea = (reference: string, currentSheet: string): string => splitSheetReference(reference)?.sheetName ?? currentSheet;

/** A sheet's 1-based place among `sheetNames`, matched without case as Excel does, or null when there is none. */
export function sheetNumber(name: string, sheetNames: readonly string[]): number | null {
  const wanted = name.toUpperCase();
  const index = sheetNames.findIndex((each) => each.toUpperCase() === wanted);
  return index === -1 ? null : index + 1;
}
