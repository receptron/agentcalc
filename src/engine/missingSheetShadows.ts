/**
 * The private sheets a calculation reads a missing sheet's cells on where IFERROR catches them
 * (caughtMissingReferences.ts): one per missing sheet a formula or a defined name writes, each cell written there
 * holding that cell's reference, so it is filled and answers #REF!. Pure.
 */

import type { SheetData, SourceCell } from "./types";
import { isRecord } from "./guards";
import { indexToColumn } from "./parser";
import { missingSheetAreas, type MissingSheetArea } from "./caughtMissingReferences";
import { sheetNameMatching, writtenSheetPrefix } from "./sheetNames";

// A character no sheet name a person types holds, so no formula reaches a shadow by its name.
const SHADOW_MARK = "\uFFFF";
// A shadow is built cell by cell; an area past these is left on its missing sheet, read as before.
const MAX_SHADOWED_CELLS = 4096;
const MAX_SHADOWED_ROW = 65_536;

/** Whether a sheet name is a shadow's, which no sheet count or sheet number includes. */
export const isShadowSheetName = (name: string): boolean => name.startsWith(SHADOW_MARK);

const shadowSheetName = (missing: string): string => SHADOW_MARK + missing;

const fitsShadow = (area: MissingSheetArea): boolean =>
  area.endRow <= MAX_SHADOWED_ROW && (area.endRow - area.startRow + 1) * (area.endColumn - area.startColumn + 1) <= MAX_SHADOWED_CELLS;

/** A written cell's formula, null for anything else. */
function formulaOf(cell: SourceCell | undefined): string | null {
  const value = isRecord(cell) ? cell["v"] : cell;
  return typeof value === "string" && value.startsWith("=") ? value : null;
}

// Text that may name IFERROR, and each sheet prefix a formula may write; both read loosely, the tokens deciding after.
const MAY_CATCH = /iferror/i;
const WRITTEN_PREFIX = /(?:'((?:[^']|'')*)'|([^\s!'"(),+\-*/&=<>^{};:%@#]+))!/g;

/** Every formula the sheets hold: their cells' and their defined names'. */
function workbookFormulas(sheets: readonly SheetData[]): string[] {
  const cellFormulas = sheets.flatMap((sheet) => sheet.data.flatMap((cells) => cells.map(formulaOf)));
  const nameFormulas = sheets.flatMap((sheet) => (sheet.names ?? []).map((name) => name.refersTo));
  return [...cellFormulas, ...nameFormulas].filter((text): text is string => typeof text === "string");
}

/** Whether `formula` may write a sheet prefix `isSheet` refuses, told without reading its tokens. */
const mayNameMissingSheet = (formula: string, isSheet: (name: string) => boolean): boolean =>
  formula.includes("!") && Array.from(formula.matchAll(WRITTEN_PREFIX)).some(([, quoted, bare]) => !isSheet(quoted?.replaceAll("''", "'") ?? bare ?? ""));

/** The cells of `areas`, all on one missing sheet, each holding its own reference on `missing`. */
function shadowData(missing: string, areas: readonly MissingSheetArea[]): SourceCell[][] {
  const rows: SourceCell[][] = Array.from({ length: Math.max(...areas.map((area) => area.endRow)) }, () => []);
  const prefix = writtenSheetPrefix([missing]);
  areas.forEach((area) => {
    for (let row = area.startRow; row <= area.endRow; row += 1) {
      for (let column = area.startColumn; column <= area.endColumn; column += 1) {
        const cells = rows[row - 1] ?? [];
        cells[column - 1] = { v: `=${prefix}${indexToColumn(column - 1)}${row}` };
      }
    }
  });
  return rows.map((cells) => Array.from(cells, (cell) => cell ?? null));
}

/** The shadow sheets of `sheets`' missing sheets, none when no formula writes one. */
export function missingSheetShadows(sheets: readonly SheetData[]): SheetData[] {
  const names = sheets.map((sheet) => sheet.name);
  const isSheet = (name: string): boolean => sheetNameMatching(names, name) !== null;
  const formulas = workbookFormulas(sheets);
  if (!formulas.some((formula) => MAY_CATCH.test(formula))) return [];
  const naming = formulas.filter((formula) => mayNameMissingSheet(formula, isSheet));
  const areas = naming.flatMap((formula) => missingSheetAreas(formula, isSheet).filter(fitsShadow));
  const bySheet = new Map<string, MissingSheetArea[]>();
  areas.forEach((area) => {
    const missing = sheetNameMatching([...bySheet.keys()], area.sheet) ?? area.sheet;
    bySheet.set(missing, [...(bySheet.get(missing) ?? []), area]);
  });
  return Array.from(bySheet, ([missing, sheetAreas]) => ({ name: shadowSheetName(missing), data: shadowData(missing, sheetAreas) }));
}

/** The shadow among `shadows` whose cells cover all of `area`, by name; null where none does. */
export function shadowCovering(shadows: readonly SheetData[], area: MissingSheetArea): string | null {
  const name = sheetNameMatching(
    shadows.map((shadow) => shadow.name),
    shadowSheetName(area.sheet),
  );
  const shadow = shadows.find((each) => each.name === name);
  if (shadow === undefined || !fitsShadow(area)) return null;
  for (let row = area.startRow; row <= area.endRow; row += 1) {
    for (let column = area.startColumn; column <= area.endColumn; column += 1) {
      if (formulaOf(shadow.data[row - 1]?.[column - 1]) === null) return null;
    }
  }
  return shadow.name;
}
