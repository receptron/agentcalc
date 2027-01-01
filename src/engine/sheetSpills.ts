/**
 * The tables one opened sheet spills: where each lands, the early calculation that finds whether a table
 * reaches a cell being read, and the undo of one that read a cell still being calculated (spillProbe.ts).
 */
import { endOfRowsUpTo, firstUnsettled } from "./pendingCandidates";
import type { CalculationError, CellValue, FormulaValue, SpreadsheetCell } from "./types";
import type { CellPosition } from "./openSheetTypes";
import type { CellCoordinates } from "./cellCoordinates";
import { isCellArray, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "./cellArray";
import { arrayOperands } from "./arrayExpression";
import { NOT_BLANK, PAST_THE_EDGE } from "./spillRefusal";
import { spillTargets } from "./spillTargets";
import { isEmptyCell } from "./cellEmpty";
import { CALL_NAMES } from "./registry";
import { withIntersectionsResolved } from "./implicitIntersection";
import { withRangeColonSpacesClosed } from "./rangeColonSpaces";
import { spillCandidateText } from "./spillReference";
import { isSureRangeEndFormula } from "./rangeEndChoices";
import { withUppercaseReferences } from "./referenceCase";
import { SPILL_ERROR } from "./spreadsheet-errors";
import { noteReadBy, type ReadTrace } from "./readTrace";
import { blockingCells, tableReachesArea, type CalculationInProgress, type DeferredTable, type ReadArea } from "./spillProbe";
import { knownNotToReach, reachOfAnswer, type TableReach } from "./tableReach";
import type { ExtentReach, SheetExtent } from "./wholeReferences";
import { isSameStamp, type ReadStamp } from "./keptReadStamp";
import { lineBreaksAsSpaces } from "./lineBreaks";

/** A cell a table spilled into, and the formula cell it spilled from. */
export interface SpilledCell {
  row: number;
  col: number;
  anchor: CellCoordinates;
}

/** What the spills of one opened sheet read from it. */
interface SpillSources {
  data: SpreadsheetCell[][];
  calculated: CellPosition["cells"][];
  formulaAt: (row: number, col: number) => string | null;
  reach: Map<string, ReadArea>;
  knownReach: TableReach;
  workbookKey: (row: number, col: number) => string;
  reportError: (error: CalculationError) => void;
  inProgress: CalculationInProgress;
  trace: ReadTrace;
  evaluated: Set<string>;
  calculating: Set<string>;
  resolveFormulaCell: (formulaText: string, position: CellPosition) => CellValue;
  traceKeyOf: (row: number, col: number) => string;
  /** Whether the cell at `row`, `col` is the top-left cell of an array formula's range (arrayFormulaRanges.ts). */
  isArrayFormulaAnchor: (row: number, col: number) => boolean;
}

/** How a formula may answer a table, read from its text: as written, or as one range whose end is an IF or CHOOSE decided
 *  by a written value (rangeEndChoices.ts), which the evaluator replaces by the chosen cell only as it calculates it. */
type Candidacy = "written" | "rangeEnd";

/** How the formula `formula` written at `cell` may answer a table, or null where its text says it answers none. */
function candidacyOf(formula: string, cell: CellCoordinates): Candidacy | null {
  const written = withIntersectionsResolved(withRangeColonSpacesClosed(lineBreaksAsSpaces(formula.substring(1))), cell);
  const scanned = spillCandidateText(withUppercaseReferences(written));
  if (arrayOperands(scanned, CALL_NAMES).length > 0) return "written";
  return isSureRangeEndFormula(formula.substring(1)) ? "rangeEnd" : null;
}

/** Cells read in place of areas, by their key, and the count of cells being calculated they are read at. */
interface StandIns {
  depth: number;
  areas: ReadonlyMap<string, ReadArea>;
}

/** The spills of the opened sheet `sources` describes. */
export function sheetSpills(sources: SpillSources) {
  const {
    data,
    calculated,
    formulaAt,
    reach,
    knownReach,
    workbookKey,
    reportError,
    inProgress,
    trace,
    evaluated,
    calculating,
    resolveFormulaCell,
    traceKeyOf,
    isArrayFormulaAnchor,
  } = sources;
  const { journal, loopReads } = inProgress;
  // The tables whose early calculation was undone, by their cell's key.
  const deferredTables = new Map<string, DeferredTable>();
  // How the formula cell at `row`, `col` may answer a table: an array formula's, or one whose text says so.
  const candidacyAt = (row: number, col: number): Candidacy | null => {
    const formula = formulaAt(row, col);
    if (formula === null) return null;
    return isArrayFormulaAnchor(row, col) ? "written" : candidacyOf(formula, { row, col });
  };
  const candidacies = data.map((dataRow, row) => dataRow.map((_, col) => candidacyAt(row, col)));
  // The formula cells that may answer a table, in reading order.
  const spillCandidates: CellCoordinates[] = candidacies.flatMap((cells, row) => cells.flatMap((candidacy, col) => (candidacy === null ? [] : [{ row, col }])));
  // Told without calculating, a box keeps its written values beside a range end, which may pass no reference at all.
  const mayReachUncalculated = ({ row, col }: CellCoordinates): boolean => candidacies[row]?.[col] === "written";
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
  const pending = { start: 0 };
  const candidatesUpTo = (row: number): CellCoordinates[] => spillCandidates.slice(pending.start, Math.max(pending.start, endOfRowsUpTo(spillCandidates, row)));
  const isEvaluated = ({ row, col }: CellCoordinates): boolean => evaluated.has(`${row},${col}`);
  const ensureSpillsReaching = (row: number, col: number, from: CellCoordinates = { row, col }): void => {
    if (pending.start >= spillCandidates.length) return;
    const area: ReadArea = { top: from.row, left: from.col, bottom: row, right: col };
    const standing = from.row === row && from.col === col ? standInArea(row, col) : null;
    candidatesUpTo(standing?.bottom ?? row).forEach((candidate) => {
      const key = `${candidate.row},${candidate.col}`;
      if (evaluated.has(key)) return;
      // A table spills right and down, so the part of the area it cannot reach changes nothing its read is asked.
      if (standing !== null && onlyNotesReads(key)) return candidate.col > standing.right ? undefined : noteReadWithout(candidate, standing);
      if (candidate.row > row || candidate.col > col) return;
      if (onlyNotesReads(key)) noteReadWithout(candidate, area);
      else if (!knownNotToReach(knownReach, workbookKey(candidate.row, candidate.col), area)) probeTable(candidate, key, area);
    });
    // A table calculated while a probe runs is undone with it if the probe is, so it stays a candidate.
    if (journal.isOpen()) return;
    pending.start = firstUnsettled(spillCandidates, pending.start, isEvaluated);
  };

  const spillsPendingReaching = (row: number, col: number): boolean => candidatesUpTo(row).some((candidate) => candidate.col <= col && !isEvaluated(candidate));
  // A table being calculated, or waiting for cells that are, has not spilled yet: what reads where it may spill reads it.
  const onlyNotesReads = (key: string): boolean => calculating.has(key) || isStillDeferred(key);
  const notesOnly = (candidate: CellCoordinates): boolean => isEvaluated(candidate) || onlyNotesReads(`${candidate.row},${candidate.col}`);
  const spillsProbedReaching = (row: number, col: number): boolean => candidatesUpTo(row).some((candidate) => candidate.col <= col && !notesOnly(candidate));

  // The cells a scan reads in place of an area of cells read alike, and how many cells were being calculated when it
  // set them: a read from a formula that calculation reached further stands for its own cell only.
  const standIns: StandIns = { depth: -1, areas: new Map() };
  const standInArea = (row: number, col: number): ReadArea | null =>
    inProgress.calculating.size === standIns.depth ? (standIns.areas.get(`${row},${col}`) ?? null) : null;

  /** Reads each area's top-left cell in place of the whole area until the answer is called, which puts back those read
   *  in place before; only where no read calculates (`spillsProbedReaching`). */
  const readInPlaceOf = (areas: readonly ReadArea[]): (() => void) => {
    const before = { ...standIns };
    Object.assign(standIns, { depth: inProgress.calculating.size, areas: new Map(areas.map((area) => [`${area.top},${area.left}`, area])) });
    return () => Object.assign(standIns, before);
  };

  const spillsMayReach = (row: number, col: number): boolean =>
    spillCandidates.slice(0, endOfRowsUpTo(spillCandidates, row)).some((candidate) => candidate.col <= col && mayReachUncalculated(candidate));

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

  // A row grows only when a table spills and shrinks only when a probe is undone, so the longest is
  // measured again only when one of those counts moved, not on every whole reference read.
  const longestRow: { stamp: ReadStamp | null; columns: number } = { stamp: null, columns: 0 };
  const longestRowLength = (): number => {
    const stamp: ReadStamp = { undone: journal.undoneProbes(), spilled: spilledCells.size };
    if (longestRow.stamp && isSameStamp(longestRow.stamp, stamp)) return longestRow.columns;
    Object.assign(longestRow, { stamp, columns: calculated.reduce((longest, row) => Math.max(longest, row.length), 0) });
    return longestRow.columns;
  };

  const sheetExtent = (extentReach: ExtentReach = {}): SheetExtent => {
    ensureSpillsReaching(extentReach.lastRow ?? Infinity, extentReach.lastColumn ?? Infinity);
    return { rows: calculated.length, columns: longestRowLength() };
  };

  return {
    spilledCells,
    unspilledTables,
    placeResult,
    ensureSpillsReaching,
    spillsPendingReaching,
    spillsProbedReaching,
    readInPlaceOf,
    spillsMayReach,
    noteCellUndo,
    settleDeferredTables,
    sheetExtent,
  };
}
