/**
 * Spreadsheet Calculator
 *
 * Core calculation engine with circular reference detection and cross-sheet support
 */

import { displayFormatOf, formatCellForDisplay, type WrittenCell } from "./cellFormatting";
import { spillAreasOf } from "./spillAreas";
import { dateDecision, type DateDecision } from "./dateDisplay";
import { evaluateFormula as evaluateFormulaFn, evaluateKeepingBlanks as evaluateKeepingBlanksFn } from "./evaluator";
import { parseRangeBounds, parseSingleCellRef } from "./formulaRefs";
import type {
  SheetData,
  CellValue,
  CalculatedSheet,
  CalculationError,
  CircularCell,
  FormulaInfo,
  SpreadsheetCell,
  CalculateOptions,
  FormulaValue,
} from "./types";
import { isCellArray, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, scalarOf } from "./cellArray";
import { operatorsAndSeparatorsInPlace } from "./formulaSyntax";
import { formulaTokens } from "./formulaTokens";
import { tokensWithLiteralsAsRead } from "./literalDigits";
import { withOffGridReferencesAsNames } from "./offGridReferences";
import { arrayOperands, type TableShape } from "./arrayExpression";
import { isHugeTable, NOT_BLANK, PAST_THE_EDGE, spillRefusal } from "./spillRefusal";
import type { EvaluatorContext } from "./evaluatorContext";
import { spillTargets } from "./spillTargets";
import { isObj, isRecord } from "./guards";
import { isBlankCell, isEmptyCell } from "./cellEmpty";
import { parseNumericString } from "./numericCoercion";
import { splitSheetReference } from "./sheetReference";
import { sheetNameMatching } from "./sheetNames";
import { withSheetNamedOnceAtEnds } from "./sheetRangeEnds";
import { withRangeChainsOnOneSheet } from "./rangeChainSheets";
import { withRangeChainsBounded } from "./rangeChainBounds";
import { withTrimReferencesAsCalls } from "./trimReferences";
import { withSheetSpansWritten } from "./threeDReferences";
import { CALL_NAMES, functionRegistry } from "./registry";
import type { CellCoordinates } from "./cellCoordinates";
import { boundWholeReferences, type ExtentReach, type SheetExtent } from "./wholeReferences";
import { internalLiterals } from "./stringLiterals";
import { withIntersectionsResolved } from "./implicitIntersection";
import { withIntersectionsWritten } from "./referenceIntersections";
import { withRangeColonSpacesClosed } from "./rangeColonSpaces";
import { spillCandidateText, withSpillReferencesAsCalls } from "./spillReference";
import { withUppercaseReferences } from "./referenceCase";
import { errorMessage } from "./guards";
import { classifyThrownError, invalidRefError, refusedSyntaxError } from "./formulaError";
import { isSpreadsheetErrorValue, REF_ERROR, SPILL_ERROR, SPREADSHEET_ERRORS, spreadsheetError } from "./spreadsheet-errors";
import type { CellPosition, CellReader, OpenSheet, OpenSheets, ResolvedSheetRef } from "./openSheetTypes";
import { preprocessDates, sheetsDateSource } from "./sheetPreparation";
import { isFormulaSource, rangeReaders } from "./rangeReading";
import { cellKey, newReadTrace, noteRead, noteReadBy, tracedLoops, untracedCalculation, type ReadTrace } from "./readTrace";
import { blockingCells, newCalculationInProgress, tableReachesArea, type CalculationInProgress, type DeferredTable, type ReadArea } from "./spillProbe";
import { knownNotToReach, reachOfAnswer, sameReach, type TableReach } from "./tableReach";
import { errorPositionsOf } from "./errorPositions";
import { newSparklineRecord } from "./sparklineCells";

/**
 * Normalize malformed data structures
 * Some models generate flat arrays instead of 2D arrays - fix them
 *
 * @param data - Potentially malformed sheet data
 * @returns Normalized 2D array
 */
export function normalizeData(data: any): SpreadsheetCell[][] {
  // Handle null/undefined
  if (!data) {
    return [];
  }

  // If not an array, wrap in array
  if (!Array.isArray(data)) {
    return [];
  }

  // Empty array
  if (data.length === 0) {
    return [];
  }

  // If data is already a 2D array, return as-is
  if (Array.isArray(data[0])) {
    return data as SpreadsheetCell[][];
  }

  // If data is a flat array of cell objects, convert to 2D by pairing cells
  // Pattern: [cell1, cell2, cell3, cell4] -> [[cell1, cell2], [cell3, cell4]]
  // This handles the case where models output flat arrays instead of rows
  if (isObj(data[0])) {
    const rows: SpreadsheetCell[][] = [];
    for (let i = 0; i < data.length; i += 2) {
      const row = [data[i]];
      if (i + 1 < data.length) {
        row.push(data[i + 1]);
      }
      rows.push(row);
    }
    return rows;
  }

  // Unknown structure - return empty
  console.warn("Unknown data structure in spreadsheet, returning empty:", data);
  return [];
}

// `skipFormatting` is internal, not a public knob: a cross-sheet reference
// computes its target sheet only to READ values, so the display-formatting pass
// is skipped there — a date must stay a serial, not become "03/04/2025" that a
// downstream parseFloat reads as 3 (issue #2332).
type SheetCalculateOptions = CalculateOptions & { skipFormatting?: boolean };

/** A cell a table spilled into, and the formula cell it spilled from. */
interface SpilledCell {
  row: number;
  col: number;
  anchor: CellCoordinates;
}

const formatCodeAt = (cell: unknown): string => (isRecord(cell) && typeof cell["f"] === "string" ? cell["f"] : "");

/**
 * Calculate formulas in a single sheet
 *
 * @param sheet - Sheet data to calculate
 * @param allSheets - All sheets for cross-sheet references
 * @returns Calculated sheet with formulas evaluated
 */
export function calculateSheet(sheet: SheetData, allSheets?: SheetData[], options: SheetCalculateOptions = {}): CalculatedSheet {
  const calculateKnowing = (trace: ReadTrace, knownReach: TableReach): ReachedSheet => {
    const reach = new Map<string, ReadArea>();
    const calculated = openSheet(sheet, allSheets, options, { opened: new Map(), trace, inProgress: newCalculationInProgress(), knownReach, reach }).finish();
    return { calculated, reach };
  };
  const sheetNames = (allSheets ?? [sheet]).map((each) => each.name);
  // Calculated first recording nothing, so a sheet without a loop costs what it did.
  const untraced = untracedCalculation();
  const first = calculateKnowing(untraced, new Map());
  if (!untraced.closedLoop) return first.calculated;
  const settled = settledReach(calculateKnowing, first.reach, MAX_REACH_CALCULATIONS);
  // Loops are found as the first calculation met them, knowing nothing, so a sheet lists every loop
  // its calculation passes through, another sheet's included; the answers are the settled ones.
  const trace = newReadTrace();
  calculateKnowing(trace, new Map());
  if (tracedLoops(trace, sheetNames).length === 0) return settled.calculated;
  const calculateTraced = (laterTrace: ReadTrace): CalculatedSheet => calculateKnowing(laterTrace, settled.reach).calculated;
  return calculatedWithLoops(calculateTraced, trace, sheetNames, MAX_LOOP_CALCULATIONS);
}

/** A calculated sheet, and how far each formula it calculated reached. */
interface ReachedSheet {
  calculated: CalculatedSheet;
  reach: TableReach;
}

/** How many times a sheet whose calculation read a cell a table later spilled into is calculated
 *  again, at most, knowing how far each table reached. */
const MAX_REACH_CALCULATIONS = 4;

/** The sheet calculated again knowing how far each formula reached the last time, until that stays
 *  the same: an early calculation that read where a table spilled only later had answered without
 *  it, and one that cannot reach the cells read now waits for its turn. */
function settledReach(
  calculateKnowing: (trace: ReadTrace, knownReach: TableReach) => ReachedSheet,
  knownReach: TableReach,
  calculationsLeft: number,
): ReachedSheet {
  const next = calculateKnowing(untracedCalculation(), knownReach);
  // A formula the calculation did not need is not calculated: what is known of it stays.
  const learned = new Map([...knownReach, ...next.reach]);
  if (sameReach(learned, knownReach) || calculationsLeft <= 1) return { ...next, reach: learned };
  return settledReach(calculateKnowing, learned, calculationsLeft - 1);
}

/** How many times a sheet with circular references is calculated again, at most, to find them all. */
const MAX_LOOP_CALCULATIONS = 8;

/** The sheet calculated again with every loop cell `earlier` found answering #REF!, as Google Sheets
 *  shows a circular reference: the first calculation read 0 where each loop closed, so its numbers
 *  depend on where it started. A deep loop can stop a calculation before every read is made, so it is
 *  repeated, the reads added up, while that finds loop cells not yet pinned. */
function calculatedWithLoops(
  calculateTraced: (trace: ReadTrace) => CalculatedSheet,
  earlier: ReadTrace,
  sheetNames: string[],
  calculationsLeft: number,
): CalculatedSheet {
  const keysOf = (loops: CircularCell[][]): string[] => loops.flatMap((cells) => cells.map((cell) => cellKey(earlier, cell)));
  const loopCells = new Set(keysOf(tracedLoops(earlier, sheetNames)));
  const trace = newReadTrace(loopCells, earlier);
  const calculated = calculateTraced(trace);
  const loops = tracedLoops(trace, sheetNames);
  const grew = keysOf(loops).some((key) => !loopCells.has(key));
  if (grew && calculationsLeft > 1) return calculatedWithLoops(calculateTraced, trace, sheetNames, calculationsLeft - 1);
  return { ...calculated, circularLoops: loops };
}

/** What every sheet one calculation opens shares: the sheets opened, the reads traced, and the formulas being calculated. */
interface SharedCalculation {
  opened: OpenSheets;
  trace: ReadTrace;
  inProgress: CalculationInProgress;
  /** How far each formula reached in an earlier calculation of the same sheet; empty the first time. */
  knownReach: TableReach;
  /** How far each formula reaches in this one. */
  reach: Map<string, ReadArea>;
}

/** The workbook's sheet names in order (SHEET, SHEETS); the sheet itself is one of them even when no others are given. */
function orderedSheetNames(sheet: SheetData, allSheets: SheetData[] | undefined): string[] {
  const names = (allSheets ?? []).map((each) => each.name);
  return names.includes(sheet.name) ? names : [...names, sheet.name];
}

/** Open `sheet` in `opened`: everything a cell of it needs to be calculated, nothing calculated yet.
 *  `finish` walks every cell and formats it — what calculating the sheet itself means; a sheet opened
 *  only because another one reads it is never finished, just read. */
function openSheet(
  sheet: SheetData,
  allSheets: SheetData[] | undefined,
  options: SheetCalculateOptions,
  calculation: SharedCalculation,
): { finish: () => CalculatedSheet } {
  const { opened, trace, inProgress, knownReach, reach } = calculation;
  const preferDDMMYYYY = options.preferDDMMYYYY ?? false;
  const skipFormatting = options.skipFormatting ?? false;
  // Normalize malformed data structures first
  const normalizedData = normalizeData(sheet.data);

  // Pre-process dates before calculation
  const processedData = preprocessDates(normalizedData, preferDDMMYYYY);

  // Also preprocess all sheets if provided
  const processedAllSheets = allSheets?.map((s) => ({
    ...s,
    data: preprocessDates(normalizeData(s.data), preferDDMMYYYY),
  }));

  const data = processedData;
  const sheetName = sheet.name;
  const sheetNames = orderedSheetNames(sheet, allSheets);
  // The sheet a written name reaches, spelled as the workbook spells it; a name no sheet has is kept.
  const workbookSheetNames = processedAllSheets?.map((each) => each.name) ?? [sheetName];
  const sheetNamed = (written: string): string => sheetNameMatching(workbookSheetNames, written) ?? written;
  const errors: CalculationError[] = [];
  const formulas: FormulaInfo[] = [];

  // Create a copy of the data with calculated values
  const calculated: any[][] = data.map((row) => [...row]);

  // Track cells being calculated to detect circular references
  const calculating = new Set<string>();
  // Cells whose result is already stored in `calculated`, of ANY type. A number
  // check alone missed string/error results, so a cell referenced before the
  // top loop reached it was re-evaluated (and, once formulas can throw, would
  // re-emit its error). Membership here means "read the cached value, do not
  // re-run".
  const evaluated = new Set<string>();
  // The formula cells being calculated, innermost last: a formula reading another cell calculates
  // it in between, so `ROW()` answers for whichever is on top.
  const cellsBeingCalculated: CellCoordinates[] = [];
  const sparklines = newSparklineRecord();
  // What an early calculation of a table changes, on any sheet, so it can be undone (spillProbe.ts).
  const { journal, loopReads } = inProgress;
  // A cell's key across every sheet of the calculation.
  const workbookKey = (row: number, col: number): string => JSON.stringify([sheetName, row, col]);
  /** An error reported, taken back if an early calculation that reported it is undone. */
  const reportError = (error: CalculationError): void => {
    const reportedBefore = errors.length;
    errors.push(error);
    journal.note(() => {
      errors.length = Math.min(errors.length, reportedBefore);
    });
  };
  // The tables whose early calculation was undone, by their cell's key.
  const deferredTables = new Map<string, DeferredTable>();

  // How far a sheet reaches, for bounding `A:A` and `1:1`; null for a sheet that does not exist.
  const extentOf = (name: string | null, readReach?: ExtentReach): SheetExtent | null => {
    const own = name === null ? sheetName : sheetNamed(name);
    const named = own === sheetName ? self : (opened.get(own) ?? openOther(own));
    return named ? named.extent(readReach) : null;
  };

  /** How far the data of the sheet `reference` names reaches, read as far as the reference does. */
  const sheetExtentOf = (reference: string): SheetExtent | null => {
    const bounds = parseRangeBounds(reference);
    const rangeReach = bounds ? { lastRow: bounds.endRow - 1, lastColumn: bounds.endCol } : undefined;
    return extentOf(splitSheetReference(reference)?.sheetName ?? null, rangeReach);
  };

  const formulaAt = (row: number, col: number): string | null => {
    const cell = data[row]?.[col];
    const value = isObj(cell) ? cell.v : undefined;
    return typeof value === "string" && value.startsWith("=") ? value : null;
  };
  // The formula cells that may answer a table, in reading order, decided from their text alone.
  const spillCandidates: CellCoordinates[] = data.flatMap((dataRow, row) =>
    dataRow.flatMap((_, col) => {
      const formula = formulaAt(row, col);
      const written = formula === null ? null : withIntersectionsResolved(withRangeColonSpacesClosed(formula.substring(1)), { row, col });
      return written !== null && arrayOperands(spillCandidateText(withUppercaseReferences(written)), CALL_NAMES).length > 0 ? [{ row, col }] : [];
    }),
  );
  // Each spilled cell, by its key, with the cell it spilled from.
  const spilledCells = new Map<string, SpilledCell>();

  // A cell of the calculated grid, the grid grown to hold it when a table spills past the data.
  const writeCalculated = (row: number, col: number, value: CellValue): void => {
    noteCellUndo(row, col);
    while (calculated.length <= row) calculated.push([]);
    const cells = calculated[row];
    if (!cells) return;
    while (cells.length < col) cells.push("");
    cells[col] = value;
  };

  // Something written in the sheet (a value, a formula, one answering "" included) or a table
  // already spilled there keeps a table out.
  const isSpillTargetTaken = (row: number, col: number): boolean => !isEmptyCell(data[row]?.[col]) || spilledCells.has(`${row},${col}`);

  // The tables that could not spill, by their cell's key: a spilled range reference to one is #REF!.
  const unspilledTables = new Set<string>();
  const unspilled = ({ row, col }: CellCoordinates): CellValue => {
    unspilledTables.add(`${row},${col}`);
    journal.note(() => unspilledTables.delete(`${row},${col}`));
    return SPILL_ERROR;
  };

  /** A table that could not spill from `anchor`, for `reason`: the anchor is #SPILL!. */
  const refusedPlacement = (anchor: CellCoordinates, formulaText: string, reason: string): CellValue => {
    reportError({ cell: anchor, formula: formulaText, error: reason, type: "unknown" });
    return unspilled(anchor);
  };

  /** A candidate's answer placed in the grid: a table spills and its top-left cell is the anchor's
   *  value, or the anchor is #SPILL! when a cell it needs is taken, or when `refusal` says before it
   *  was built why it could not spill. */
  const placeResult = (value: FormulaValue, anchor: CellCoordinates, formulaText: string, readALoop: boolean, refusal: string | null): CellValue => {
    reach.set(workbookKey(anchor.row, anchor.col), reachOfAnswer(anchor, []));
    if (refusal !== null) return refusedPlacement(anchor, formulaText, refusal);
    if (!isCellArray(value)) return value;
    const width = value.reduce((widest, row) => Math.max(widest, row.length), 0);
    if (anchor.row + value.length > MAX_TABLE_ROWS || anchor.col + width > MAX_TABLE_COLUMNS) return refusedPlacement(anchor, formulaText, PAST_THE_EDGE);
    const targets = spillTargets(anchor, value);
    if (targets.some(({ row, col }) => isSpillTargetTaken(row, col))) return refusedPlacement(anchor, formulaText, NOT_BLANK);
    targets.forEach(({ row, col, value: cellValue }) => {
      writeCalculated(row, col, cellValue);
      spilledCells.set(`${row},${col}`, { row, col, anchor });
      journal.note(() => spilledCells.delete(`${row},${col}`));
    });
    reach.set(workbookKey(anchor.row, anchor.col), reachOfAnswer(anchor, targets));
    // A table built from a loop's read is that loop's answer, which never spills (#REF!).
    if (!readALoop) noteLoopsThroughTable(anchor, targets);
    return value[0]?.[0] ?? SPILL_ERROR;
  };

  // A table spills right and down, so only a candidate above and to the left can reach a cell. One
  // being calculated is skipped: it is what is reading, and cannot have spilled yet.
  // The candidates not calculated yet, which shrinks to nothing, so a read stops scanning once
  // every table has spilled.
  const pending = { candidates: spillCandidates };
  const ensureSpillsReaching = (row: number, col: number, from: CellCoordinates = { row, col }): void => {
    if (pending.candidates.length === 0) return;
    const area: ReadArea = { top: from.row, left: from.col, bottom: row, right: col };
    pending.candidates.forEach((candidate) => {
      const key = `${candidate.row},${candidate.col}`;
      if (candidate.row > row || candidate.col > col || evaluated.has(key)) return;
      // A table being calculated has not spilled yet: what reads where it may spill reads it.
      if (calculating.has(key) || isStillDeferred(key)) noteReadWithout(candidate, area);
      else if (!knownNotToReach(knownReach, workbookKey(candidate.row, candidate.col), area)) probeTable(candidate, key, area);
    });
    // A table calculated while a probe runs is undone with it if the probe is, so it stays a candidate.
    if (journal.isOpen()) return;
    pending.candidates = pending.candidates.filter(({ row: candidateRow, col: candidateCol }) => !evaluated.has(`${candidateRow},${candidateCol}`));
  };

  const spillsPendingReaching = (row: number, col: number): boolean =>
    pending.candidates.some((candidate) => candidate.row <= row && candidate.col <= col && !evaluated.has(`${candidate.row},${candidate.col}`));

  /** A table calculated early. If it read a cell still being calculated before it began, it has no
   *  answer yet: what it changed is undone, and the read goes ahead without it. */
  const probeTable = (candidate: CellCoordinates, key: string, area: ReadArea): void => {
    const cells = calculated[candidate.row];
    const formula = formulaAt(candidate.row, candidate.col);
    if (!cells || !formula) return;
    const before = { calculating: new Set(inProgress.calculating), loopReads: loopReads.length, closedLoop: trace.closedLoop };
    const mark = journal.open();
    resolveFormulaCell(formula, { cells, row: candidate.row, col: candidate.col });
    const blockedBy = blockingCells(loopReads.slice(before.loopReads), before.calculating);
    if (blockedBy.length === 0) return journal.keep();
    journal.undo(mark);
    loopReads.length = before.loopReads;
    trace.closedLoop = before.closedLoop;
    deferredTables.set(key, { blockedBy, reads: deferredTables.get(key)?.reads ?? [] });
    noteReadWithout(candidate, area);
  };

  const isStillDeferred = (key: string): boolean => deferredTables.get(key)?.blockedBy.some((cell) => inProgress.calculating.has(cell)) ?? false;

  /** A read that went ahead without the table at `candidate`, which is being calculated or waits for cells that are. */
  const noteReadWithout = (candidate: CellCoordinates, area: ReadArea): void => {
    const key = `${candidate.row},${candidate.col}`;
    const table = deferredTables.get(key) ?? { blockedBy: [], reads: [] };
    deferredTables.set(key, table);
    table.reads.push({ reader: trace.recording ? (trace.stack.at(-1) ?? null) : null, area });
    journal.note(() => table.reads.pop());
  };

  /** A table spilling where a read went ahead without it: the reader read the table, which read the
   *  reader, so the two are on a loop. */
  const noteLoopsThroughTable = (anchor: CellCoordinates, tableCells: readonly CellCoordinates[]): void => {
    const reads = deferredTables.get(`${anchor.row},${anchor.col}`)?.reads ?? [];
    reads.forEach(({ reader, area }) => {
      if (!tableReachesArea(tableCells, area)) return;
      trace.closedLoop = true;
      if (reader !== null) noteReadBy(trace, reader, traceKeyOf(anchor.row, anchor.col));
    });
  };

  /** While a probe runs, a step that puts one cell of the grid back as it is now. */
  const noteCellUndo = (row: number, col: number): void => {
    if (!journal.isOpen()) return;
    const gridLength = calculated.length;
    const rowLength = calculated[row]?.length ?? 0;
    const previous: unknown = calculated[row]?.[col];
    journal.note(() => {
      calculated.length = Math.min(calculated.length, gridLength);
      const cells = calculated[row];
      if (!cells) return;
      cells[col] = previous;
      cells.length = rowLength;
    });
  };

  /** Calculates the tables whose early calculation was undone and that nothing calculated since; a
   *  sheet opened only to be read is never walked, and its table may close a loop. */
  const settleDeferredTables = (): boolean => {
    const unsettled = spillCandidates.filter(({ row, col }) => deferredTables.has(`${row},${col}`) && !evaluated.has(`${row},${col}`));
    unsettled.forEach(({ row, col }) => {
      const cells = calculated[row];
      const formula = formulaAt(row, col);
      if (cells && formula) resolveFormulaCell(formula, { cells, row, col });
    });
    return unsettled.length > 0;
  };

  const sheetExtent = (extentReach: ExtentReach = {}): SheetExtent => {
    ensureSpillsReaching(extentReach.lastRow ?? Infinity, extentReach.lastColumn ?? Infinity);
    return { rows: calculated.length, columns: calculated.reduce((longest, row) => Math.max(longest, row.length), 0) };
  };

  const isSheetName = (name: string): boolean => sheetNameMatching(sheetNames, name) !== null;

  /** A cell formula's body as Excel reads it: spaces beside a range's `:` dropped, a number literal past 15 significant digits cut to 15,
   *  refused (#ERROR!) where an operator or separator is out of place, a trim-range reference as its TRIMRANGE call, a chain of three or more references as
   *  its bounding rectangle, a range chain on the sheet one of its parts names, a reference past the grid as
   *  `#NAME?`, and an intersection of written references as their overlap. */
  const readAsExcel = (typedBody: string): string => {
    const typedTokens = formulaTokens(typedBody, SPREADSHEET_ERRORS);
    const writtenBody = withRangeColonSpacesClosed(typedBody, typedTokens);
    const writtenTokens = writtenBody === typedBody ? typedTokens : formulaTokens(writtenBody, SPREADSHEET_ERRORS);
    if (!operatorsAndSeparatorsInPlace(writtenBody, writtenTokens)) throw refusedSyntaxError();
    const literalTokens = tokensWithLiteralsAsRead(writtenTokens);
    const literalBody = literalTokens === writtenTokens ? writtenBody : literalTokens.map((token) => token.text).join("");
    const formulaBody = withTrimReferencesAsCalls(literalBody, literalTokens);
    const tokens = formulaBody === literalBody ? literalTokens : formulaTokens(formulaBody, SPREADSHEET_ERRORS);
    const bounded = withRangeChainsBounded(formulaBody, { own: sheetName, isSheetName }, tokens);
    const boundedTokens = bounded === formulaBody ? tokens : formulaTokens(bounded, SPREADSHEET_ERRORS);
    const chained = withRangeChainsOnOneSheet(bounded, isSheetName, boundedTokens);
    const chainedTokens = chained === bounded ? boundedTokens : formulaTokens(chained, SPREADSHEET_ERRORS);
    const named = withOffGridReferencesAsNames(chained, (name) => functionRegistry.hasFunction(name), chainedTokens);
    return withIntersectionsWritten(named, sheetName, named === chained ? chainedTokens : undefined);
  };

  // Evaluate one formula cell, guarding circular references, caching the result,
  // and turning a thrown failure into a typed errors[] entry plus the Excel
  // error value in the cell — never a swallowed bare string/number (#2359).
  const resolveFormulaCell = (formulaText: string, { cells, row, col }: CellPosition): CellValue => {
    const positionKey = `${row},${col}`;
    const tracedKey = trace.recording ? traceKeyOf(row, col) : null;
    if (tracedKey !== null && trace.loopCells.has(tracedKey)) return answerLoopCell(formulaText, { cells, row, col });
    if (calculating.has(positionKey)) {
      loopReads.push(workbookKey(row, col));
      trace.closedLoop = true;
      reportError({ cell: { row, col }, formula: formulaText, error: "Circular reference detected", type: "circular" });
      return 0;
    }
    if (evaluated.has(positionKey)) return cells[col];
    calculating.add(positionKey);
    inProgress.calculating.add(workbookKey(row, col));
    const loopReadsAtStart = loopReads.length;
    noteCellUndo(row, col);
    journal.note(() => evaluated.delete(positionKey));
    cellsBeingCalculated.push({ row, col });
    if (tracedKey !== null) trace.stack.push(tracedKey);
    try {
      // drop the leading "="; the literals are read as Excel writes them
      const written = withIntersectionsResolved(readAsExcel(formulaText.substring(1)), { row, col });
      const body = withSheetSpansWritten(withSheetNamedOnceAtEnds(withUppercaseReferences(written)), sheetNames);
      const { value, refusal } = evaluateAnswer(withSpillReferencesAsCalls(internalLiterals(boundWholeReferences(body, extentOf))), { row, col });
      const result = placeResult(value, { row, col }, formulaText, loopReads.length > loopReadsAtStart, refusal);
      cells[col] = result;
      return result;
    } catch (error) {
      reach.set(workbookKey(row, col), reachOfAnswer({ row, col }, []));
      const { type, display } = classifyThrownError(error);
      reportError({ cell: { row, col }, formula: formulaText, error: errorMessage(error), type });
      // The error VALUE, not its text: a cell that reads this one must see a
      // real error, and the display pass renders it back to `#DIV/0!`.
      const errorValue = spreadsheetError(display);
      cells[col] = errorValue;
      return errorValue;
    } finally {
      if (tracedKey !== null) trace.stack.pop();
      cellsBeingCalculated.pop();
      calculating.delete(positionKey);
      inProgress.calculating.delete(workbookKey(row, col));
      evaluated.add(positionKey);
    }
  };

  const traceKeyOf = (row: number, col: number): string => cellKey(trace, { sheet: sheetName, row, col });

  /** A cell on a circular reference: #REF!, reported once, never calculated. */
  const answerLoopCell = (formulaText: string, { cells, row, col }: CellPosition): CellValue => {
    if (!evaluated.has(`${row},${col}`)) {
      reportError({ cell: { row, col }, formula: formulaText, error: "Circular reference: the cell is part of a loop", type: "circular" });
      noteCellUndo(row, col);
      journal.note(() => evaluated.delete(`${row},${col}`));
      evaluated.add(`${row},${col}`);
      cells[col] = REF_ERROR;
    }
    return REF_ERROR;
  };

  /** A read of a cell, for finding loops: of the formula there, or of the formula whose table spilled there. */
  const noteReadAt = (row: number, col: number): void => {
    if (isFormulaSource(data[row]?.[col])) noteRead(trace, traceKeyOf(row, col));
    const spilledFrom = spilledCells.get(`${row},${col}`)?.anchor;
    if (spilledFrom) noteRead(trace, traceKeyOf(spilledFrom.row, spilledFrom.col));
  };

  const isCalculatedFormula = ({ row, col }: CellPosition): boolean => evaluated.has(`${row},${col}`) && isFormulaSource(data[row]?.[col]);

  // Helper to extract raw value from cell with recursive formula evaluation
  const getRawValue = (cell: any, position?: CellPosition): CellValue => {
    if (trace.recording && position) noteReadAt(position.row, position.col);
    // A formula already calculated holds its answer, which reads as it was answered: its "" stays
    // "" and its text "1,200" stays text, as they read before it was calculated.
    if (position && isCalculatedFormula(position)) return cell;

    // Handle null/undefined cells - treat as 0
    if (cell === null || cell === undefined) return 0;

    // An already-calculated cell can hold a formula error; it stays an error.
    if (isSpreadsheetErrorValue(cell)) return cell;

    if (typeof cell === "number") return cell;

    // Text that is a number as typed ("1,200", "25%", "$1,000") reads as that number; any other text
    // stays text — "2023-01" is not 2023, and "Tokyo, Japan" is not 0. An empty string is 0.
    if (typeof cell === "string") {
      if (cell.trim() === "") return 0;
      return parseNumericString(cell) ?? cell;
    }

    // Handle new cell format {v, f}; a cell without `v` holds nothing.
    if (isObj(cell)) {
      const value = "v" in cell ? cell.v : undefined;
      // If value is a string starting with "=", it's a formula
      if (typeof value === "string" && value.startsWith("=")) {
        // Only evaluatable when we know the cell's position (for recursion +
        // circular tracking); otherwise treat as 0.
        return position ? resolveFormulaCell(value, position) : 0;
      }
      // The walk copies a plain `v` into the grid as it is, so it is read by the same rules here: a
      // cell the formula reaches before the walk does reads as it will after ("5%" as 0.05, null as 0).
      return getRawValue(value);
    }

    // Try to parse cell as number, but preserve strings
    const num = parseFloat(cell);
    return isNaN(num) ? cell : num;
  };

  // Resolve a possibly cross-sheet reference to the grid it reads from. Another sheet is opened in
  // the same calculation (once) and read cell by cell; null means the named sheet does not exist — the
  // caller picks the terminal action (#REF! for a single cell, [] for a range). Values read across
  // sheets are RAW: an opened sheet is never formatted, so a date reads as its serial, not "03/04/2025".
  const resolveSheetData = (fullRef: string): ResolvedSheetRef | null => {
    const qualified = splitSheetReference(fullRef);
    if (!qualified) return { sheetData: calculated, ref: fullRef, read: getRawValue, sheet: self };
    const name = sheetNamed(qualified.sheetName);
    const target = opened.get(name) ?? openOther(name);
    return target ? { sheetData: target.calculated, ref: qualified.ref, read: target.read, sheet: target } : null;
  };

  const openOther = (name: string): OpenSheet | null => {
    const targetSheet = processedAllSheets?.find((s) => s.name === name);
    if (!targetSheet || !targetSheet.data) return null;
    openSheet(targetSheet, processedAllSheets, { preferDDMMYYYY, skipFormatting: true }, calculation);
    return opened.get(name) ?? null;
  };

  /** The grid cell a reference names, with its position and its sheet's reader; null outside the grid. */
  const locateCell = (ref: string): { cell: unknown; position: CellPosition; read: CellReader } | null => {
    const resolved = resolveSheetData(ref);
    if (!resolved) throw invalidRefError(ref); // Sheet not found → #REF!
    const { sheetData, ref: cellRef, read, sheet: owner } = resolved;

    // `$` symbols and the A1 shape are parsed by the shared single-cell reader.
    const coord = parseSingleCellRef(cellRef);
    if (!coord) return null;

    const { row, col } = coord;
    owner.ensureSpillsReaching(row, col);
    const gridRow = row >= 0 ? sheetData[row] : undefined;
    if (!gridRow || col < 0 || col >= gridRow.length) return null;

    return { cell: gridRow[col], position: { cells: gridRow, row, col }, read };
  };

  // Helper to get cell value by reference (e.g., "B2", "$B$2", or "'Sheet1'!B2")
  const getCellValue = (ref: string): CellValue => {
    const located = locateCell(ref);
    return located ? located.read(located.cell, located.position) : 0;
  };

  /** Whether a reference names a cell that holds nothing — outside the grid included. A formula
   *  cell is never empty, whatever it answers (`=""` and `=" "` included), as in Excel; it is told
   *  by the sheet as written, which no calculation changes, so the answer does not depend on order. */
  const isCellEmpty = (ref: string): boolean => {
    const located = locateCell(ref);
    if (located === null) return true;
    if (isFormulaSource(sourceSheetOf(ref)?.[located.position.row]?.[located.position.col])) return false;
    return isBlankCell(located.cell);
  };

  /** The rows of the sheet a reference names, as written. */
  const sourceSheetOf = (ref: string): SpreadsheetCell[][] | undefined => {
    const written = splitSheetReference(ref)?.sheetName;
    const name = written === undefined ? sheetName : sheetNamed(written);
    return name === sheetName ? data : processedAllSheets?.find((other) => other.name === name)?.data;
  };

  /** The formula a referenced cell holds as written, or null for a value, a blank or no cell. */
  const cellFormula = (ref: string): string | null => {
    const located = locateCell(ref);
    if (located === null) return null;
    const source: unknown = sourceSheetOf(ref)?.[located.position.row]?.[located.position.col];
    return isRecord(source) && typeof source["v"] === "string" && isFormulaSource(source) ? source["v"] : null;
  };

  /** The number format a referenced cell is written with, or null for none. */
  const cellFormat = (ref: string): string | null => {
    const located = locateCell(ref);
    if (located === null) return null;
    const source: unknown = sourceSheetOf(ref)?.[located.position.row]?.[located.position.col];
    return isRecord(source) && typeof source["f"] === "string" ? source["f"] : null;
  };

  // Decided from the sheets as written, which calculating does not change, so one serves throughout.
  const showsDateFor = dateDecision(sheetsDateSource([{ name: sheetName, data }, ...(processedAllSheets ?? []).filter((other) => other.name !== sheetName)]));

  /** A referenced cell as written; a cell a table spilled into on this sheet takes its anchor's
   *  formula, and its anchor's format where it has none, as the display pass shows it. */
  const writtenCellAt = (ref: string): WrittenCell | null => {
    const located = locateCell(ref);
    if (located === null) return null;
    const { row, col } = located.position;
    const cell: unknown = sourceSheetOf(ref)?.[row]?.[col];
    const anchor = sourceSheetOf(ref) === data ? spilledCells.get(`${row},${col}`)?.anchor : undefined;
    if (anchor !== undefined) return { format: formatCodeAt(cell) || formatCodeAt(data[anchor.row]?.[anchor.col]), formula: formulaAt(anchor.row, anchor.col) };
    return { format: formatCodeAt(cell), formula: isRecord(cell) && typeof cell["v"] === "string" && isFormulaSource(cell) ? cell["v"] : null };
  };

  /** The format `value` shows in at a referenced cell, as the display pass decides it, or null for none. */
  const shownFormatAt = (ref: string, value: number): string | null => {
    const written = writtenCellAt(ref);
    if (written === null) return null;
    const refSheet = splitSheetReference(ref)?.sheetName;
    const showsDate = written.formula !== null && showsDateFor(written.formula, refSheet === undefined ? sheetName : sheetNamed(refSheet));
    return displayFormatOf(written, value, showsDate, preferDDMMYYYY);
  };

  /** The area the formula at a one-cell reference answered into, calculating it first (OpenSheet.answeredArea);
   *  null for a value, a blank, or a reference that is not one cell. */
  const spillAreaOf = (ref: string): ReadArea | null => {
    const resolved = cellFormula(ref) === null ? null : resolveSheetData(ref);
    const coord = resolved ? parseSingleCellRef(resolved.ref) : null;
    if (!resolved || !coord) return null;
    getCellValue(ref);
    return resolved.sheet.answeredArea(coord.row, coord.col);
  };

  const {
    getRangeValues,
    getRangeNumbersKeepingBlanks,
    getCalledTableKeepingBlanks,
    getRangeValuesRaw,
    getRangeValuesKeepingBlanks,
    getCriteriaRangeCells,
    getFilledRangeValues,
    getSparseRangeValues,
    blankPastSheet,
    countFilledCells,
    getRangeGrid,
    valueOnlyRange,
  } = rangeReaders({
    resolveSheetData,
    sourceSheetOf,
    evaluateValue: (formula) => evaluateValue(formula),
    evaluateKeepingBlanks: (formula) => evaluateKeepingBlanks(formula),
    readsAreTraced: () => trace.recording,
    undoneProbes: journal.undoneProbes,
  });

  // What a formula is evaluated against; see EvaluatorContext.
  const evaluationContext = (): EvaluatorContext => ({
    getCellValue,
    getRangeValues,
    getRangeValuesRaw,
    getRangeValuesKeepingBlanks,
    getCriteriaRangeCells,
    getFilledRangeValues,
    getSparseRangeValues,
    blankPastSheet,
    countFilledCells,
    evaluateFormula,
    evaluateValue,
    evaluateTable,
    evaluateTableKeepingBlanks,
    evaluateKeepingBlanks,
    getCalledTableKeepingBlanks,
    getRangeNumbersKeepingBlanks,
    getRangeGrid,
    valueOnlyRange,
    preferDDMMYYYY,
    isCellEmpty,
    currentCell: cellsBeingCalculated.at(-1),
    currentSheet: sheetName,
    cellFormula,
    answeringFormula: (ref) => writtenCellAt(ref)?.formula ?? null,
    cellFormat,
    shownFormatAt,
    sheetNames,
    boundWholeReferences: (reference) => boundWholeReferences(reference, extentOf),
    sheetExtentOf,
    spillAreaOf,
    drawSparkline: (chart) => sparklines.draw(cellsBeingCalculated.at(-1), chart),
  });

  // Evaluate a formula with context: its value, a table included, and where one value is needed,
  // the one a table stands for (scalarOf).
  const evaluateValue = (formula: string): FormulaValue => evaluateFormulaFn(formula, evaluationContext());
  const evaluateTable = (formula: string): FormulaValue => evaluateFormulaFn(formula, { ...evaluationContext(), keepsOneCellTable: true });
  const evaluateKeepingBlanks = (formula: string): FormulaValue => evaluateKeepingBlanksFn(formula, evaluationContext());
  const evaluateTableKeepingBlanks = (formula: string): FormulaValue => evaluateKeepingBlanksFn(formula, { ...evaluationContext(), keepsOneCellTable: true });

  // The cells holding something a table would have to spill over: written ones, and spilled ones.
  const takenCells = (): CellCoordinates[] => [
    ...data.flatMap((cells, row) => cells.flatMap((cell, col) => (isEmptyCell(cell) ? [] : [{ row, col }]))),
    ...Array.from(spilledCells.values(), ({ row, col }) => ({ row, col })),
  ];

  /** A cell formula's answer, and why its table cannot spill from `anchor` when that was decided
   *  before building it (see EvaluatorContext.refusesTable). */
  const evaluateAnswer = (formula: string, anchor: CellCoordinates): { value: FormulaValue; refusal: string | null } => {
    const found: { refusal: string | null } = { refusal: null };
    const refusesTable = (shape: TableShape): boolean => {
      // Listing the taken cells costs a pass over the sheet, so only a table too large to build is
      // checked against them before it is built; a smaller one is checked when it is placed.
      found.refusal = spillRefusal(anchor, shape, isHugeTable(shape) ? takenCells() : undefined);
      return found.refusal !== null;
    };
    const value = evaluateFormulaFn(formula, { ...evaluationContext(), refusesTable, rootEvaluation: evaluateAtRoot });
    return { value, refusal: found.refusal };
  };
  // A formula standing for a cell's whole formula (one element of it over arrays), evaluated as the cell's formula is.
  const evaluateAtRoot = (formula: string): FormulaValue => evaluateFormulaFn(formula, { ...evaluationContext(), rootEvaluation: evaluateAtRoot });
  const evaluateFormula = (formula: string): CellValue => scalarOf(evaluateValue(formula));

  // Compute one cell into its calculated row. A cell not in {v, f} format is
  // left as-is (it is already a plain value).
  const calculateCell = (originalCell: SpreadsheetCell, position: CellPosition): void => {
    // A blank cell a table spilled into holds the spilled value, which copying the cell would erase.
    if (spilledCells.has(`${position.row},${position.col}`)) return;
    if (!isObj(originalCell) || !("v" in originalCell)) return;
    const value = originalCell.v;

    // A plain value is copied through, so range evaluation reads it.
    if (typeof value !== "string" || !value.startsWith("=")) {
      position.cells[position.col] = value;
      return;
    }

    const info: FormulaInfo = {
      cell: { row: position.row, col: position.col },
      formula: value,
      dependencies: [], // not tracked: recalculation follows references as it reads them
      result: 0, // Will be updated below
    };
    formulas.push(info);
    // Route through the protected path so a thrown failure is classified into
    // errors[] instead of escaping this walk, and a cell already resolved via
    // another formula's recursion is read from cache (#2359).
    info.result = resolveFormulaCell(value, position);
    // Store result as-is (formatting will be applied at the end)
    position.cells[position.col] = info.result;
  };

  // Walk every cell of the grid. `calculated` is built as a row-for-row copy of
  // `data` and never resized, so a missing row cannot happen; skipping one keeps
  // the walk total rather than asserting the invariant at each cell.
  const forEachCell = (visit: (originalCell: SpreadsheetCell, position: CellPosition) => void): void => {
    data.forEach((dataRow, row) => {
      const cells = calculated[row];
      if (!cells) return;
      dataRow.forEach((originalCell, col) => visit(originalCell, { cells, row, col }));
    });
  };

  /** A spilled cell is shown as its anchor's formula would show it there: in the cell's own format
   *  where the sheet gives it one, else the anchor's, and as a date when the anchor's formula is one. */
  const formatSpilledCell = ({ row, col, anchor }: SpilledCell, showsDateAt: DateDecision): void => {
    const cells = calculated[row];
    if (!cells) return;
    const formula = formulaAt(anchor.row, anchor.col) ?? "";
    const format = formatCodeAt(data[row]?.[col]) || formatCodeAt(data[anchor.row]?.[anchor.col]);
    const showsDate = showsDateAt(formula, sheetName);
    cells[col] = formatCellForDisplay({ v: formula, f: format }, cells[col], preferDDMMYYYY, showsDate);
  };

  const self: OpenSheet = {
    calculated,
    read: getRawValue,
    ensureSpillsReaching,
    spillsPendingReaching,
    isCalculated: (row, col) => evaluated.has(`${row},${col}`),
    isSpilled: (row, col) => spilledCells.has(`${row},${col}`),
    extent: sheetExtent,
    answeredArea: (row, col) => (unspilledTables.has(`${row},${col}`) ? null : (reach.get(workbookKey(row, col)) ?? null)),
    settleDeferredTables,
  };
  // Opened before anything is calculated, so a sheet that reads this one back finds it here.
  opened.set(sheetName, self);

  /** The deferred tables of every other sheet opened, until settling one defers no more. */
  const settleOtherSheets = (): void => {
    const others = [...opened.values()].filter((other) => other !== self);
    if (others.map((other) => other.settleDeferredTables()).some(Boolean)) settleOtherSheets();
  };

  const finish = (): CalculatedSheet => {
    // Process all cells and calculate formulas; formatting comes at the end. A formula already
    // evaluated — through another formula, on this sheet or from another — is read back from its
    // cell by resolveFormulaCell, not run again, and is still listed in `formulas`.
    forEachCell(calculateCell);
    settleOtherSheets();

    // Final display-formatting pass: turn raw serials into presentation strings.
    // Skipped when this sheet is computed only to resolve a cross-sheet reference,
    // so the referencing cell reads the underlying value, not a display string.
    const errorPositions = skipFormatting ? undefined : errorPositionsOf(calculated);
    const shownSparklines = skipFormatting ? [] : sparklines.shown(calculated);
    const spills = spillAreasOf(spilledCells.values());
    if (!skipFormatting) {
      forEachCell((originalCell, { cells, col }) => {
        const source = isObj(originalCell) && typeof originalCell.v === "string" ? originalCell.v : "";
        const isFormula = source.startsWith("=");
        const showsDate = isFormula && showsDateFor(source, sheetName);
        cells[col] = formatCellForDisplay(originalCell, cells[col], preferDDMMYYYY, showsDate);
      });
      spilledCells.forEach((spilled) => formatSpilledCell(spilled, showsDateFor));
    }

    return {
      name: sheetName,
      data: calculated,
      formulas,
      errors,
      ...(errorPositions ? { errorPositions } : {}),
      ...(shownSparklines.length > 0 ? { sparklines: shownSparklines } : {}),
      ...(spills.length > 0 ? { spills } : {}),
    };
  };
  return { finish };
}

/**
 * Calculate all sheets in a workbook
 *
 * @param sheets - Array of sheets to calculate
 * @returns Array of calculated sheets
 */
export function calculateWorkbook(sheets: SheetData[], options: CalculateOptions = {}): CalculatedSheet[] {
  return sheets.map((sheet) => calculateSheet(sheet, sheets, options));
}
