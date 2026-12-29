/**
 * FORMULATEXT, ISFORMULA, ISREF, SHEET and SHEETS: what a reference is, rather than what its cells
 * hold. Each reads its argument's text as AREAS does, so the referenced cells are never calculated
 * (`=FORMULATEXT(A1)` in A1 is no loop). The rules live in workbook-info-math.ts.
 */

import { areaCellGrid } from "../areaCellGrid";
import { answersTable, functionRegistry, requiredArg, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { unionPieces } from "../referenceAreas";
import { isSpreadsheetError, isSpreadsheetErrorValue, NA_ERROR, REF_ERROR, spreadsheetError, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { storedFormula } from "../storedFormula";
import type { CellValue, FormulaValue } from "../types";
import { classifyThrownError } from "../formulaError";
import type { ArgumentReading } from "../referenceThroughChoice";
import { argumentReading, readerArgument } from "./chosenArgument";
import { failsAlikeAsValue } from "../scalarReferenceCall";
import { stripOuterParens } from "../outerParens";
import { sheetNumber, sheetNumberOfValue, sheetOfArea, topLeftCell } from "./workbook-info-math";
import { enterReadAheadArgument, leaveReadAheadArgument } from "../readAheadValues";
import { isShadowSheetIn } from "../missingSheetShadows";

const CATEGORY = "Information";

/** What an argument that should be a reference is: its areas, or what it is instead. An error is `returned` when it is
 *  the value read: the argument's calculation answered it, or an INDEX, OFFSET or INDIRECT call over single values
 *  written as the whole argument named it (`failsAlikeAsValue`); not when a calculation threw, a reference names a sheet
 *  the workbook lacks, or a choice, a LET or a call that may lift named the error.
 *  `read` is the text it was read from, the reference or the operand a choice reached (a LET for one reached through it),
 *  to read again without choosing. */
type Referenced =
  | { kind: "areas"; areas: string[]; read: string }
  | { kind: "error"; error: SpreadsheetError; returned: boolean; read: string }
  | { kind: "value"; value: FormulaValue };

type NamedReading = Extract<ArgumentReading, { kind: "reference" }>;

const sheetNamesOf = (context: FunctionContext): readonly string[] => context.sheetNames ?? [context.currentSheet ?? ""];
const currentSheetOf = (context: FunctionContext): string => context.currentSheet ?? sheetNamesOf(context)[0] ?? "";

// A missing sheet's shadow is no sheet of the workbook: it is not counted, and a reference on it has no sheet number.
const countedSheetNamesOf = (context: FunctionContext): readonly string[] =>
  sheetNamesOf(context).filter((name) => !isShadowSheetIn(context.shadowReading, name));
const onShadowSheet = (areas: readonly string[], context: FunctionContext): boolean =>
  areas.some((area) => isShadowSheetIn(context.shadowReading, sheetOfArea(area, currentSheetOf(context))));

/** Whether every area names a sheet of the workbook. */
const onKnownSheets = (areas: readonly string[], context: FunctionContext): boolean =>
  areas.every((area) => sheetNumber(sheetOfArea(area, currentSheetOf(context)), sheetNamesOf(context)) !== null);

const failed = (error: SpreadsheetError, read: string): Referenced => ({ kind: "error", error, returned: false, read });

const valueRead = (value: FormulaValue, read: string): Referenced =>
  isSpreadsheetErrorValue(value) ? { kind: "error", error: value, returned: true, read } : { kind: "value", value };

/** `text` calculated once; a failed calculation is its error, as IFERROR catches any. */
function calculated(text: string, context: FunctionContext): Referenced {
  try {
    return valueRead((context.evaluateValue ?? context.evaluateFormula)(text), text);
  } catch (failure) {
    return failed(spreadsheetError(classifyThrownError(failure).display), text);
  }
}

/** An error code a reference named: the value read where the call naming it, written as the whole argument, answers
 *  that error as a value too. */
const namedError = (error: SpreadsheetError, read: string, wholeArgument: boolean): Referenced =>
  wholeArgument && failsAlikeAsValue(read, { answersTable, isWrittenReference: (text) => unionPieces(text) !== null })
    ? { kind: "error", error, returned: true, read }
    : failed(error, read);

/** A reference, union or error code an argument names: its areas, read as `calculatedAs` when one is given, #REF! for a
 *  sheet that does not exist. */
function namedAreas({ text, written, calculatedAs }: NamedReading, arg: string, context: FunctionContext): Referenced {
  // A choice's reached operand or a LET is read again rather than taken as the argument's value.
  const wholeArgument = calculatedAs === undefined && written === stripOuterParens(arg).trim();
  if (isSpreadsheetError(text)) return namedError(spreadsheetError(text), written, wholeArgument);
  const areas = unionPieces(text);
  if (areas === null) return calculated(text, context);
  return onKnownSheets(areas, context) ? { kind: "areas", areas, read: calculatedAs ?? text } : failed(REF_ERROR, written);
}

/** The argument read as a reference: an OFFSET or INDIRECT call is the reference it names; a choosing call or LET is
 *  what it chose, decided once, the value it answered while deciding kept; anything else is calculated once. Its reading
 *  and calculation share one scope (readAheadValues.ts), opened here unless its reader opened it. Made once per form, so
 *  each takes two arguments and a chain of cells through it costs what it did. */
const referencedReader =
  (opensScope: boolean, readsChosen: boolean) =>
  (written: string, context: FunctionContext): Referenced => {
    const arg = readsChosen ? readerArgument(written) : written;
    if (opensScope) enterReadAheadArgument(context.currentCell, arg);
    try {
      const reading = argumentReading(arg.trim(), context);
      if (reading === null) return calculated(arg.trim(), context);
      if (reading.kind === "reference") return namedAreas(reading, arg.trim(), context);
      return reading.kind === "value" ? valueRead(reading.value, arg.trim()) : calculated(reading.text, context);
    } finally {
      if (opensScope) leaveReadAheadArgument();
    }
  };

/** For a reader of one whole argument, read as `readerArgument` reads it. */
export const referenced = referencedReader(true, true);
/** `referenced` of the argument as written, for a reader of a list (AGGREGATE's references). */
export const referencedAsWritten = referencedReader(true, false);
/** `referencedAsWritten` inside a scope its reader opened on the argument, for a reader that calculates the argument again. */
export const referencedInReaderScope = referencedReader(false, false);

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
  if (arg === undefined || arg.trim() === "") return sheetNumber(currentSheetOf(context), countedSheetNamesOf(context)) ?? NA_ERROR;
  const read = referenced(arg, context);
  if (read.kind === "error") return read.error;
  if (read.kind === "areas" && onShadowSheet(read.areas, context)) return REF_ERROR;
  const name = read.kind === "areas" ? sheetOfArea(read.areas[0] ?? "", currentSheetOf(context)) : read.value;
  return sheetNumberOfValue(name, countedSheetNamesOf(context));
};

/** SHEETS: the workbook's number of sheets; the sheets a reference spans; #N/A for no reference. */
const sheetsHandler: FunctionHandler = (args, context) => {
  const [arg] = args;
  if (arg === undefined || arg.trim() === "") return countedSheetNamesOf(context).length;
  const read = referenced(arg, context);
  if (read.kind === "error") return read.error;
  if (read.kind === "value") return NA_ERROR;
  if (onShadowSheet(read.areas, context)) return REF_ERROR;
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
