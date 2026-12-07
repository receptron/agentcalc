/**
 * FORMULATEXT, ISFORMULA, ISREF, SHEET and SHEETS: what a reference is, rather than what its cells
 * hold. Each reads its argument's text as AREAS does, so the referenced cells are never calculated
 * (`=FORMULATEXT(A1)` in A1 is no loop). The rules live in workbook-info-math.ts.
 */

import { areaCellGrid } from "../areaCellGrid";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { unionPieces } from "../referenceAreas";
import { isSpreadsheetError, isSpreadsheetErrorValue, NA_ERROR, REF_ERROR, spreadsheetError, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { storedFormula } from "../storedFormula";
import type { CellValue, FormulaValue } from "../types";
import { caughtValue } from "./information";
import { namedReference } from "./reference-calls";
import { sheetNumber, sheetNumberOfValue, sheetOfArea, topLeftCell } from "./workbook-info-math";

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
export function referenced(arg: string, context: FunctionContext): Referenced {
  const reference = namedReference(arg.trim(), context);
  if (isSpreadsheetError(reference)) return { kind: "error", error: spreadsheetError(reference) };
  const areas = unionPieces(reference);
  if (areas !== null) return onKnownSheets(areas, context) ? { kind: "areas", areas } : { kind: "error", error: REF_ERROR };
  const value = caughtValue(reference, context);
  return isSpreadsheetErrorValue(value) ? { kind: "error", error: value } : { kind: "value", value };
}

/** What a cell holds for FORMULATEXT and ISFORMULA: its formula, null for none, or the argument's error. */
type FormulaRead = string | null | SpreadsheetError;

/** The formulas a one-area reference's cells hold: one per cell, in rows, for an area written corner to corner
 *  (Excel lifts these functions over it); its top-left cell's alone otherwise. An argument that is no such
 *  reference is #VALUE!, or the error it is. */
function formulasOf(arg: string, context: FunctionContext): FormulaRead | FormulaRead[][] {
  const read = referenced(arg, context);
  if (read.kind === "error") return read.error;
  if (read.kind === "value" || read.areas.length !== 1) return VALUE_ERROR;
  const [area = ""] = read.areas;
  const formulaAt = (cell: string): string | null => context.cellFormula?.(cell) ?? null;
  return areaCellGrid(area)?.map((row) => row.map(formulaAt)) ?? formulaAt(topLeftCell(area));
}

/** `answer` of each formula read, in the read's shape. */
const answeredPerCell = (read: FormulaRead | FormulaRead[][], answer: (formula: FormulaRead) => CellValue): FormulaValue =>
  Array.isArray(read) ? read.map((row) => row.map(answer)) : answer(read);

/** Microsoft documents FORMULATEXT as #N/A for a formula longer than this, its `=` counted. */
const MAX_FORMULA_TEXT_LENGTH = 8192;

const isKnownFunction = (name: string): boolean => functionRegistry.hasFunction(name);

/** FORMULATEXT: the formula as Excel stores it (`=sum(1,2)` answers `=SUM(1,2)`), #N/A for none or one too long. */
const formulaTextHandler: FunctionHandler = (args, context) =>
  answeredPerCell(formulasOf(requiredArg(context, args, 0), context), (formula) => {
    if (typeof formula !== "string") return formula ?? NA_ERROR;
    const stored = storedFormula(formula, { isKnownFunction, sheetNames: sheetNamesOf(context) });
    return stored.length > MAX_FORMULA_TEXT_LENGTH ? NA_ERROR : stored;
  });

const isFormulaHandler: FunctionHandler = (args, context) =>
  answeredPerCell(formulasOf(requiredArg(context, args, 0), context), (formula) => (isSpreadsheetErrorValue(formula) ? formula : formula !== null));

const isRefHandler: FunctionHandler = (args, context) => referenced(requiredArg(context, args, 0), context).kind === "areas";

/** SHEET: the current sheet's number; a reference's sheet; a sheet named by text, #N/A for no such sheet
 *  and for any other value. */
const sheetHandler: FunctionHandler = (args, context) => {
  const [arg] = args;
  if (arg === undefined || arg.trim() === "") return sheetNumber(currentSheetOf(context), sheetNamesOf(context)) ?? NA_ERROR;
  const read = referenced(arg, context);
  if (read.kind === "error") return read.error;
  const name = read.kind === "areas" ? sheetOfArea(read.areas[0] ?? "", currentSheetOf(context)) : read.value;
  return sheetNumberOfValue(name, sheetNamesOf(context));
};

/** SHEETS: the workbook's number of sheets; the sheets a reference spans; #N/A for no reference. */
const sheetsHandler: FunctionHandler = (args, context) => {
  const [arg] = args;
  if (arg === undefined || arg.trim() === "") return sheetNamesOf(context).length;
  const read = referenced(arg, context);
  if (read.kind === "error") return read.error;
  if (read.kind === "value") return NA_ERROR;
  return new Set(read.areas.map((area) => sheetNumber(sheetOfArea(area, currentSheetOf(context)), sheetNamesOf(context)))).size;
};

const definition = (
  name: string,
  handler: FunctionHandler,
  argCounts: { minArgs: number; maxArgs: number },
  description: string,
  examples: string[],
): FunctionDefinition => ({ name, handler, ...argCounts, description, examples, category: CATEGORY });

const ONE_ARGUMENT = { minArgs: 1, maxArgs: 1 };
const OPTIONAL_ARGUMENT = { minArgs: 0, maxArgs: 1 };

[
  {
    ...definition("FORMULATEXT", formulaTextHandler, ONE_ARGUMENT, "Returns the formula a cell holds, as text; #N/A for a cell with no formula", [
      "FORMULATEXT(B2)",
    ]),
    spills: true,
  },
  { ...definition("ISFORMULA", isFormulaHandler, ONE_ARGUMENT, "Returns TRUE if the referenced cell holds a formula", ["ISFORMULA(B2)"]), spills: true },
  definition("ISREF", isRefHandler, ONE_ARGUMENT, "Returns TRUE if the value is a reference", ["ISREF(A1:B2)"]),
  definition("SHEET", sheetHandler, OPTIONAL_ARGUMENT, "Returns the number of a sheet: this one, a reference's, or one named by text", [
    "SHEET()",
    'SHEET("Data")',
  ]),
  definition("SHEETS", sheetsHandler, OPTIONAL_ARGUMENT, "Returns the number of sheets in the workbook, or in a reference", ["SHEETS()", "SHEETS(Data!A1)"]),
].forEach((each) => functionRegistry.register(each));
