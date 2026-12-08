/**
 * The pivot whose drawn area holds a cell, for GETPIVOTDATA: a pivot placed at its anchor (its formula is
 * there, not something written over it) whose table covers the cell. The area is the one the anchor's
 * formula answered into, so a pivot that could not spill holds no cell.
 */

import { parseSingleCellRef } from "./formulaRefs";
import { pivotFormula } from "./pivotFormula";
import type { PivotTable } from "./pivotTables";
import { quotedSheetName } from "./sheetNameQuoting";
import { splitSheetReference } from "./sheetReference";
import type { ReadArea } from "./spillProbe";
import type { CellCoordinates } from "./cellCoordinates";
import type { SheetData } from "./types";
import { isRecord } from "./guards";

/** A pivot, and the sheet it is on. */
export interface PivotFound {
  pivot: PivotTable;
  sheetName: string;
}

export interface PivotSources {
  /** The workbook's sheets as calculated, each pivot's formula placed. */
  sheets: readonly SheetData[];
  currentSheet: string;
  /** The sheet a written name reaches, spelled as the workbook spells it. */
  sheetNamed: (written: string) => string;
  spillAreaOf: (ref: string) => ReadArea | null;
}

const holds = (area: ReadArea, cell: CellCoordinates): boolean =>
  cell.row >= area.top && cell.row <= area.bottom && cell.col >= area.left && cell.col <= area.right;

/** Whether `sheet`'s anchor cell holds `pivot`'s own formula. */
function isPlaced(sheet: SheetData, pivot: PivotTable): boolean {
  const cell: unknown = sheet.data[pivot.anchor.row]?.[pivot.anchor.col];
  return isRecord(cell) && cell["v"] === pivotFormula(pivot, sheet.name);
}

/** The pivot holding the one cell `ref` names (`B4`, `Sheet2!B4`), or null. */
export function pivotContaining(ref: string, sources: PivotSources): PivotFound | null {
  const qualified = splitSheetReference(ref);
  const sheetName = qualified ? sources.sheetNamed(qualified.sheetName) : sources.currentSheet;
  const cell = parseSingleCellRef((qualified?.ref ?? ref).toUpperCase());
  const sheet = sources.sheets.find((each) => each.name === sheetName);
  if (cell === null || sheet === undefined) return null;
  const covers = (pivot: PivotTable): boolean => {
    const area = isPlaced(sheet, pivot) ? sources.spillAreaOf(`${quotedSheetName(sheetName)}!${pivot.at}`) : null;
    return area !== null && holds(area, cell);
  };
  const pivot = (sheet.pivots ?? []).find(covers);
  return pivot === undefined ? null : { pivot, sheetName };
}
