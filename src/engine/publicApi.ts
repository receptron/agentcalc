/**
 * The engine's published surface, `agentcalc`: calculate a workbook, format a value,
 * read a formula's tokens and cell addresses, list the functions, and the types and error values these use.
 * Every name here is recorded in docs/engine.api.md; `yarn api:report` rewrites it after a deliberate change.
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
  CellValue,
  CircularCell,
  FormulaInfo,
  RowSpan,
  SheetData,
  SourceCell,
  SpreadsheetCell,
  StoredCellValue,
} from "./types";

/** A formula's text cut into the tokens Excel's grammar reads; joined, they are the text again. */
export const tokenizeFormula = (formula: string): FormulaToken[] => formulaTokens(formula);
