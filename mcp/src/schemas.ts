import { z } from "zod";
import { MAX_FUNCTION_QUERY_LENGTH, MAX_INPUT_CELLS, MAX_SHEET_NAME_LENGTH, MAX_SHEETS, MAX_TEXT_LENGTH } from "./limits.ts";

export const cellInputSchema = z
  .union([z.number(), z.string().max(MAX_TEXT_LENGTH), z.boolean(), z.null()])
  .describe('A number, text, TRUE/FALSE or null; text starting with "=" is a formula');

export const cellsSchema = z.record(z.string(), cellInputSchema).describe('Cells by plain A1 address, e.g. {"A1": 2, "A2": 3, "A3": "=SUM(A1:A2)"}');

export const sheetInputSchema = z.object({
  name: z.string().min(1).max(MAX_SHEET_NAME_LENGTH).describe("Sheet name, referred to from formulas as Name!A1 or 'My Name'!A1"),
  cells: cellsSchema,
});

export const sheetsSchema = z.array(sheetInputSchema).min(1).max(MAX_SHEETS);

const formulaSchema = z.string().min(1).describe('A formula, with or without the leading "=", e.g. "=SUM(A1:A3)*2"');

export const evaluateFormulaShape = {
  formula: formulaSchema,
  cells: cellsSchema.optional().describe("Context cells on one sheet named Sheet1 (or `sheet`). Give this or `sheets`, not both"),
  sheets: sheetsSchema.optional().describe("Context sheets, for formulas that refer to other sheets. Give this or `cells`, not both"),
  sheet: z.string().min(1).max(MAX_SHEET_NAME_LENGTH).optional().describe("The sheet the formula is evaluated on (default: the first)"),
  at: z.string().optional().describe("The cell the formula is placed in (default: one row below and one column right of the context)"),
};

export const calculateSheetShape = {
  sheets: sheetsSchema.describe(`Sheets of cells to calculate, at most ${MAX_INPUT_CELLS} cells in all`),
};

export const listFunctionsShape = {
  category: z.string().max(MAX_FUNCTION_QUERY_LENGTH).optional().describe('A category such as "Statistical", in any case'),
  query: z.string().max(MAX_FUNCTION_QUERY_LENGTH).optional().describe('Part of a function name, in any case, e.g. "LOOKUP"'),
};

export const describeFunctionShape = {
  name: z.string().min(1).max(MAX_FUNCTION_QUERY_LENGTH).describe('A function name, e.g. "XLOOKUP"'),
};

export const evaluateFormulaInput = z.object(evaluateFormulaShape);
export const calculateSheetInput = z.object(calculateSheetShape);
export const listFunctionsInput = z.object(listFunctionsShape);
export const describeFunctionInput = z.object(describeFunctionShape);

export type CellInput = z.infer<typeof cellInputSchema>;
export type SheetInput = z.infer<typeof sheetInputSchema>;
export type EvaluateFormulaInput = z.infer<typeof evaluateFormulaInput>;
export type CalculateSheetInput = z.infer<typeof calculateSheetInput>;
export type ListFunctionsInput = z.infer<typeof listFunctionsInput>;
export type DescribeFunctionInput = z.infer<typeof describeFunctionInput>;
