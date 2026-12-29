/**
 * The private sheets a calculation reads a missing sheet's cells on where IFERROR catches them
 * (caughtMissingReferences.ts): one per missing sheet whose cells a cell's formula catches, each cell caught there
 * holding that cell's reference, so it is filled and answers #REF!. Pure.
 */

import type { SheetData, SourceCell } from "./types";
import { isRecord } from "./guards";
import { indexToColumn } from "./parser";
import { normalizeData } from "./normalizeData";
import { nameSpecsOf } from "./definedNames";
import { caughtMissingSheetAreas, withBracketRunsBlanked, type MissingSheetArea } from "./caughtMissingReferences";
import { sheetNameMatching, writtenSheetPrefix } from "./sheetNames";

// Written nowhere in a workbook that has shadows (none is built where a sheet name or formula writes it), so only the
// references caughtMissingReferences.ts writes reach a shadow.
const SHADOW_MARK = "\uFFFF";

/** How a calculation that has shadows reads them: a formula with the missing cells IFERROR catches on their shadows,
 *  and whether a sheet name is a shadow's, which no sheet count, sheet number or text naming a sheet reaches. */
export interface ShadowReading {
  read: (formula: string) => string;
  isShadowSheet: (name: string) => boolean;
  /** Text a calculation reports, a shadow named there as its missing sheet. */
  unread: (text: string) => string;
}

/** Whether `name` is a shadow's in a calculation reading shadows as `reading`; never without shadows. */
export const isShadowSheetIn = (reading: ShadowReading | undefined, name: string): boolean => reading?.isShadowSheet(name) ?? false;
// Each shadow's rows are built from A1 to its farthest caught cell, and every opened sheet reads them all again; a missing
// sheet whose shadow would take the shadows together past this many cells is read as before.
const MAX_SHADOW_CELLS = 16_384;

/** Whether `text` writes the shadows' mark, so it could name a shadow. */
export const writesShadowMark = (text: string): boolean => text.includes(SHADOW_MARK);

const shadowSheetName = (missing: string): string => SHADOW_MARK + missing;

/** `text` with every shadow's name written as its missing sheet's: the mark dropped, the quotes kept. */
export const withShadowsUnread = (text: string): string => text.replaceAll(SHADOW_MARK, "");

/** A written cell's formula, null for anything else. */
function formulaOf(cell: unknown): string | null {
  const value = isRecord(cell) ? cell["v"] : cell;
  return typeof value === "string" && value.startsWith("=") ? value : null;
}

/** Every formula the sheets' cells hold, as a calculation reads the sheets. */
function* cellFormulas(sheets: readonly SheetData[]): Generator<string> {
  for (const sheet of sheets) {
    for (const cells of normalizeData(sheet.data)) {
      for (const cell of Array.isArray(cells) ? cells : []) {
        const formula = formulaOf(cell);
        if (formula !== null) yield formula;
      }
    }
  }
}

/** Every text a cell's formula may read written in: the cells' formulas and the defined names'. */
function* workbookTexts(sheets: readonly SheetData[]): Generator<string> {
  yield* cellFormulas(sheets);
  for (const sheet of sheets) for (const name of nameSpecsOf(sheet.names)) yield name.refersTo;
}

/** Whether some text of `texts` passes `test`, read no further than the first that does. */
function someText(texts: Iterable<string>, test: (text: string) => boolean): boolean {
  for (const text of texts) if (test(text)) return true;
  return false;
}

// Text that may name IFERROR; and the pieces of a formula, each read once: a text or an error literal, skipped; a quoted
// name; or a bare run, a sheet's name where `!` follows it. Both read loosely, the tokens deciding after.
const MAY_CATCH = /iferror/i;
const FORMULA_PIECE = /"(?:[^"]|"")*"?|#[\w/]+[!?]?|'((?:[^']|'')*)'|([^\s!'"(),+\-*/&=<>^{};:%@#]+)/g;

/** Whether `written` may write a sheet prefix `isSheet` refuses, told in one pass without reading its tokens, a table's
 *  column read past whole as the rewrite reads it. */
function mayNameMissingSheet(written: string, isSheet: (name: string) => boolean): boolean {
  if (!written.includes("!")) return false;
  const formula = withBracketRunsBlanked(written);
  for (const piece of formula.matchAll(FORMULA_PIECE)) {
    const [text, quoted, bare] = piece;
    const name = quoted?.replaceAll("''", "'") ?? bare;
    if (name !== undefined && formula[piece.index + text.length] === "!" && !isSheet(name)) return true;
  }
  return false;
}

/** Whether a sheet name, formula or defined name writes the shadows' mark, which a shadow's name would then not keep apart. */
const sheetsWriteShadowMark = (sheets: readonly SheetData[]): boolean =>
  sheets.some((sheet) => typeof sheet.name !== "string" || writesShadowMark(sheet.name)) || someText(workbookTexts(sheets), writesShadowMark);

/** The caught areas of each missing sheet, by the first spelling of its name. */
function caughtAreasBySheet(sheets: readonly SheetData[]): Map<string, MissingSheetArea[]> {
  const names = sheets.map((sheet) => sheet.name);
  const isSheet = (name: string): boolean => sheetNameMatching(names, name) !== null;
  const bySheet = new Map<string, MissingSheetArea[]>();
  for (const formula of cellFormulas(sheets)) {
    if (!mayNameMissingSheet(formula, isSheet)) continue;
    caughtMissingSheetAreas(formula, isSheet).forEach((area) => {
      const missing = sheetNameMatching([...bySheet.keys()], area.sheet) ?? area.sheet;
      const group = bySheet.get(missing) ?? [];
      group.push(area);
      bySheet.set(missing, group);
    });
  }
  return bySheet;
}

/** The last row and column any of `areas` reaches. */
const farthestCell = (areas: readonly MissingSheetArea[]): { row: number; column: number } =>
  areas.reduce((far, area) => ({ row: Math.max(far.row, area.endRow), column: Math.max(far.column, area.endColumn) }), { row: 0, column: 0 });

/** The cells from A1 to the farthest of `areas`. */
const shadowCells = (areas: readonly MissingSheetArea[]): number => {
  const far = farthestCell(areas);
  return far.row * far.column;
};

/** The missing sheets given shadows, in the order the workbook first catches them, while the shadows stay within the cap. */
function withinCap(bySheet: ReadonlyMap<string, MissingSheetArea[]>): [string, MissingSheetArea[]][] {
  const kept: [string, MissingSheetArea[]][] = [];
  const total = { cells: 0 };
  bySheet.forEach((areas, missing) => {
    const cells = shadowCells(areas);
    if (total.cells + cells > MAX_SHADOW_CELLS) return;
    total.cells += cells;
    kept.push([missing, areas]);
  });
  return kept;
}

/** The cells of `areas`, all on one missing sheet, each holding its own reference on `missing`. */
function shadowData(missing: string, areas: readonly MissingSheetArea[]): SourceCell[][] {
  const rows: SourceCell[][] = Array.from({ length: farthestCell(areas).row }, () => []);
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

/** The shadow sheets of the missing sheets whose cells `sheets`' cell formulas catch; none when no formula catches one. */
export function missingSheetShadows(sheets: readonly SheetData[]): SheetData[] {
  if (!someText(cellFormulas(sheets), (formula) => MAY_CATCH.test(formula)) || sheetsWriteShadowMark(sheets)) return [];
  return withinCap(caughtAreasBySheet(sheets)).map(([missing, areas]) => ({ name: shadowSheetName(missing), data: shadowData(missing, areas) }));
}

/** The shadow among `shadows` whose cells cover all of `area`, by name; null where none does. */
export function shadowCovering(shadows: readonly SheetData[], area: MissingSheetArea): string | null {
  const name = sheetNameMatching(
    shadows.map((shadow) => shadow.name),
    shadowSheetName(area.sheet),
  );
  const shadow = shadows.find((each) => each.name === name);
  if (shadow === undefined) return null;
  for (let row = area.startRow; row <= area.endRow; row += 1) {
    for (let column = area.startColumn; column <= area.endColumn; column += 1) {
      if (formulaOf(shadow.data[row - 1]?.[column - 1]) === null) return null;
    }
  }
  return shadow.name;
}
