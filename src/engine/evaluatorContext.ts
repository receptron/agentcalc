// What a formula is evaluated against: reading cells and ranges, evaluating a nested formula, and
// where the formula is.

import type { ValueOnlyRange } from "./valueOnlyRange";
import type { CellCoordinates } from "./cellCoordinates";
import type { CellValue, FormulaValue, RowHiding } from "./types";
import type { CriteriaCells, GridCells, SparseGrid } from "./sparseCells";
import type { TableShape } from "./arrayExpression";
import type { ReadArea } from "./spillProbe";
import type { PivotFound } from "./pivotLookup";
import type { SparklineChart } from "./functions/sparklineChart";
import type { SheetExtent } from "./wholeReferences";
import type { NameScope } from "./definedNameExpansion";
import type { PlacesPastSheet } from "./subtotalRanges";

/**
 * Evaluation context for formulas
 */
export interface EvaluatorContext {
  getCellValue: (ref: string) => CellValue;
  getRangeValues: (range: string) => CellValue[];
  getRangeValuesRaw?: ((range: string) => CellValue[]) | undefined;
  getRangeValuesKeepingBlanks?: ((range: string) => CellValue[]) | undefined;
  getFilledRangeValues?: ((range: string) => CellValue[]) | undefined;
  getCriteriaRangeCells?: ((range: string) => CriteriaCells) | undefined;
  getSparseRangeValues?: ((range: string) => SparseGrid | null) | undefined;
  /** An expression over tall ranges past the sheet answered row by row, as a sparse read with fillers (rowLocalExpression.ts). */
  getRowLocalExpression?: ((expression: string) => SparseGrid | null) | undefined;
  /** Whether each cell of a range (row and column within it) is blank past the sheet, reading it calculating nothing. */
  blankPastSheet?: ((range: string) => ((row: number, col: number) => boolean) | null) | undefined;
  /** A reference's places past the sheet and the row from which it lies wholly past it (subtotalRanges.ts). */
  placesPastSheet?: ((range: string) => PlacesPastSheet | null) | undefined;
  countFilledCells?: ((range: string) => number) | undefined;
  evaluateFormula: (formula: string) => CellValue;
  /** A formula's value, a table included; see FunctionContext. */
  evaluateValue?: ((formula: string) => FormulaValue) | undefined;
  /** A formula's value with an array's blank elements kept; see FunctionContext. */
  evaluateKeepingBlanks?: ((formula: string) => FormulaValue) | undefined;
  /** The table a call answers, its blank elements kept; see FunctionContext. */
  getCalledTableKeepingBlanks?: ((call: string) => CellValue[][]) | undefined;
  /** A range's or a call's numbers, a call's blank elements left out; see FunctionContext. */
  getRangeNumbersKeepingBlanks?: ((range: string) => CellValue[]) | undefined;
  /** A formula's value with a one-cell array kept as one; see FunctionContext. */
  evaluateTable?: ((formula: string) => FormulaValue) | undefined;
  /** `evaluateTable` with an array's blank elements kept. */
  evaluateTableKeepingBlanks?: ((formula: string) => FormulaValue) | undefined;
  /** Only for the whole formula `evaluateTable` reads: a one-cell answer that is an array in Excel
   *  stays a table (oneCellTables.ts). */
  keepsOneCellTable?: boolean | undefined;
  getRangeGrid?: ((range: string) => CellValue[][]) | undefined;
  getRangeGridCells?: ((range: string) => GridCells) | undefined;
  /** A range of stored values only, with its index; see FunctionContext. */
  valueOnlyRange?: ((range: string) => ValueOnlyRange | null) | undefined;
  /** Reading order for an ambiguous slash date; see engine/date-locale.ts. */
  preferDDMMYYYY?: boolean | undefined;
  /** Formula date text read month first, as en-US Excel does; see FunctionContext. */
  monthFirstDates?: boolean | undefined;
  /** Whether the referenced cell holds nothing. `getCellValue` reads such a cell as 0, which
   *  is right for arithmetic and wrong for `&`, where a blank cell joins as "". */
  isCellEmpty?: ((ref: string) => boolean) | undefined;
  /** Whether the referenced cell may hold nothing, told without calculating a table that could spill into it
   *  (cellEmptiness.ts). */
  mayBeCellEmpty?: ((ref: string) => boolean) | undefined;
  /** Whether a range holds only cells written as values or blank, which no table could spill into, told without
   *  calculating anything (writtenValuesOnly.ts). */
  writtenValuesOnly?: ((range: string) => boolean) | undefined;
  currentCell?: CellCoordinates | undefined;
  currentSheet?: string | undefined;
  /** The formula a referenced cell holds; see FunctionContext. */
  cellFormula?: ((ref: string) => string | null) | undefined;
  /** The formula whose answer a referenced cell shows; see FunctionContext. */
  answeringFormula?: ((ref: string) => string | null) | undefined;
  /** The number format a referenced cell is written with; see FunctionContext. */
  cellFormat?: ((ref: string) => string | null) | undefined;
  /** The format a referenced cell shows in; see FunctionContext. */
  shownFormatAt?: ((ref: string, value: number) => string | null) | undefined;
  /** The workbook's sheets, in order; see FunctionContext. */
  sheetNames?: readonly string[] | undefined;
  /** `A:A` or `1:1` bounded to its sheet's data, as written ones are before a formula is evaluated:
   *  a reference INDIRECT names arrives after that. */
  boundWholeReferences?: ((reference: string) => string) | undefined;
  /** For the cell being calculated, each whole line its formula passes to a range operator, as bounded to the data
   *  (upper-cased), and the same line written out to the grid, which it stands for once the call has passed it. */
  passedLines?: ReadonlyMap<string, string> | undefined;
  /** How far the data of the sheet a reference names reaches, as far as the reference does; null for no such sheet. */
  sheetExtentOf?: ((reference: string) => SheetExtent | null) | undefined;
  /** The area a formula cell answered into; see FunctionContext. */
  spillAreaOf?: ((ref: string) => ReadArea | null) | undefined;
  /** How a referenced cell's row is hidden; see FunctionContext. */
  rowHiding?: ((ref: string) => RowHiding) | undefined;
  /** The last row (0-based) of the run of rows hidden as a referenced cell's row is (hiddenRows.ts). */
  rowHidingRunEnd?: ((ref: string) => number) | undefined;
  /** The pivot table holding a referenced cell; see FunctionContext. */
  pivotTableAt?: ((ref: string) => PivotFound | null) | undefined;
  /** Only for a cell's own formula, never a part of it: whether a table of this shape, answered by the
   *  whole formula, cannot spill from the cell (spillRefusal.ts). Asked before building the table,
   *  which is then not built: the formula answers #SPILL!. */
  refusesTable?: ((shape: TableShape) => boolean) | undefined;
  /** Only for a cell's own formula, never a part of it: evaluates a formula standing for the whole one (one
   *  element of it over arrays) the same way. Its presence makes the outermost `+`/`-` snap a cancellation (rootSnap.ts). */
  rootEvaluation?: ((formula: string) => FormulaValue) | undefined;
  /** The cell's own formula as handed to the evaluator, when no defined name or table was written into it; a part of it,
   *  or a text rewritten from it, is told apart by not being this text. */
  rootFormula?: string | undefined;
  /** The text the cell's formula, or a call written at its top, was rewritten into whole, its references read
   *  (`referencedOperands`): it stands for that formula. */
  cellRewrite?: string | undefined;
  /** Hand the calculation a chart to draw in the formula's cell; see FunctionContext. */
  drawSparkline?: ((chart: SparklineChart) => void) | undefined;
  /** Attach a preferred number format to the formula's cell; see FunctionContext. */
  attachFormat?: ((format: string | null) => void) | undefined;
  /** The defined names a formula sees, written in again wherever a part of it is evaluated: a named LAMBDA's call of
   *  itself is left as its name until then. */
  definedNames?: NameScope | undefined;
  /** `formula` with each drawing fallback an XLOOKUP surely leaves unread, as the current sheet is written, replaced by
   *  its base (drawingFallback.ts); any other formula as given. */
  unreadFallbacksAsBase?: ((formula: string) => string) | undefined;
}
