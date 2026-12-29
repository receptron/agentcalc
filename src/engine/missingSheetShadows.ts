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
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { caughtMissingSheetAreas, withBracketRunsBlanked, type MissingSheetArea } from "./caughtMissingReferences";
import { coveredCells, filledRectangles } from "./gridRectangles";
import { folded, writtenSheetPrefix } from "./sheetNames";

// Written nowhere in a workbook that has shadows (none is built where a sheet name or formula writes it), so only the
// references caughtMissingReferences.ts writes reach a shadow.
const SHADOW_MARK = "\uFFFF";

/** How a calculation that has shadows reads them: a formula with the missing cells IFERROR catches on their shadows,
 *  and whether a sheet name is a shadow's, which no sheet count, sheet number or text naming a sheet reaches. */
export interface ShadowReading {
  read: (formula: string) => string;
  /** The areas `read` would read on shadows if they were built, whether or not they are. */
  caughtAreas: (formula: string) => MissingSheetArea[];
  isShadowSheet: (name: string) => boolean;
  /** Whether `text` spells a shadow's name, in any case, somewhere. */
  spellsShadow: (text: string) => boolean;
  /** `names` without the shadows', worked out once for each list. */
  tabsOf: (names: readonly string[]) => readonly string[];
  /** Text a calculation reports, a shadow named there as its missing sheet. */
  unread: (text: string) => string;
}

/** Whether `name` is a shadow's in a calculation reading shadows as `reading`; never without shadows. */
export const isShadowSheetIn = (reading: ShadowReading | undefined, name: string): boolean => reading?.isShadowSheet(name) ?? false;
// Each shadow's rows are built from A1 to its farthest caught cell, and every opened sheet reads every sheet again; a
// missing sheet whose shadow would take the shadows together past either many cells or many sheets is read as before.
const MAX_SHADOW_CELLS = 16_384;
const MAX_SHADOW_SHEETS = 64;
// Excel names no sheet longer than this, and a shadow's cell writes its name bare, which the evaluator scans letter by
// letter; a missing sheet named longer is read as before.
const LONGEST_SHEET_NAME = 31;
const namesSheetExcelCould = (name: string): boolean => [...name].length <= LONGEST_SHEET_NAME;

/** Whether `name` starts with the shadows' mark, as every shadow's name does; told without reading the rest of it. */
export const startsWithShadowMark = (name: string): boolean => name.startsWith(SHADOW_MARK);

/** Whether `text` writes the shadows' mark, so it could name a shadow. */
export const writesShadowMark = (text: string): boolean => text.includes(SHADOW_MARK);

const shadowSheetName = (missing: string): string => SHADOW_MARK + missing;

/** `text` with each of `shadowNames` written as its missing sheet's, the mark dropped; any other mark kept, as a text
 *  naming no shadow writes it. */
export const withShadowsUnread = (text: string, shadowNames: readonly string[]): string =>
  writesShadowMark(text) ? shadowNames.reduce((unread, name) => unread.replaceAll(name, name.slice(SHADOW_MARK.length)), text) : text;

/** `text` with each mark doubled, so a name it spells is no shadow's (each shadow's name writes one mark) and no sheet's. */
export const withShadowMarksDoubled = (text: string): string => text.replaceAll(SHADOW_MARK, SHADOW_MARK + SHADOW_MARK);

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
const ERROR_LITERAL = SPREADSHEET_ERRORS.map((literal) => literal.replace(/[/!?]/g, "\\$&")).join("|");
const FORMULA_PIECE = new RegExp(String.raw`"(?:[^"]|"")*"?|${ERROR_LITERAL}|'((?:[^']|'')*)'|([^\s!'"(),+\-*/&=<>^{};:%@#]+)`, "gi");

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

/** The formulas a sheet's pivots place in it, as a calculation places them. */
export type PivotFormulasOf = (sheet: SheetData) => Iterable<string>;
const NO_PIVOT_FORMULAS: PivotFormulasOf = () => [];

/** Every formula the sheets' pivots place. */
function* pivotFormulas(sheets: readonly SheetData[], pivotFormulasOf: PivotFormulasOf): Generator<string> {
  for (const sheet of sheets) yield* pivotFormulasOf(sheet);
}

/** Whether a sheet name, formula, defined name or placed pivot writes the shadows' mark, which a shadow's name would then
 *  not keep apart. */
const sheetsWriteShadowMark = (sheets: readonly SheetData[], pivotFormulasOf: PivotFormulasOf): boolean =>
  sheets.some((sheet) => writesShadowMark(sheet.name)) ||
  someText(workbookTexts(sheets), writesShadowMark) ||
  someText(pivotFormulas(sheets, pivotFormulasOf), writesShadowMark);

/** One missing sheet's caught areas, each once, under the first spelling of its name. */
interface CaughtSheet {
  missing: string;
  areas: Map<string, MissingSheetArea>;
}

/** The caught areas of each missing sheet, keyed by its name without case. */
function caughtAreasBySheet(sheets: readonly SheetData[]): Map<string, CaughtSheet> {
  const names = new Set(sheets.map((sheet) => folded(sheet.name)));
  const isSheet = (name: string): boolean => names.has(folded(name));
  const bySheet = new Map<string, CaughtSheet>();
  for (const formula of cellFormulas(sheets)) {
    if (!MAY_CATCH.test(formula) || !mayNameMissingSheet(formula, isSheet)) continue;
    caughtMissingSheetAreas(formula, isSheet)
      .filter((area) => namesSheetExcelCould(area.sheet))
      .forEach((area) => {
        const group = bySheet.get(folded(area.sheet)) ?? { missing: area.sheet, areas: new Map() };
        group.areas.set(areaKey(area), area);
        bySheet.set(folded(area.sheet), group);
      });
  }
  return bySheet;
}

const areaKey = (area: MissingSheetArea): string => [area.startRow, area.endRow, area.startColumn, area.endColumn].join(",");

/** The last row and column any of `areas` reaches. */
const farthestCell = (areas: readonly MissingSheetArea[]): { row: number; column: number } =>
  areas.reduce((far, area) => ({ row: Math.max(far.row, area.endRow), column: Math.max(far.column, area.endColumn) }), { row: 0, column: 0 });

/** The cells from A1 to the farthest of `areas`. */
const shadowCells = (areas: readonly MissingSheetArea[]): number => {
  const far = farthestCell(areas);
  return far.row * far.column;
};

/** The missing sheets given shadows, in the order the workbook first catches them, while the shadows stay within the caps. */
function withinCap(bySheet: ReadonlyMap<string, CaughtSheet>): [string, MissingSheetArea[]][] {
  const kept: [string, MissingSheetArea[]][] = [];
  const total = { cells: 0 };
  bySheet.forEach(({ missing, areas }) => {
    const distinct = [...areas.values()];
    const cells = shadowCells(distinct);
    if (kept.length === MAX_SHADOW_SHEETS || total.cells + cells > MAX_SHADOW_CELLS) return;
    total.cells += cells;
    kept.push([missing, distinct]);
  });
  return kept;
}

/** The cells of `areas`, all on one missing sheet, each holding its own reference on `missing`; each cell visited once. */
function shadowData(missing: string, areas: readonly MissingSheetArea[]): SourceCell[][] {
  const far = farthestCell(areas);
  const isCaught = coveredCells(areas, far.row, far.column);
  const prefix = writtenSheetPrefix([missing]);
  const cellAt = (row: number, column: number): SourceCell => (isCaught(row, column) ? { v: `=${prefix}${indexToColumn(column - 1)}${row}` } : null);
  return Array.from({ length: far.row }, (_, index) => {
    const cells = Array.from({ length: far.column }, (__, at) => cellAt(index + 1, at + 1));
    return cells.slice(0, cells.findLastIndex((cell) => cell !== null) + 1);
  });
}

/** The shadow sheets of the missing sheets whose cells `sheets`' cell formulas catch; none when no formula catches one,
 *  a sheet has no name, or anything the calculation reads writes the mark. */
export function missingSheetShadows(sheets: readonly SheetData[], pivotFormulasOf: PivotFormulasOf = NO_PIVOT_FORMULAS): SheetData[] {
  if (!someText(cellFormulas(sheets), (formula) => MAY_CATCH.test(formula)) || sheets.some((sheet) => typeof sheet.name !== "string")) return [];
  const bySheet = caughtAreasBySheet(sheets);
  if (bySheet.size === 0 || sheetsWriteShadowMark(sheets, pivotFormulasOf)) return [];
  return withinCap(bySheet).map(([missing, areas]) => ({ name: shadowSheetName(missing), data: shadowData(missing, areas) }));
}

/** Whether every cell of an area is filled in `shadow`, its cells counted once. */
function coverageOf(shadow: SheetData): (area: MissingSheetArea) => boolean {
  const rows = normalizeData(shadow.data);
  const columns = rows.reduce((widest, cells) => Math.max(widest, Array.isArray(cells) ? cells.length : 0), 0);
  return filledRectangles((row, column) => formulaOf(rows[row - 1]?.[column - 1]) !== null, rows.length, columns);
}

/** The shadow among `shadows` whose cells cover all of an area, by name; null where none does. */
export function coveringShadowOf(shadows: readonly SheetData[]): (area: MissingSheetArea) => string | null {
  const byName = new Map(shadows.map((shadow) => [folded(shadow.name), shadow]));
  const coverage = new Map<string, (area: MissingSheetArea) => boolean>();
  return (area) => {
    const shadow = byName.get(folded(shadowSheetName(area.sheet)));
    if (shadow === undefined) return null;
    const covers = coverage.get(shadow.name) ?? coverageOf(shadow);
    coverage.set(shadow.name, covers);
    return covers(area) ? shadow.name : null;
  };
}
