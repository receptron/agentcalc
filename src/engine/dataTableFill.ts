/**
 * A workbook with its data tables' results written into their cells, as Excel's `{=TABLE()}` cells hold
 * them: each result is a formula cell's value once the table's values are written into its input cells and
 * the table's sheet is calculated. Inside those calculations no table is drawn, so a table never reads
 * results, its own or another's. Which tables are drawn is decided from the stored cells alone. Pure: the
 * calculation is handed in.
 */

import { isEmptyCell } from "./cellEmpty";
import type { CellCoordinates } from "./cellCoordinates";
import {
  blocksOverlap,
  blockText,
  cellAddress,
  DATA_TABLE_LIMITS,
  resultBlock,
  substitutionCount,
  substitutionsOf,
  type DataTable,
  type TableBlock,
} from "./dataTables";
import { normalizeData } from "./normalizeData";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { SheetData, StoredCellValue, SourceCell } from "./types";
import { withCellValue } from "./sourceCell";

/** A sheet calculated against the workbook, its values before display formatting. */
export type SheetCalculation = (sheet: SheetData, sheets: SheetData[]) => readonly (readonly unknown[])[];

interface PlacedTable {
  /** The index of the sheet the table is on. */
  sheet: number;
  table: DataTable;
}

export interface TablePlan {
  drawn: PlacedTable[];
  /** Each table not drawn, with why. */
  skipped: (PlacedTable & { reason: string })[];
}

/** The first cell of `block` in `data` that holds something, or null. */
function firstWritten(data: readonly (readonly unknown[])[], block: TableBlock): CellCoordinates | null {
  const rows = Array.from({ length: block.bottom - block.top + 1 }, (_, offset) => block.top + offset);
  const cols = Array.from({ length: block.right - block.left + 1 }, (_, offset) => block.left + offset);
  const row = rows.find((at) => cols.some((col) => !isEmptyCell(data[at]?.[col])));
  const col = row === undefined ? undefined : cols.find((at) => !isEmptyCell(data[row]?.[at]));
  return row === undefined || col === undefined ? null : { row, col };
}

/** Why `placed` cannot be drawn after `drawn`, with `used` substitutions already taken, or null. */
function skipReason(placed: PlacedTable, data: readonly (readonly unknown[])[], drawn: readonly PlacedTable[], used: number): string | null {
  const written = firstWritten(data, resultBlock(placed.table.block));
  if (written !== null) return `its result cells ${blockText(resultBlock(placed.table.block))} must be blank, but ${cellAddress(written)} holds something`;
  const overlapped = drawn.find((each) => each.sheet === placed.sheet && blocksOverlap(each.table.block, placed.table.block));
  if (overlapped) return `it overlaps the data table at ${overlapped.table.range}`;
  const count = substitutionCount(placed.table);
  return used + count > DATA_TABLE_LIMITS.substitutions
    ? `it takes ${count} calculations, past the workbook's ${DATA_TABLE_LIMITS.substitutions} for data tables`
    : null;
}

/** Which of the workbook's tables are drawn, in sheet order and each sheet's order, and why the others are not. */
export function plannedTables(sheets: readonly SheetData[]): TablePlan {
  const placed = sheets.flatMap((sheet, index) => (sheet.dataTables ?? []).map((table): PlacedTable => ({ sheet: index, table })));
  const plan: TablePlan = { drawn: [], skipped: [] };
  const used = { substitutions: 0 };
  placed.forEach((each) => {
    const reason = skipReason(each, normalizeData(sheets[each.sheet]?.data), plan.drawn, used.substitutions);
    if (reason !== null) plan.skipped.push({ ...each, reason });
    else {
      plan.drawn.push(each);
      used.substitutions += substitutionCount(each.table);
    }
  });
  return plan;
}

/** A calculated value as a cell stores it: a number or logical as itself, text and errors as a formula giving exactly that value. */
export function storedFormOf(value: unknown): StoredCellValue {
  if (typeof value === "number") return Number.isFinite(value) ? value : "=#NUM!";
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return `="${value.replaceAll('"', '""')}"`;
  return isSpreadsheetErrorValue(value) ? `=${value.code}` : "";
}

/** One cell to write: where, and the value as stored. */
interface CellWrite {
  cell: CellCoordinates;
  value: StoredCellValue;
}

/** `data` with each write made, a written cell keeping its format; rows not written are shared. */
function withWrites(data: readonly SourceCell[][], writes: readonly CellWrite[]): SourceCell[][] {
  const height = Math.max(data.length, ...writes.map(({ cell }) => cell.row + 1));
  const rows = Array.from({ length: height }, (_, row) => data[row] ?? []);
  const touched = new Set(writes.map(({ cell }) => cell.row));
  const copied = rows.map((row, index) => (touched.has(index) ? row.slice() : row));
  writes.forEach(({ cell, value }) => {
    const target = copied[cell.row] ?? [];
    target[cell.col] = withCellValue(target[cell.col], value);
  });
  return copied;
}

/** The workbook with `writes` made on the sheet at `index`. */
const withSheetWrites = (sheets: SheetData[], index: number, writes: readonly CellWrite[]): SheetData[] =>
  sheets.map((sheet, at) => (at === index ? { ...sheet, data: withWrites(sheet.data, writes) } : sheet));

/** A sheet as a table's calculations see it: its cells in the engine's form, no tables drawn. */
const plainSheet = (sheet: SheetData): SheetData => ({ ...sheet, data: normalizeData(sheet.data), dataTables: [] });

/** The results of one table drawn on `plain` (the workbook without tables), each as a cell write. */
function tableWrites(plain: SheetData[], placed: PlacedTable, calculate: SheetCalculation): CellWrite[] {
  const own = plain[placed.sheet];
  if (own === undefined) return [];
  const base = calculate(own, plain);
  // A blank edge cell leaves the input blank; its calculated value cannot tell blank from a formula's "".
  const edgeValue = ({ row, col }: CellCoordinates): StoredCellValue => (isEmptyCell(own.data[row]?.[col]) ? "" : storedFormOf(base[row]?.[col]));
  return substitutionsOf(placed.table).flatMap(({ inputs, reads }) => {
    const written = withSheetWrites(
      plain,
      placed.sheet,
      inputs.map(({ cell, from }) => ({ cell, value: edgeValue(from) })),
    );
    const calculated = calculate(written[placed.sheet] ?? own, written);
    return reads.map(({ result, formula }) => ({ cell: result, value: storedFormOf(calculated[formula.row]?.[formula.col]) }));
  });
}

/** The workbook with every drawable table's results in its cells and no table left to draw. */
function withDataTablesFilled(sheets: readonly SheetData[], calculate: SheetCalculation): SheetData[] {
  const plain = sheets.map(plainSheet);
  const writes = plannedTables(sheets).drawn.map((placed) => ({ sheet: placed.sheet, cells: tableWrites(plain, placed, calculate) }));
  return writes.reduce((filled, { sheet, cells }) => withSheetWrites(filled, sheet, cells), plain);
}

const hasTables = (sheet: SheetData): boolean => (sheet.dataTables?.length ?? 0) > 0;

/** Fills already made for a list of sheets, by whether dates read day first: calculating each sheet of one workbook fills once. */
const filledBySheets = new WeakMap<readonly SheetData[], Map<boolean, SheetData[]>>();

/** `sheets` filled, made once per list and date reading. */
function filledOnce(sheets: readonly SheetData[], dayFirst: boolean, calculate: SheetCalculation): SheetData[] {
  const known = filledBySheets.get(sheets) ?? new Map<boolean, SheetData[]>();
  filledBySheets.set(sheets, known);
  const filled = known.get(dayFirst) ?? withDataTablesFilled(sheets, calculate);
  known.set(dayFirst, filled);
  return filled;
}

/** What `calculateSheet` calculates: `sheet` and `allSheets` with the tables filled, or both as given when no sheet has one. */
export function withTablesFor(
  sheet: SheetData,
  allSheets: SheetData[] | undefined,
  dayFirst: boolean,
  calculate: SheetCalculation,
): { sheet: SheetData; allSheets: SheetData[] | undefined } {
  if (!hasTables(sheet) && !(allSheets ?? []).some(hasTables)) return { sheet, allSheets };
  const workbook = allSheets ?? [sheet];
  const index = workbook.indexOf(sheet);
  if (index >= 0) {
    const filled = filledOnce(workbook, dayFirst, calculate);
    return { sheet: filled[index] ?? sheet, allSheets: allSheets === undefined ? undefined : filled };
  }
  const named = workbook.findIndex((each) => each.name === sheet.name);
  const given = named >= 0 ? workbook.map((each, at) => (at === named ? sheet : each)) : [...workbook, sheet];
  const filled = withDataTablesFilled(given, calculate);
  return { sheet: filled[named >= 0 ? named : workbook.length] ?? sheet, allSheets: allSheets === undefined ? undefined : filled.slice(0, workbook.length) };
}
