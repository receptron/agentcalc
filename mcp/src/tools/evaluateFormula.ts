import { calculateWorkbook, type CalculatedSheet } from "agentcalc";
import { addressOf, parseAddress, type GridPosition } from "../cellAddress.ts";
import { isAt, positionsOf, valueAt, type Area } from "../calculatedCells.ts";
import type { JsonCellValue } from "../cellValue.ts";
import { MAX_OUTPUT_CELLS } from "../limits.ts";
import type { EvaluateFormulaInput, SheetInput } from "../schemas.ts";
import { ToolInputError } from "../toolInputError.ts";
import { buildWorkbook, checkFormulaLength } from "../workbook.ts";

export const DEFAULT_SHEET_NAME = "Sheet1";

export interface EvaluateFormulaAnswer {
  sheet: string;
  /** The cell the formula was evaluated in. */
  at: string;
  /** A single value, or the rows of the array the formula spilled. */
  value: JsonCellValue | JsonCellValue[][];
  spilled: boolean;
  /** Set when a spill had more than MAX_OUTPUT_CELLS cells; the rows past the limit are left out. */
  truncated: boolean;
  /** The engine's explanation when the formula failed, e.g. "Unknown function: FOO". */
  message?: string;
}

const contextSheets = (input: EvaluateFormulaInput): SheetInput[] => {
  if (input.cells !== undefined && input.sheets !== undefined) throw new ToolInputError("Give either `cells` or `sheets`, not both");
  return input.sheets ?? [{ name: input.sheet ?? DEFAULT_SHEET_NAME, cells: input.cells ?? {} }];
};

const targetIndex = (sheets: readonly SheetInput[], name: string | undefined): number => {
  if (name === undefined) return 0;
  const index = sheets.findIndex((sheet) => sheet.name.toUpperCase() === name.toUpperCase());
  if (index < 0) throw new ToolInputError(`No sheet is named "${name}"; the sheets are ${sheets.map((sheet) => `"${sheet.name}"`).join(", ")}`);
  return index;
};

/** One row below and one column right of every context cell, so whole-row and whole-column references into the context are not circular. */
const defaultPosition = (sheet: SheetInput): GridPosition => {
  const positions = Object.keys(sheet.cells).map(parseAddress);
  const below = positions.reduce((row, position) => Math.max(row, position.row + 1), 0);
  const right = positions.reduce((col, position) => Math.max(col, position.col + 1), 0);
  return parseAddress(addressOf({ row: below, col: right }));
};

const formulaPosition = (sheet: SheetInput, at: string | undefined): GridPosition => {
  if (at === undefined) return defaultPosition(sheet);
  const position = parseAddress(at);
  if (Object.keys(sheet.cells).map(parseAddress).some(isAt(position))) {
    throw new ToolInputError(`${sheet.name}!${addressOf(position)} already holds a context cell; choose another \`at\``);
  }
  return position;
};

const normalizedFormula = (formula: string): string => (formula.startsWith("=") ? formula : `=${formula}`);

const areaRows = (calculated: CalculatedSheet, area: Area): { rows: JsonCellValue[][]; truncated: boolean } => {
  const width = area.right - area.left + 1;
  const keptRows = Math.min(area.bottom - area.top + 1, Math.floor(MAX_OUTPUT_CELLS / width));
  const kept = { ...area, bottom: area.top + keptRows - 1 };
  const values = positionsOf(kept).map((position) => valueAt(calculated, position));
  const rows = Array.from({ length: keptRows }, (_, index) => values.slice(index * width, (index + 1) * width));
  return { rows, truncated: kept.bottom < area.bottom };
};

const answerAt = (calculated: CalculatedSheet, position: GridPosition): Pick<EvaluateFormulaAnswer, "value" | "spilled" | "truncated" | "message"> => {
  const spill = calculated.spills?.find(({ anchor }) => isAt(position)(anchor));
  const message = calculated.errors.find(({ cell }) => isAt(position)(cell))?.error;
  const messagePart = message === undefined ? {} : { message };
  if (spill === undefined) return { value: valueAt(calculated, position), spilled: false, truncated: false, ...messagePart };
  const { rows, truncated } = areaRows(calculated, spill.area);
  return { value: rows, spilled: true, truncated, ...messagePart };
};

export const evaluateFormula = (input: EvaluateFormulaInput): EvaluateFormulaAnswer => {
  const formula = normalizedFormula(input.formula);
  checkFormulaLength(formula, "given");
  const sheets = contextSheets(input);
  const index = targetIndex(sheets, input.sheet);
  const target = sheets[index];
  const position = formulaPosition(target, input.at);
  const at = addressOf(position);
  const withFormula = sheets.map((sheet, sheetIndex) => (sheetIndex === index ? { ...sheet, cells: { ...sheet.cells, [at]: formula } } : sheet));
  const calculated = calculateWorkbook(
    buildWorkbook(withFormula, 1).map(({ data }) => data),
    { skipFormatting: true },
  );
  return { sheet: target.name, at, ...answerAt(calculated[index], position) };
};
