/**
 * How a formula of one opened sheet is evaluated: the context the evaluator reads cells and ranges through,
 * and a cell formula's answer with why its table cannot spill.
 */
import { enterCellFormula } from "./drawingOffsetBase";
import { isPermittedOffsetFormula } from "./permittedOffsetFormula";
import { keepsCellOneCellTable, keptCellValue } from "./oneCellLiftFormula";
import { isFormulaError } from "./formulaError";
import { oneCellLiftCount } from "./oneCellLifts";
import { evaluateFormula as evaluateFormulaFn, evaluateKeepingBlanks as evaluateKeepingBlanksFn } from "./evaluator";
import type { CellValue, FormulaValue, RowHiding, SourceCell, SpreadsheetCell } from "./types";
import { scalarOf } from "./cellArray";
import type { TableShape } from "./arrayExpression";
import { isHugeTable, spillRefusal } from "./spillRefusal";
import type { EvaluatorContext } from "./evaluatorContext";
import { isEmptyCell } from "./cellEmpty";
import type { CellCoordinates } from "./cellCoordinates";
import { boundWholeReferences, type BoundFormula, type ExtentReach, type SheetExtent } from "./wholeReferences";
import type { WrittenCell } from "./cellFormatting";
import type { ResolvedSheetRef } from "./openSheetTypes";
import { rangeReaders } from "./rangeReading";
import { withUnreadFallbacksAsBase } from "./drawingFallback";
import { writtenLookupOf } from "./writtenLookup";
import type { ReadTrace } from "./readTrace";
import type { ProbeJournal, ReadArea } from "./spillProbe";
import type { newSparklineRecord } from "./sparklineCells";
import type { newPreferredFormatRecord } from "./preferredFormats";
import type { SpilledCell } from "./sheetSpills";
import type { NameScope } from "./definedNameExpansion";
import type { PivotFound } from "./pivotLookup";

/** What evaluating a formula of one opened sheet reads from it. */
interface EvaluationSources {
  data: SpreadsheetCell[][];
  spilledCells: ReadonlyMap<string, SpilledCell>;
  sheetName: string;
  sheetNames: string[];
  preferDDMMYYYY: boolean;
  monthFirstDates: boolean;
  trace: ReadTrace;
  journal: ProbeJournal;
  cellsBeingCalculated: CellCoordinates[];
  sparklines: ReturnType<typeof newSparklineRecord>;
  preferredFormats: ReturnType<typeof newPreferredFormatRecord>;
  resolveSheetData: (fullRef: string) => ResolvedSheetRef | null;
  sourceSheetOf: (ref: string) => SourceCell[][] | undefined;
  getCellValue: (ref: string) => CellValue;
  isCellEmpty: (ref: string) => boolean;
  mayBeCellEmpty: (ref: string) => boolean;
  writtenValuesOnly: (range: string) => boolean;
  cellFormula: (ref: string) => string | null;
  cellFormat: (ref: string) => string | null;
  writtenCellAt: (ref: string) => WrittenCell | null;
  shownFormatAt: (ref: string, value: number) => string | null;
  extentOf: (name: string | null, readReach?: ExtentReach) => SheetExtent | null;
  sheetExtentOf: (reference: string) => SheetExtent | null;
  spillAreaOf: (ref: string) => ReadArea | null;
  rowHiding: (ref: string) => RowHiding;
  rowHidingRunEnd: (ref: string) => number;
  /** The defined names the sheet's formulas see; null when the workbook defines none. */
  nameScope: NameScope | null;
  pivotTableAt: (ref: string) => PivotFound | null;
}

/** A cell formula's answer, and why its table cannot spill, when that was decided before building it. */
export interface CellAnswer {
  readonly value: FormulaValue;
  readonly refusal: string | null;
}

interface FormulaReading {
  readonly standing: string;
  readonly found: { refusal: string | null };
  readonly context: EvaluatorContext & { readonly keepsOneCellTable: boolean };
}

/** How a formula of the opened sheet `sources` describes is evaluated. */
export function sheetEvaluation(sources: EvaluationSources) {
  const {
    data,
    spilledCells,
    sheetName,
    sheetNames,
    preferDDMMYYYY,
    monthFirstDates,
    trace,
    journal,
    cellsBeingCalculated,
    sparklines,
    preferredFormats,
    resolveSheetData,
    sourceSheetOf,
    getCellValue,
    isCellEmpty,
    mayBeCellEmpty,
    writtenValuesOnly,
    cellFormula,
    cellFormat,
    writtenCellAt,
    shownFormatAt,
    extentOf,
    sheetExtentOf,
    spillAreaOf,
    rowHiding,
    rowHidingRunEnd,
    nameScope,
    pivotTableAt,
  } = sources;

  const {
    getRangeValues,
    getRangeNumbersKeepingBlanks,
    getCalledTableKeepingBlanks,
    getRangeValuesRaw,
    getRangeValuesKeepingBlanks,
    getCriteriaRangeCells,
    getFilledRangeValues,
    getSparseRangeValues,
    getRowLocalExpression,
    blankPastSheet,
    placesPastSheet,
    countFilledCells,
    getRangeGrid,
    getRangeGridCells,
    valueOnlyRange,
  } = rangeReaders({
    resolveSheetData,
    sourceSheetOf,
    evaluateValue: (formula) => evaluateValue(formula),
    evaluateKeepingBlanks: (formula) => evaluateKeepingBlanks(formula),
    readsAreTraced: () => trace.recording,
    undoneProbes: journal.undoneProbes,
  });

  // The sheet as written does not change while it is calculated, so one exact-lookup reading serves every formula. A
  // lookup standing alone in a cell's formula has its own budget of cells, which lookups inside calls cannot spend.
  const cellReading = { lookup: writtenLookupOf(data) };
  const partReading = { lookup: writtenLookupOf(data) };
  const unreadFallbacksAsBase = (formula: string): string => withUnreadFallbacksAsBase(formula, partReading, "anywhere");

  // What a formula is evaluated against; see EvaluatorContext.
  const NO_PASSED_LINES_OF_CELL: ReadonlyMap<string, string> = new Map();
  const passedLinesOfCells: ReadonlyMap<string, string>[] = [];
  const evaluationContext = (): EvaluatorContext => ({
    getCellValue,
    getRangeValues,
    getRangeValuesRaw,
    getRangeValuesKeepingBlanks,
    getCriteriaRangeCells,
    getFilledRangeValues,
    getSparseRangeValues,
    getRowLocalExpression,
    blankPastSheet,
    placesPastSheet,
    countFilledCells,
    evaluateFormula,
    evaluateValue,
    evaluateTable,
    evaluateTableKeepingBlanks,
    evaluateKeepingBlanks,
    getCalledTableKeepingBlanks,
    getRangeNumbersKeepingBlanks,
    getRangeGrid,
    getRangeGridCells,
    valueOnlyRange,
    preferDDMMYYYY,
    monthFirstDates,
    isCellEmpty,
    mayBeCellEmpty,
    writtenValuesOnly,
    currentCell: cellsBeingCalculated.at(-1),
    currentSheet: sheetName,
    cellFormula,
    answeringFormula: (ref) => writtenCellAt(ref)?.formula ?? null,
    cellFormat,
    shownFormatAt,
    sheetNames,
    boundWholeReferences: (reference) => boundWholeReferences(reference, extentOf),
    passedLines: passedLinesOfCells.at(-1),
    sheetExtentOf,
    spillAreaOf,
    rowHiding,
    rowHidingRunEnd,
    pivotTableAt,
    drawSparkline: (chart) => sparklines.draw(cellsBeingCalculated.at(-1), chart),
    attachFormat: (format) => preferredFormats.attach(cellsBeingCalculated.at(-1), format),
    definedNames: nameScope ?? undefined,
    unreadFallbacksAsBase,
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

  /** How a cell formula is read: the text evaluated, its context, and the refusal its table's spill records. Its
   *  passed lines are pushed last, for evaluateAnswer to take off. An array formula's answer (`fitsRange`) is fitted
   *  to its range, so its own shape is never refused. */
  const formulaReading = (answered: string | BoundFormula, anchor: CellCoordinates, fitsRange: boolean, writtenSource: string | null): FormulaReading => {
    const { text: formula, passedLines } = typeof answered === "string" ? { text: answered, passedLines: NO_PASSED_LINES_OF_CELL } : answered;
    const found: { refusal: string | null } = { refusal: null };
    const refusesTable = (shape: TableShape): boolean => {
      if (fitsRange) return false;
      // Listing the taken cells costs a pass over the sheet, so only a table too large to build is
      // checked against them before it is built; a smaller one is checked when it is placed.
      found.refusal = spillRefusal(anchor, shape, isHugeTable(shape) ? takenCells() : undefined);
      return found.refusal !== null;
    };
    const standing = withUnreadFallbacksAsBase(formula, cellReading, "standing alone");
    // Both the written source and the formula as evaluated must permit it, so no rewrite ahead changes what was permitted;
    // the cell's calculation ends it (cellFormulaDepth).
    enterCellFormula(writtenSource !== null && isPermittedOffsetFormula(writtenSource) && isPermittedOffsetFormula(standing));
    const keepsOneCellTable = keepsCellOneCellTable(writtenSource, standing);
    // Every reading while this cell calculates sees its passed lines, and a cell it reads sees its own.
    passedLinesOfCells.push(passedLines);
    const rootFormula = writtenSource === null ? undefined : standing;
    return { standing, found, context: { ...evaluationContext(), refusesTable, rootEvaluation: evaluateAtRoot, rootFormula, keepsOneCellTable } };
  };

  /** A cell formula's answer, and why its table cannot spill from `anchor` when that was decided before building it
   *  (see EvaluatorContext.refusesTable). Read keeping a one-cell table where oneCellLiftFormula.ts permits it; where
   *  that read lifted over a one-cell array and failed or answered an error, read again as before. Both reads are
   *  made in this frame, not a helper's, so a chain of cells holds no more frames per cell. */
  const evaluateAnswer = (answered: string | BoundFormula, anchor: CellCoordinates, fitsRange = false, writtenSource: string | null = null): CellAnswer => {
    const { standing, found, context } = formulaReading(answered, anchor, fitsRange, writtenSource);
    try {
      const liftsBefore = oneCellLiftCount();
      try {
        const kept = keptCellValue(evaluateFormulaFn(standing, context), context.keepsOneCellTable && oneCellLiftCount() !== liftsBefore);
        if (kept !== undefined) return { value: kept, refusal: found.refusal };
      } catch (failure) {
        if (!context.keepsOneCellTable || !isFormulaError(failure) || oneCellLiftCount() === liftsBefore) throw failure;
      }
      found.refusal = null;
      return { value: evaluateFormulaFn(standing, { ...context, keepsOneCellTable: false }), refusal: found.refusal };
    } finally {
      passedLinesOfCells.pop();
    }
  };
  // A formula standing for a cell's whole formula (one element of it over arrays), evaluated as the cell's formula is.
  const evaluateAtRoot = (formula: string): FormulaValue => evaluateFormulaFn(formula, { ...evaluationContext(), rootEvaluation: evaluateAtRoot });
  const evaluateFormula = (formula: string): CellValue => scalarOf(evaluateValue(formula));

  return { evaluateAnswer };
}
