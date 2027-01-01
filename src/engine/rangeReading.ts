/**
 * Reading a range for a formula: its numbers, every cell, every cell with blanks kept, how many
 * cells are filled, and its cells row by row. A range on a sheet that does not exist is #REF!, as a
 * single cell there is.
 */
import { expandRangeOrCell, parseRangeBounds, rangeOrCellArea } from "./formulaRefs";
import { areaCells, areaCellsInGrid, areaSize, isAreaInGrid, reachOf, unitedReach, type CellArea, type CellPlace, type GridReach } from "./cellArea";
import type { CriteriaCells, GridCells, SparseGrid } from "./sparseCells";
import { areaRuns, isInsideRun, type InsideRun } from "./areaRuns";
import type { CellValue, FormulaValue, SourceCell } from "./types";
import { cellsOf, isCellArray, rowsOfRange } from "./cellArray";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { isRecord } from "./guards";
import { isEmptyCell } from "./cellEmpty";
import { isRangeNumber } from "./numericCoercion";
import { answersTable } from "./registry";
import type { CellCoordinates } from "./cellCoordinates";
import { invalidRefError } from "./formulaError";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { OpenSheet, ResolvedSheetRef } from "./openSheetTypes";
import type { ReadArea } from "./spillProbe";
import type { ValueOnlyRange } from "./valueOnlyRange";
import { exactMatchIndex, isIndexableCell, type ExactMatchIndex } from "./exactMatchIndex";
import { criteriaIndex, type CriteriaIndex } from "./criteriaIndex";
import { criteriaOrderIndex, type CriteriaOrderIndex } from "./criteriaOrderIndex";
import { calledCriteriaCells } from "./lookupBlankCells";
import { calledRangeCells } from "./calledRangeCells";
import { keptRangeReads, type RangeToRead } from "./keptRangeReads";
import { builtOnSecondUse } from "./secondUseIndex";
import { rowLocalTallRanges, type TallRanges } from "./rowLocalExpression";
import { isFormulaError } from "./formulaError";
import { splitSheetReference } from "./sheetReference";
import type { PlacesPastSheet } from "./subtotalRanges";
import { areaReadRefusal, refusesAreaRead } from "./layoutRefusal";
import { noteLayoutRefusal } from "./layoutRefusalsMet";

/** How a range is read: only its numbers, or every cell (a blank one as "" with `keepBlanks`, or
 *  left out with `skipBlanks`). `emptyText` collects the read positions of the cells holding a
 *  formula's empty text, which the read gives as "" as it gives a blank. */
export interface RangeReadOptions {
  numericOnly: boolean;
  keepBlanks?: boolean;
  skipBlanks?: boolean;
  emptyText?: number[];
}

/** Before a range is read, the spills that could reach any of its cells: those reaching its
 *  bottom-right corner, since a table spills right and down. */
function ensureSpillsCovering(sheet: OpenSheet, { firstRow, lastRow, firstCol, lastCol }: CellArea): void {
  if (lastRow >= 0) sheet.ensureSpillsReaching(lastRow, lastCol, { row: firstRow, col: firstCol });
}

/** Cells read in reading order, put back into rows of `width` cells. */
const rowsOfWidth = (values: readonly CellValue[], width: number): CellValue[][] =>
  Array.from({ length: Math.ceil(values.length / width) }, (_, row) => values.slice(row * width, (row + 1) * width));

export const isFormulaSource = (cell: unknown): boolean => isRecord(cell) && typeof cell["v"] === "string" && cell["v"].startsWith("=");

/** A cell as written that no calculation can change: something other than a formula, and not
 *  blank, so no table can spill into it either. */
export const isStoredValueSource = (cell: unknown): boolean =>
  cell !== undefined && !isEmptyCell(cell) && !isFormulaSource(cell) && !(typeof cell === "string" && cell.startsWith("="));

/** Where a range's cells are read from: the sheet as calculated, its reader, and the sheet as written. */
interface AreaSource {
  sheetData: ResolvedSheetRef["sheetData"];
  read: ResolvedSheetRef["read"];
  sourceRows: SourceCell[][] | undefined;
}

interface CellReading {
  cell: unknown;
  rawValue: CellValue;
  isBlank: boolean;
}

/** One cell of a range: what it holds in the calculated grid, its value as `=A1` reads it, and
 *  whether it is blank. A position past the end of a short row, or below the last row, is a blank
 *  cell. Blankness is told by the sheet as written, as isCellEmpty tells it: a formula cell is never
 *  blank (its `=" "` included), and a calculated error, which has no `v`, is a value. */
function cellReading({ sheetData, read, sourceRows }: AreaSource, { row, col }: CellPlace): CellReading {
  const gridRow = row >= 0 ? sheetData[row] : undefined;
  const cell = gridRow && col >= 0 ? gridRow[col] : undefined;
  const rawValue = read(cell, gridRow ? { cells: gridRow, row, col } : undefined);
  const fromFormula = isFormulaSource(sourceRows?.[row]?.[col]);
  return { cell, rawValue, isBlank: !fromFormula && isEmptyCell(cell) && !isSpreadsheetErrorValue(cell) };
}

/** Whether a cell read holds a formula's empty text: "" that is not a blank cell. */
const holdsEmptyText = (reading: { rawValue: CellValue; isBlank: boolean } | undefined): boolean =>
  reading !== undefined && !reading.isBlank && reading.rawValue === "";

/** The cells of `area` inside `reach`, read in reading order with a blank one as "", each at its
 *  place in the area, and the places holding a formula's empty text. */
function sparseCellsOf(area: CellArea, source: AreaSource, reach: GridReach): SparseGrid {
  const width = area.lastCol - area.firstCol + 1;
  const kept = areaCellsInGrid(area, reach);
  const places = kept.map(({ row, col }) => (row - area.firstRow) * width + (col - area.firstCol));
  const readings = kept.map((place) => cellReading(source, place));
  return {
    size: areaSize(area),
    columns: width,
    places,
    values: readings.map(({ rawValue, isBlank }) => (isBlank ? "" : rawValue)),
    emptyText: new Set(places.filter((_place, index) => holdsEmptyText(readings[index]))),
  };
}

/** The sparse read of an area reaching past the grid; null for one inside it, which is read whole. */
function sparseReadPastGrid(area: CellArea, source: AreaSource): SparseGrid | null {
  const reach = unitedReach(source.sheetData, source.sourceRows ?? []);
  return isAreaInGrid(area, reach) ? null : sparseCellsOf(area, source, reach);
}

/** A sparse read whose lists a caller may change without touching the one kept. */
const copiedSparseGrid = ({ size, columns, places, values, emptyText }: SparseGrid): SparseGrid => ({
  size,
  columns,
  places: [...places],
  values: [...values],
  emptyText: new Set(emptyText),
});

/** The places of an inside run, left to right. */
const runPlaces = ({ row, firstCol, lastCol }: InsideRun): CellPlace[] =>
  Array.from({ length: lastCol - firstCol + 1 }, (_, offset) => ({ row, col: firstCol + offset }));

/** The places to read of an area whose rows all lie in the grid's rows, cell by cell: a read that skips
 *  blanks visits only the cells inside the rows' lengths. Cheaper than runs when no row lies past the grid. */
const placesWithinRows = (area: CellArea, reach: GridReach, options: RangeReadOptions): CellPlace[] =>
  options.numericOnly || options.skipBlanks === true ? areaCellsInGrid(area, reach) : areaCells(area);

/** One cell read, added to `values` as `options` keep it. The numeric read keeps a number only: a blank
 *  cell dropped keeps SUM unchanged while AVERAGE's denominator and COUNT's tally leave it out.
 *  Every other read keeps each cell in place, so SUMIF's criteria and value ranges stay row-aligned. */
function pushCellRead(values: CellValue[], { cell, rawValue, isBlank }: CellReading, options: RangeReadOptions): void {
  if (options.numericOnly) {
    if (!isEmptyCell(cell) && isRangeNumber(rawValue)) values.push(rawValue);
    return;
  }
  if (options.skipBlanks === true && isBlank) return;
  if (holdsEmptyText({ rawValue, isBlank })) options.emptyText?.push(values.length);
  values.push(options.keepBlanks === true && isBlank ? "" : rawValue);
}

/** `count` places past the grid, added to `values` as one of them reads: every such place is a blank
 *  cell no read can calculate, so one is read for all. A read that leaves blanks out adds none. */
function pushPlacesPastGrid(values: CellValue[], count: number, source: AreaSource, options: RangeReadOptions): void {
  if (options.numericOnly || options.skipBlanks === true) return;
  const pastGrid = Math.max(source.sheetData.length, source.sourceRows?.length ?? 0);
  const { rawValue } = cellReading(source, { row: pastGrid, col: 0 });
  const start = values.length;
  values.length = start + count;
  values.fill(options.keepBlanks === true ? "" : rawValue, start);
}

/** The area's cells as `options` keep them, in reading order. An area reaching below the grid's rows
 *  is read as runs (areaRuns.ts), each run past the grid filled in one step. */
function areaValues(area: CellArea, source: AreaSource, options: RangeReadOptions): CellValue[] {
  const values: CellValue[] = [];
  const reach = unitedReach(source.sheetData, source.sourceRows ?? []);
  const pushPlace = (place: CellPlace): void => pushCellRead(values, cellReading(source, place), options);
  if (area.lastRow < reach.rows) {
    placesWithinRows(area, reach, options).forEach(pushPlace);
    return values;
  }
  areaRuns(area, reach).forEach((run) => {
    if (isInsideRun(run)) runPlaces(run).forEach(pushPlace);
    else pushPlacesPastGrid(values, run.blanks, source, options);
  });
  return values;
}

/** A range's cells as one kind of read keeps them, and the read positions holding a formula's empty text. */
interface AreaRead {
  values: CellValue[];
  emptyText: number[];
}

/** The area's cells as `options` keep them, with where a formula's empty text stands. */
function areaRead(area: CellArea, source: AreaSource, options: RangeReadOptions): AreaRead {
  const emptyText: number[] = [];
  return { values: areaValues(area, source, { ...options, emptyText }), emptyText };
}

/** A range's text and the kind of read made of it, which together name the cells the read gives. */
const readKindKey = (range: string, { numericOnly, keepBlanks = false, skipBlanks = false }: RangeReadOptions): string =>
  JSON.stringify([range, numericOnly, keepBlanks, skipBlanks]);

/** The range as the kept reads see it: its far corner is the cell a spill would have to reach. */
const rangeToRead = (range: string, sheet: OpenSheet, area: CellArea): RangeToRead => ({ range, sheet, corner: { row: area.lastRow, col: area.lastCol } });

/** One read of a range's cells (null when they are not all texts and numbers), the count of undone
 *  probes it was made at, and the indexes built over it. */
interface ValueOnlyRead {
  cells: (string | number)[] | null;
  undone: number;
  index?: () => ExactMatchIndex;
  criteria?: () => CriteriaIndex;
  order?: CriteriaOrderIndex;
}

/** A range kept for `valueOnlyRange`: the far corner a spill would have to reach, its formula cells,
 *  and its latest read. */
interface ValueOnlyEntry {
  corner: CellCoordinates;
  formulaCells: CellCoordinates[];
  read?: ValueOnlyRead;
}

/** A reference's sheet, a place within the reference as a row and column of that sheet, whether the place lies past the
 *  sheet as written and as calculated, and the row (within the reference) from which every place does. */
interface PastReach {
  sheet: OpenSheet;
  at: (rowWithin: number, colWithin: number) => [number, number];
  isPastReach: (rowWithin: number, colWithin: number) => boolean;
  pastRow: () => number;
}

/** Indexes answering "scan every cell", given before a range is asked a second time. */
const SCANNING_LOOKUP: ExactMatchIndex = { position: () => undefined };
const SCANNING_CRITERIA: CriteriaIndex = { candidates: () => undefined };

/** What reading a range needs from the sheet being calculated. */
export interface RangeReadingSources {
  resolveSheetData: (fullRef: string) => ResolvedSheetRef | null;
  /** The rows of the sheet a reference names, as written. */
  sourceSheetOf: (ref: string) => SourceCell[][] | undefined;
  evaluateValue: (formula: string) => FormulaValue;
  /** A formula's value with its blank elements kept (blankElement.ts). */
  evaluateKeepingBlanks: (formula: string) => FormulaValue;
  /** Whether each cell read is noted for finding loops, which a kept read would skip. */
  readsAreTraced: () => boolean;
  /** The calculation's count of undone probes (`ProbeJournal.undoneProbes`). */
  undoneProbes: () => number;
}

/** A range's stored cells as read, or null when one cannot be indexed. */
function readStoredCells(resolved: ResolvedSheetRef): (string | number)[] | null {
  const values = (expandRangeOrCell(resolved.ref) ?? []).map(({ row, col }) => {
    const gridRow = resolved.sheetData[row];
    return resolved.read(gridRow?.[col], gridRow ? { cells: gridRow, row, col } : undefined);
  });
  return values.every(isIndexableCell) ? values : null;
}

/** The range reads a formula's context offers, over the sheet `sources` describes. */
export function rangeReaders({ resolveSheetData, sourceSheetOf, evaluateValue, evaluateKeepingBlanks, readsAreTraced, undoneProbes }: RangeReadingSources) {
  // The cells of a table a call answers where a range is read (`SUM(SORT(A1:A9))`), kept as a
  // range's would be: the numeric read keeps only numbers.
  const calledRangeValues = (call: string, rangeOptions: RangeReadOptions): CellValue[] => calledRangeCells(cellsOf(evaluateKeepingBlanks(call)), rangeOptions);

  const formulaCellsOf = (range: string): CellPlace[] => {
    const resolved = resolveSheetData(range);
    const area = resolved ? rangeOrCellArea(resolved.ref) : null;
    const sourceRows = sourceSheetOf(range);
    if (!area || !sourceRows) return [];
    return areaCellsInGrid(area, reachOf(sourceRows)).filter(({ row, col }) => isFormulaSource(sourceRows[row]?.[col]));
  };
  const keeper = keptRangeReads({ readsAreTraced, undoneProbes, formulaCellsOf });
  const keptAreaReads = keeper<AreaRead>(({ values, emptyText }) => ({ values: [...values], emptyText: [...emptyText] }));
  const keptSparseReads = keeper<SparseGrid | null>((grid) => grid && copiedSparseGrid(grid));

  // The stored cells are read before the refusal, so a loop through the reading cell is still found.
  const refuseAfterStoredCells = (range: string): never => {
    collectRangeValues(range, { numericOnly: false, skipBlanks: true });
    noteLayoutRefusal();
    throw areaReadRefusal(range);
  };

  const collectRangeValues = (range: string, rangeOptions: RangeReadOptions): CellValue[] => {
    if (answersTable(range)) return calledRangeValues(range, rangeOptions);
    const resolved = resolveSheetData(range);
    if (!resolved) throw invalidRefError(range);
    const { sheetData, ref: rangeRef, read, sheet: owner } = resolved;

    const area = rangeOrCellArea(rangeRef);
    if (!area) return [];
    ensureSpillsCovering(owner, area);
    if (refusesAreaRead(area, rangeOptions)) refuseAfterStoredCells(range);

    const source = { sheetData, read, sourceRows: sourceSheetOf(range) };
    const { values, emptyText } = keptAreaReads(readKindKey(range, rangeOptions), rangeToRead(range, owner, area), () => areaRead(area, source, rangeOptions));
    emptyText.forEach((place) => rangeOptions.emptyText?.push(place));
    return values;
  };

  // Helper to get numeric-only range values (legacy behavior)
  const getRangeValues = (range: string): CellValue[] => collectRangeValues(range, { numericOnly: true });

  // The numeric read, a call's blank elements left out rather than read as 0 (COUNT).
  const getRangeNumbersKeepingBlanks = (range: string): CellValue[] =>
    answersTable(range) ? cellsOf(evaluateKeepingBlanks(range)).filter((value) => value !== "" && isRangeNumber(value)) : getRangeValues(range);

  // The table a call answers, one value as a 1×1 table, its blank elements kept.
  const getCalledTableKeepingBlanks = (call: string): CellValue[][] => {
    const value = evaluateKeepingBlanks(call);
    return isCellArray(value) ? value : [[value]];
  };

  // Helper to get raw range values including text
  const getRangeValuesRaw = (range: string): CellValue[] => collectRangeValues(range, { numericOnly: false });

  // Every cell, with a blank one as "" — the raw read gives a blank 0, which a
  // criteria or a pairing cannot tell from a stored 0.
  const getRangeValuesKeepingBlanks = (range: string): CellValue[] => collectRangeValues(range, { numericOnly: false, keepBlanks: true });

  // The blank-keeping read, with where a formula's empty text stands: a criteria tells it from a blank.
  const getCriteriaRangeCells = (range: string): CriteriaCells => {
    if (answersTable(range)) return calledCriteriaCells(cellsOf(evaluateKeepingBlanks(range)));
    const emptyText: number[] = [];
    const values = collectRangeValues(range, { numericOnly: false, keepBlanks: true, emptyText });
    return { values, emptyText: new Set(emptyText) };
  };

  // The cells that are not blank, in reading order: an aggregate skips a blank cell anyway.
  const getFilledRangeValues = (range: string): CellValue[] => collectRangeValues(range, { numericOnly: false, skipBlanks: true });

  // The cells of a range that hold something — a value or a formula, even one answering "" —
  // which is what COUNTA counts. It reads the cells as written: in the calculated grid a
  // formula that answered "" already looks blank.
  // A spilled cell holds a value, so it is filled too.
  const countFilledCells = (range: string): number => {
    const resolved = resolveSheetData(range);
    if (!resolved) throw invalidRefError(range);
    const area = rangeOrCellArea(resolved.ref);
    if (!area) return 0;
    const source = sourceSheetOf(range);
    if (!source) return 0;
    ensureSpillsCovering(resolved.sheet, area);
    return areaCellsInGrid(area, unitedReach(resolved.sheetData, source)).filter(({ row, col }) => {
      const cell = source[row]?.[col];
      return (cell !== undefined && !isEmptyCell(cell)) || resolved.sheet.isSpilled(row, col);
    }).length;
  };

  /** A reference reaching past the sheet, read without listing its blank cells there: each cell inside
   *  the sheet (as written or as calculated) as `getRangeValuesKeepingBlanks` reads it, at its place in
   *  reading order. Null for a range inside the sheet, or anything that is not a reference to a sheet
   *  that exists, which the blank-keeping read takes as it always has. */
  const getSparseRangeValues = (range: string): SparseGrid | null => {
    if (answersTable(range)) return null;
    const resolved = resolveSheetData(range);
    const area = resolved ? rangeOrCellArea(resolved.ref) : null;
    if (!resolved || !area) return null;
    ensureSpillsCovering(resolved.sheet, area);
    const source = { sheetData: resolved.sheetData, read: resolved.read, sourceRows: sourceSheetOf(range) };
    return keptSparseReads(range, rangeToRead(range, resolved.sheet, area), () => sparseReadPastGrid(area, source));
  };

  /** Whether the cell at each place of a range (row and column within it) reads as blank and reading
   *  it calculates nothing: it lies past the sheet as written and as calculated, and no table still to
   *  be calculated could spill there. Asked of the sheet as it stands at each call. Null for anything
   *  that is not a reference to a sheet that exists. */
  const blankPastSheet = (range: string): ((row: number, col: number) => boolean) | null => {
    const past = pastReachOf(range);
    return past && ((rowWithin, colWithin) => past.isPastReach(rowWithin, colWithin) && !past.sheet.spillsPendingReaching(...past.at(rowWithin, colWithin)));
  };

  /** How a reference lies past its sheet, asked of the sheet as it stands. Null as `blankPastSheet`. */
  const pastReachOf = (range: string): PastReach | null => {
    if (answersTable(range)) return null;
    const resolved = resolveSheetData(range);
    const area = resolved ? rangeOrCellArea(resolved.ref) : null;
    if (!resolved || !area) return null;
    const sourceRows = sourceSheetOf(range) ?? [];
    const at = (rowWithin: number, colWithin: number): [number, number] => [area.firstRow + rowWithin, area.firstCol + colWithin];
    const reach = (): GridReach => unitedReach(resolved.sheetData, sourceRows);
    const isPastReach = (rowWithin: number, colWithin: number): boolean => {
      const [[row, col], { rows, rowLength }] = [at(rowWithin, colWithin), reach()];
      return row >= rows || col >= rowLength(row);
    };
    return { sheet: resolved.sheet, at, isPastReach, pastRow: () => Math.max(0, reach().rows - area.firstRow) };
  };

  /** A reference's places past the sheet: those that read as blank and whose reading calculates nothing, though it may
   *  note a read by a table being calculated, so that a read of the first of an area stands for them all
   *  (`readInPlaceOf`); and the row (within it) from
   *  which it lies past the sheet as written and as calculated, asked of the sheet as it stands. On a sheet that does
   *  not exist, every place from the first row: reading any of it is #REF!. Null for anything that is not a reference. */
  const placesPastSheet = (range: string): PlacesPastSheet | null => {
    if (answersTable(range)) return null;
    if (!resolveSheetData(range))
      return rangeOrCellArea(splitSheetReference(range)?.ref ?? range) === null
        ? null
        : { blankAt: () => true, pastRow: () => 0, readInPlaceOf: () => () => undefined };
    const past = pastReachOf(range);
    if (!past) return null;
    const { sheet, at, isPastReach, pastRow } = past;
    const blankAt = (rowWithin: number, colWithin: number): boolean =>
      isPastReach(rowWithin, colWithin) && !sheet.spillsProbedReaching(...at(rowWithin, colWithin));
    const onSheet = ({ top, left, bottom, right }: ReadArea): ReadArea => {
      const [[firstRow, firstCol], [lastRow, lastCol]] = [at(top, left), at(bottom, right)];
      return { top: firstRow, left: firstCol, bottom: lastRow, right: lastCol };
    };
    return { blankAt, pastRow, readInPlaceOf: (areas) => sheet.readInPlaceOf(areas.map(onSheet)) };
  };

  /** A reference's cells row by row, a blank one as "", or the table a call answers (one value as a
   *  1×1 table). A reference to a sheet that does not exist is #REF!. */
  const getRangeGrid = (range: string): CellValue[][] => {
    if (!isSoleReference(range)) {
      const value = evaluateValue(range);
      return isCellArray(value) ? value : [[value]];
    }
    const width = referenceWidth(range);
    return rowsOfWidth(collectRangeValues(range, { numericOnly: false, keepBlanks: true }), width);
  };

  /** A reference's columns; a reference to a sheet that does not exist is #REF!. */
  const referenceWidth = (range: string): number => {
    const resolved = resolveSheetData(range);
    const area = resolved ? rangeOrCellArea(resolved.ref) : null;
    if (!area) throw invalidRefError(range);
    return area.lastCol - area.firstCol + 1;
  };

  /** `getRangeGrid` with where a reference holds a formula's empty text, from the same read; none for a call. */
  const getRangeGridCells = (range: string): GridCells => {
    if (!isSoleReference(range)) return { grid: getRangeGrid(range), emptyText: new Set() };
    const width = referenceWidth(range);
    const emptyText: number[] = [];
    const values = collectRangeValues(range, { numericOnly: false, keepBlanks: true, emptyText });
    return { grid: rowsOfWidth(values, width), emptyText: new Set(emptyText) };
  };

  /** The first row (1-based) of the tall ranges past every sheet they lie on, or null when a range
   *  names no sheet or a table still to be calculated could spill into it. */
  const firstRowPastSheets = ({ ranges, firstRow }: TallRanges): number | null => {
    const pastRows = ranges.map((range) => {
      const resolved = resolveSheetData(range);
      const area = resolved ? rangeOrCellArea(resolved.ref) : null;
      if (!resolved || !area || resolved.sheet.spillsPendingReaching(area.lastRow, area.lastCol)) return null;
      return Math.max(unitedReach(resolved.sheetData, sourceSheetOf(range) ?? []).rows + 1, firstRow);
    });
    if (!pastRows.every((row): row is number => row !== null)) return null;
    const pastRow = Math.max(...pastRows);
    return ranges.every((range) => rowBlankPastSheet(range, pastRow - firstRow)) ? pastRow : null;
  };

  /** Whether every cell of one row of a range (counted within it) is blank past the sheet. */
  const rowBlankPastSheet = (range: string, rowWithin: number): boolean => {
    const blankAt = blankPastSheet(range);
    const bounds = parseRangeBounds(range);
    if (!blankAt || !bounds) return false;
    return Array.from({ length: Math.abs(bounds.endCol - bounds.startCol) + 1 }, (_, col) => col).every((col) => blankAt(rowWithin, col));
  };

  /** The table an expression answers — a lone range as a table argument reads it, a blank cell as 0 — or
   *  null when evaluating it fails. */
  const tableOrNull = (expression: string): CellValue[][] | null => {
    try {
      return isSoleRangeReference(expression) ? rowsOfRange(expression, getRangeValuesRaw) : getRangeGrid(expression);
    } catch (failure) {
      if (isFormulaError(failure)) return null;
      throw failure;
    }
  };

  /** An expression over tall ranges reaching past the sheet that answers row by row (rowLocalExpression.ts),
   *  as a sparse read: evaluated over its ranges cut two rows past the sheet, the rows above kept and the
   *  first past the sheet standing, column by column, for every row below. Two rows, so that an answer
   *  read from no tall range (a single value) is never taken for one row of the ranges. Null for any
   *  other expression.
   *  The cut reads the cells above it in the order the whole read would, calculating, tracing and closing
   *  loops alike; the rows below hold no formula, no spilled cell and no pending table, so reading them
   *  would do nothing. A formula calculated on the way may still spill below the cut, so the sheet must
   *  end where it did once the cut is read. */
  const getRowLocalExpression = (expression: string): SparseGrid | null => {
    const tall = rowLocalTallRanges(expression);
    const pastRow = tall ? firstRowPastSheets(tall) : null;
    if (!tall || pastRow === null || pastRow + 1 >= tall.lastRow) return null;
    const keptRows = pastRow - tall.firstRow;
    const table = tableOrNull(tall.cutAt(pastRow + 1));
    if (firstRowPastSheets(tall) !== pastRow) return null;
    const columns = table?.[0]?.length ?? 0;
    if (!table || table.length !== keptRows + 2 || !table.every((row) => row.length === columns)) return null;
    const values = table.slice(0, keptRows).flat();
    const size = (tall.lastRow - tall.firstRow + 1) * columns;
    return { size, columns, places: values.map((_value, place) => place), values, fillers: table[keptRows] };
  };

  // A range's cells as written are fixed for the calculation, so whether they are all stored values
  // or formulas is decided once per reference text. They are read only when reading them would
  // calculate nothing: no table could still spill into the range, and every formula there is
  // answered. A formula's answer changes after that only when an undone probe takes it back.
  const valueOnlyEntries = new Map<string, ValueOnlyEntry | null>();

  const valueOnlyEntryOf = (range: string, resolved: ResolvedSheetRef): ValueOnlyEntry | null => {
    const area = rangeOrCellArea(resolved.ref);
    const sourceRows = sourceSheetOf(range);
    if (!area || !sourceRows || !isAreaInGrid(area, reachOf(resolved.sheetData))) return null;
    const coords = areaCells(area);
    const sourceAt = ({ row, col }: CellCoordinates): unknown => sourceRows[row]?.[col];
    if (!coords.every((coord) => isStoredValueSource(sourceAt(coord)) || isFormulaSource(sourceAt(coord)))) return null;
    const corner = coords.reduce((far, { row, col }) => ({ row: Math.max(far.row, row), col: Math.max(far.col, col) }), { row: -1, col: -1 });
    return { corner, formulaCells: coords.filter((coord) => isFormulaSource(sourceAt(coord))) };
  };

  /** Whether the latest read still stands: made since the last undone probe, or of no formula. */
  const isReadCurrent = (entry: ValueOnlyEntry): entry is ValueOnlyEntry & { read: ValueOnlyRead } =>
    entry.read !== undefined && (entry.formulaCells.length === 0 || entry.read.undone === undoneProbes());

  /** Whether reading the entry's formula cells would calculate nothing and note no read. A formula
   *  stays answered until an undone probe takes it back, so a current read's cells need no check. */
  const readsCalculateNothing = (entry: ValueOnlyEntry, sheet: OpenSheet): boolean => {
    if (entry.formulaCells.length === 0) return true;
    if (readsAreTraced()) return false;
    return isReadCurrent(entry) || entry.formulaCells.every(({ row, col }) => sheet.isCalculated(row, col));
  };

  /** The entry's read, made again when an undone probe may have changed its cells; undefined when
   *  reading them now would calculate something. */
  const currentRead = (entry: ValueOnlyEntry, resolved: ResolvedSheetRef): ValueOnlyRead | undefined => {
    if (!readsCalculateNothing(entry, resolved.sheet)) return undefined;
    if (!isReadCurrent(entry)) entry.read = { cells: readStoredCells(resolved), undone: undoneProbes() };
    return entry.read;
  };

  const valueOnlyRange = (range: string): ValueOnlyRange | null => {
    if (!isSoleReference(range) || answersTable(range)) return null;
    const resolved = resolveSheetData(range);
    if (!resolved) return null;
    if (!valueOnlyEntries.has(range)) valueOnlyEntries.set(range, valueOnlyEntryOf(range, resolved));
    const entry = valueOnlyEntries.get(range);
    if (!entry || resolved.sheet.spillsPendingReaching(entry.corner.row, entry.corner.col)) return null;
    const read = currentRead(entry, resolved);
    const cells = read?.cells;
    if (!read || !cells) return null;
    return {
      values: cells,
      index: (read.index ??= builtOnSecondUse(() => exactMatchIndex(cells), SCANNING_LOOKUP)),
      criteria: (read.criteria ??= builtOnSecondUse(() => criteriaIndex(cells), SCANNING_CRITERIA)),
      order: () => (read.order ??= criteriaOrderIndex(cells)),
    };
  };

  return {
    getRangeValues,
    getRangeNumbersKeepingBlanks,
    getCalledTableKeepingBlanks,
    getRangeValuesRaw,
    getRangeValuesKeepingBlanks,
    getCriteriaRangeCells,
    getFilledRangeValues,
    getSparseRangeValues,
    blankPastSheet,
    placesPastSheet,
    countFilledCells,
    getRangeGrid,
    getRangeGridCells,
    getRowLocalExpression,
    valueOnlyRange,
  };
}
