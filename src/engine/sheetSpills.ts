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
import { withUppercaseReferences } from "./referenceCase";
import { SPILL_ERROR } from "./spreadsheet-errors";
import { noteReadBy, type ReadTrace } from "./readTrace";
import { blockingCells, tableReachesArea, type CalculationInProgress, type DeferredTable, type ReadArea } from "./spillProbe";
import { knownNotToReach, reachOfAnswer, type TableReach } from "./tableReach";
import type { ExtentReach, SheetExtent } from "./wholeReferences";
import { isSameStamp, type ReadStamp } from "./keptReadStamp";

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

/** The sources, and what the spills of one opened sheet keep between reads. */
interface SpillState extends SpillSources {
  journal: CalculationInProgress["journal"];
  loopReads: CalculationInProgress["loopReads"];
  /** The tables whose early calculation was undone, by their cell's key. */
  deferredTables: Map<string, DeferredTable>;
  /** The formula cells that may answer a table, in reading order. */
  spillCandidates: CellCoordinates[];
  /** Each spilled cell, by its key, with the cell it spilled from. */
  spilledCells: Map<string, SpilledCell>;
  /** The tables that could not spill, by their cell's key: a spilled range reference to one is #REF!. */
  unspilledTables: Set<string>;
  /** The first candidate not calculated yet, which moves to the end, so a read stops scanning once
   *  every table has spilled. */
  pending: { start: number };
  longestRow: { stamp: ReadStamp | null; columns: number };
}

// Whether the formula cell at `row`, `col` may answer a table: an array formula's, or one whose text says so.
function isSpillCandidate({ formulaAt, isArrayFormulaAnchor }: SpillSources, row: number, col: number): boolean {
  const formula = formulaAt(row, col);
  if (formula === null) return false;
  if (isArrayFormulaAnchor(row, col)) return true;
  const written = withIntersectionsResolved(withRangeColonSpacesClosed(formula.substring(1)), { row, col });
  return arrayOperands(spillCandidateText(withUppercaseReferences(written)), CALL_NAMES).length > 0;
}

// A cell of the calculated grid, the grid grown to hold it when a table spills past the data.
function writeCalculated(state: SpillState, row: number, col: number, value: CellValue): void {
  const { calculated } = state;
  noteCellUndo(state, row, col);
  while (calculated.length <= row) calculated.push([]);
  const cells = calculated[row];
  if (!cells) return;
  while (cells.length < col) cells.push("");
  cells[col] = value;
}

// Something written in the sheet (a value, a formula, one answering "" included) or a table
// already spilled there keeps a table out.
const isSpillTargetTaken = ({ data, spilledCells }: SpillState, row: number, col: number): boolean =>
  !isEmptyCell(data[row]?.[col]) || spilledCells.has(`${row},${col}`);

function unspilled({ unspilledTables, journal }: SpillState, { row, col }: CellCoordinates): CellValue {
  unspilledTables.add(`${row},${col}`);
  journal.note(() => unspilledTables.delete(`${row},${col}`));
  return SPILL_ERROR;
}

/** A table that could not spill from `anchor`, for `reason`: the anchor is #SPILL!. */
function refusedPlacement(state: SpillState, anchor: CellCoordinates, formulaText: string, reason: string): CellValue {
  state.reportError({ cell: anchor, formula: formulaText, error: reason, type: "unknown" });
  return unspilled(state, anchor);
}

/** A candidate's answer placed in the grid: a table spills and its top-left cell is the anchor's
 *  value, or the anchor is #SPILL! when a cell it needs is taken, or when `refusal` says before it
 *  was built why it could not spill. */
function placeResult(
  state: SpillState,
  value: FormulaValue,
  anchor: CellCoordinates,
  formulaText: string,
  readALoop: boolean,
  refusal: string | null,
): CellValue {
  const { reach, workbookKey, spilledCells, journal } = state;
  reach.set(workbookKey(anchor.row, anchor.col), reachOfAnswer(anchor, []));
  if (refusal !== null) return refusedPlacement(state, anchor, formulaText, refusal);
  if (!isCellArray(value)) return value;
  const width = value.reduce((widest, row) => Math.max(widest, row.length), 0);
  if (anchor.row + value.length > MAX_TABLE_ROWS || anchor.col + width > MAX_TABLE_COLUMNS) return refusedPlacement(state, anchor, formulaText, PAST_THE_EDGE);
  const targets = spillTargets(anchor, value);
  if (targets.some(({ row, col }) => isSpillTargetTaken(state, row, col))) return refusedPlacement(state, anchor, formulaText, NOT_BLANK);
  targets.forEach(({ row, col, value: cellValue }) => {
    writeCalculated(state, row, col, cellValue);
    spilledCells.set(`${row},${col}`, { row, col, anchor });
    journal.note(() => spilledCells.delete(`${row},${col}`));
  });
  reach.set(workbookKey(anchor.row, anchor.col), reachOfAnswer(anchor, targets));
  // A table built from a loop's read is that loop's answer, which never spills (#REF!).
  if (!readALoop) noteLoopsThroughTable(state, anchor, targets);
  return value[0]?.[0] ?? SPILL_ERROR;
}

// A table spills right and down, so only a candidate above and to the left can reach a cell. One
// being calculated is skipped: it is what is reading, and cannot have spilled yet.
const candidatesUpTo = ({ spillCandidates, pending }: SpillState, row: number): CellCoordinates[] =>
  spillCandidates.slice(pending.start, Math.max(pending.start, endOfRowsUpTo(spillCandidates, row)));
const isEvaluated = ({ evaluated }: SpillState, { row, col }: CellCoordinates): boolean => evaluated.has(`${row},${col}`);

function ensureSpillsReaching(state: SpillState, row: number, col: number, from: CellCoordinates): void {
  const { spillCandidates, pending, evaluated, calculating, knownReach, workbookKey, journal } = state;
  if (pending.start >= spillCandidates.length) return;
  const area: ReadArea = { top: from.row, left: from.col, bottom: row, right: col };
  candidatesUpTo(state, row).forEach((candidate) => {
    const key = `${candidate.row},${candidate.col}`;
    if (candidate.row > row || candidate.col > col || evaluated.has(key)) return;
    // A table being calculated has not spilled yet: what reads where it may spill reads it.
    if (calculating.has(key) || isStillDeferred(state, key)) noteReadWithout(state, candidate, area);
    else if (!knownNotToReach(knownReach, workbookKey(candidate.row, candidate.col), area)) probeTable(state, candidate, key, area);
  });
  // A table calculated while a probe runs is undone with it if the probe is, so it stays a candidate.
  if (journal.isOpen()) return;
  pending.start = firstUnsettled(spillCandidates, pending.start, (candidate) => isEvaluated(state, candidate));
}

const spillsPendingReaching = (state: SpillState, row: number, col: number): boolean =>
  candidatesUpTo(state, row).some((candidate) => candidate.col <= col && !isEvaluated(state, candidate));

/** A table calculated early. If it read a cell still being calculated before it began, it has no
 *  answer yet: what it changed is undone, and the read goes ahead without it. */
function probeTable(state: SpillState, candidate: CellCoordinates, key: string, area: ReadArea): void {
  const { calculated, formulaAt, inProgress, loopReads, trace, journal, resolveFormulaCell, deferredTables } = state;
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
  noteReadWithout(state, candidate, area);
}

const isStillDeferred = ({ deferredTables, inProgress }: SpillState, key: string): boolean =>
  deferredTables.get(key)?.blockedBy.some((cell) => inProgress.calculating.has(cell)) ?? false;

/** A read that went ahead without the table at `candidate`, which is being calculated or waits for cells that are. */
function noteReadWithout({ deferredTables, trace, journal }: SpillState, candidate: CellCoordinates, area: ReadArea): void {
  const key = `${candidate.row},${candidate.col}`;
  const table = deferredTables.get(key) ?? { blockedBy: [], reads: [] };
  deferredTables.set(key, table);
  table.reads.push({ reader: trace.recording ? (trace.stack.at(-1) ?? null) : null, area });
  journal.note(() => table.reads.pop());
}

/** A table spilling where a read went ahead without it: the reader read the table, which read the
 *  reader, so the two are on a loop. */
function noteLoopsThroughTable({ deferredTables, trace, traceKeyOf }: SpillState, anchor: CellCoordinates, tableCells: readonly CellCoordinates[]): void {
  const reads = deferredTables.get(`${anchor.row},${anchor.col}`)?.reads ?? [];
  reads.forEach(({ reader, area }) => {
    if (!tableReachesArea(tableCells, area)) return;
    trace.closedLoop = true;
    if (reader !== null) noteReadBy(trace, reader, traceKeyOf(anchor.row, anchor.col));
  });
}

/** While a probe runs, a step that puts one cell of the grid back as it is now. */
function noteCellUndo({ journal, calculated }: SpillState, row: number, col: number): void {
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
}

/** Calculates the tables whose early calculation was undone and that nothing calculated since; a
 *  sheet opened only to be read is never walked, and its table may close a loop. */
function settleDeferredTables({ spillCandidates, deferredTables, evaluated, calculated, formulaAt, resolveFormulaCell }: SpillState): boolean {
  const unsettled = spillCandidates.filter(({ row, col }) => deferredTables.has(`${row},${col}`) && !evaluated.has(`${row},${col}`));
  unsettled.forEach(({ row, col }) => {
    const cells = calculated[row];
    const formula = formulaAt(row, col);
    if (cells && formula) resolveFormulaCell(formula, { cells, row, col });
  });
  return unsettled.length > 0;
}

// A row grows only when a table spills and shrinks only when a probe is undone, so the longest is
// measured again only when one of those counts moved, not on every whole reference read.
function longestRowLength({ journal, spilledCells, longestRow, calculated }: SpillState): number {
  const stamp: ReadStamp = { undone: journal.undoneProbes(), spilled: spilledCells.size };
  if (longestRow.stamp && isSameStamp(longestRow.stamp, stamp)) return longestRow.columns;
  Object.assign(longestRow, { stamp, columns: calculated.reduce((longest, row) => Math.max(longest, row.length), 0) });
  return longestRow.columns;
}

function sheetExtent(state: SpillState, extentReach: ExtentReach): SheetExtent {
  const row = extentReach.lastRow ?? Infinity;
  const col = extentReach.lastColumn ?? Infinity;
  ensureSpillsReaching(state, row, col, { row, col });
  return { rows: state.calculated.length, columns: longestRowLength(state) };
}

/** The spills of the opened sheet `sources` describes. */
export function sheetSpills(sources: SpillSources) {
  const { journal, loopReads } = sources.inProgress;
  const spillCandidates: CellCoordinates[] = sources.data.flatMap((dataRow, row) =>
    dataRow.flatMap((_, col) => (isSpillCandidate(sources, row, col) ? [{ row, col }] : [])),
  );
  const state: SpillState = {
    ...sources,
    journal,
    loopReads,
    deferredTables: new Map(),
    spillCandidates,
    spilledCells: new Map(),
    unspilledTables: new Set(),
    pending: { start: 0 },
    longestRow: { stamp: null, columns: 0 },
  };
  return {
    spilledCells: state.spilledCells,
    unspilledTables: state.unspilledTables,
    placeResult: (value: FormulaValue, anchor: CellCoordinates, formulaText: string, readALoop: boolean, refusal: string | null): CellValue =>
      placeResult(state, value, anchor, formulaText, readALoop, refusal),
    ensureSpillsReaching: (row: number, col: number, from: CellCoordinates = { row, col }): void => ensureSpillsReaching(state, row, col, from),
    spillsPendingReaching: (row: number, col: number): boolean => spillsPendingReaching(state, row, col),
    noteCellUndo: (row: number, col: number): void => noteCellUndo(state, row, col),
    settleDeferredTables: (): boolean => settleDeferredTables(state),
    sheetExtent: (extentReach: ExtentReach = {}): SheetExtent => sheetExtent(state, extentReach),
  };
}
