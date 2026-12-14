/**
 * The engine's published surface, `agentcalc`: calculate a workbook, format a value,
 * read a formula's tokens and cell addresses, list the functions, and the types and error values these use.
 * Every name here is recorded in docs/engine.api.md; `yarn api:report` rewrites it after a deliberate change.
 *
 * @module agentcalc
 */

import { formulaTokens, type FormulaToken } from "./formulaTokens";

// The built-in functions register themselves on import; without them every call would be #NAME?.
import "./functions";

export { calculateSheet, calculateWorkbook, type SheetCalculateOptions } from "./calculator";
export { prefersDayFirst } from "./date-locale";
export { formatNumber } from "./formatter";
export { indexToColumn } from "./parser";
export { parseSingleCellRef, type CellCoord } from "./formulaRefs";
export { describeFunction, registeredFunctionsByCategory, isRegisteredFunction, type FunctionDescription } from "./functionList";
export { SPREADSHEET_ERRORS, errorCodeOf, isSpreadsheetErrorValue, type SpreadsheetError, type SpreadsheetErrorCode } from "./spreadsheet-errors";
export type { BlankElement } from "./blankElementClass";
export type { FormulaToken, FormulaTokenKind } from "./formulaTokens";
export type {
  CalculateOptions,
  CalculatedSheet,
  CalculationError,
  CellRef,
  CellValue,
  CircularCell,
  DefinedNameSpec,
  FormulaInfo,
  IterationOutcome,
  RowSpan,
  SheetData,
  SourceCell,
  SpreadsheetCell,
  StoredCellValue,
  TableSpec,
} from "./types";

// Every type the published ones reference is published too, so no link in their documentation dangles.
export type { CellCoordinates } from "./cellCoordinates";
export type { DataTable, TableBlock } from "./dataTables";
export type { ErrorPosition } from "./errorPositions";
export type { SparklineChart, SparklineChartType, SparklineColorKey, SparklineNumberKey, SparklineOptions } from "./functions/sparklineChart";
export type { DateGroup, PivotBase, PivotFilter, PivotFunction, PivotItem, PivotTable, ShowValuesAs } from "./pivotSpec";
export type { SparklineCell } from "./sparklineCells";
export type { SpillArea } from "./spillAreas";
export type { ReadArea } from "./spillProbe";

/**
 * A formula's text cut into the tokens Excel's grammar reads; joined, they are the text again.
 *
 * @param formula - The formula, with or without its `=`.
 * @returns The tokens, in order.
 *
 * @example
 * ```ts
 * tokenizeFormula("=SUM(A1, 2)").map((token) => token.kind);
 * // ["other", "word", "other", "word", "other", "other", "number", "other"]
 * ```
 */
export const tokenizeFormula = (formula: string): FormulaToken[] => formulaTokens(formula);
