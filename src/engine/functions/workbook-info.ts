/**
 * FORMULATEXT, ISFORMULA, ISREF, SHEET and SHEETS: what a reference is, rather than what its cells
 * hold. Each reads its argument's text as AREAS does, so the referenced cells are never calculated
 * (`=FORMULATEXT(A1)` in A1 is no loop). The rules live in workbook-info-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { unionPieces } from "../referenceAreas";
import { isSpreadsheetError, isSpreadsheetErrorValue, NA_ERROR, REF_ERROR, spreadsheetError, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { caughtValue } from "./information";
import { namedReference } from "./reference-calls";
import { areaCells, sheetNumber, sheetOfArea } from "./workbook-info-math";

const CATEGORY = "Information";

/** What an argument that should be a reference is: its areas, or what it is instead. */
type Referenced = { kind: "areas"; areas: string[] } | { kind: "error"; error: SpreadsheetError } | { kind: "value"; value: FormulaValue };

const sheetNamesOf = (context: FunctionContext): readonly string[] => context.sheetNames ?? [context.currentSheet ?? ""];
const currentSheetOf = (context: FunctionContext): string => context.currentSheet ?? sheetNamesOf(context)[0] ?? "";

/** Whether every area names a sheet of the workbook. */
const onKnownSheets = (areas: readonly string[], context: FunctionContext): boolean =>
  areas.every((area) => sheetNumber(sheetOfArea(area, currentSheetOf(context)), sheetNamesOf(context)) !== null);

/** The argument read as a reference: an OFFSET or INDIRECT call is the reference it names; a reference
 *  to a sheet that does not exist is #REF!; anything else is evaluated. */
function referenced(arg: string, context: FunctionContext): Referenced {
  const reference = namedReference(arg.trim(), context);
  if (isSpreadsheetError(reference)) return { kind: "error", error: spreadsheetError(reference) };
  const areas = unionPieces(reference);
  if (areas !== null) return onKnownSheets(areas, context) ? { kind: "areas", areas } : { kind: "error", error: REF_ERROR };
  const value = caughtValue(reference, context);
  return isSpreadsheetErrorValue(value) ? { kind: "error", error: value } : { kind: "value", value };
}

/** The formula each cell of a one-area reference holds, row by row, null for none; an error for an
 *  argument that is no such reference (#VALUE!, or the error it is). */
function formulasOf(arg: string, context: FunctionContext): (string | null)[][] | SpreadsheetError {
  const read = referenced(arg, context);
  if (read.kind === "error") return read.error;
  if (read.kind === "value" || read.areas.length !== 1) return VALUE_ERROR;
  const [area = ""] = read.areas;
  return areaCells(area).map((row) => row.map((cell) => context.cellFormula?.(cell) ?? null));
}

/** One answer per cell: the answer alone for one cell, a table that spills for a range. */
const perCell =
  (answer: (formula: string | null) => CellValue): FunctionHandler =>
  (args, context) => {
    const formulas = formulasOf(requiredArg(context, args, 0), context);
    if (isSpreadsheetErrorValue(formulas)) return formulas;
    const answers = formulas.map((row) => row.map(answer));
    return answers.length === 1 && answers[0]?.length === 1 ? (answers[0][0] ?? NA_ERROR) : answers;
  };

/** Microsoft documents FORMULATEXT as #N/A for a formula longer than this, its `=` counted. */
const MAX_FORMULA_TEXT_LENGTH = 8192;

const formulaText = (formula: string | null): CellValue => (formula === null || formula.length > MAX_FORMULA_TEXT_LENGTH ? NA_ERROR : formula);
const isFormula = (formula: string | null): CellValue => formula !== null;

const isRefHandler: FunctionHandler = (args, context) => referenced(requiredArg(context, args, 0), context).kind === "areas";

/** SHEET: the current sheet's number; a reference's sheet; a sheet named by text, #N/A for no such sheet;
 *  #REF! for a value that is neither, as SHEETS answers. */
const sheetHandler: FunctionHandler = (args, context) => {
  const [arg] = args;
  if (arg === undefined || arg.trim() === "") return sheetNumber(currentSheetOf(context), sheetNamesOf(context)) ?? NA_ERROR;
  const read = referenced(arg, context);
  if (read.kind === "error") return read.error;
  const name = read.kind === "areas" ? sheetOfArea(read.areas[0] ?? "", currentSheetOf(context)) : read.value;
  return typeof name === "string" ? (sheetNumber(name, sheetNamesOf(context)) ?? NA_ERROR) : REF_ERROR;
};

/** SHEETS: the workbook's number of sheets; the sheets a reference spans; #REF! for no reference. */
const sheetsHandler: FunctionHandler = (args, context) => {
  const [arg] = args;
  if (arg === undefined || arg.trim() === "") return sheetNamesOf(context).length;
  const read = referenced(arg, context);
  if (read.kind === "error") return read.error;
  if (read.kind === "value") return REF_ERROR;
  return new Set(read.areas.map((area) => sheetOfArea(area, currentSheetOf(context)).toUpperCase())).size;
};

const definition = (
  name: string,
  handler: FunctionHandler,
  argCounts: { minArgs: number; maxArgs: number },
  description: string,
  examples: string[],
): FunctionDefinition => ({ name, handler, ...argCounts, description, examples, category: CATEGORY });

/** A definition whose answer may be a table, which spills. */
const spilling = (each: FunctionDefinition): FunctionDefinition => ({ ...each, spills: true });

const ONE_ARGUMENT = { minArgs: 1, maxArgs: 1 };
const OPTIONAL_ARGUMENT = { minArgs: 0, maxArgs: 1 };

[
  spilling(
    definition("FORMULATEXT", perCell(formulaText), ONE_ARGUMENT, "Returns the formula a cell holds, as text, #N/A for none; one per cell of a range", [
      "FORMULATEXT(B2)",
      "FORMULATEXT(A1:A5)",
    ]),
  ),
  spilling(
    definition("ISFORMULA", perCell(isFormula), ONE_ARGUMENT, "Returns TRUE if the referenced cell holds a formula; one per cell of a range", [
      "ISFORMULA(B2)",
    ]),
  ),
  definition("ISREF", isRefHandler, ONE_ARGUMENT, "Returns TRUE if the value is a reference", ["ISREF(A1:B2)"]),
  definition("SHEET", sheetHandler, OPTIONAL_ARGUMENT, "Returns the number of a sheet: this one, a reference's, or one named by text", [
    "SHEET()",
    'SHEET("Data")',
  ]),
  definition("SHEETS", sheetsHandler, OPTIONAL_ARGUMENT, "Returns the number of sheets in the workbook, or in a reference", ["SHEETS()", "SHEETS(Data!A1)"]),
].forEach((each) => functionRegistry.register(each));
