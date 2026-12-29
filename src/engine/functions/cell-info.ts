/**
 * CELL and INFO: what Excel tells about a cell and about the workbook it is in. Only what this workbook
 * holds is answered: a cell's place, contents, kind, number format and protection; the sheet count and
 * how it recalculates. A valid info_type this workbook has nothing for (a column width, the operating
 * system) is #N/A; a type Excel does not have is #VALUE!.
 */

import { columnToIndex, indexToColumn } from "../parser";
import { functionRegistry, requiredArg, toString, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, REF_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { isShadowSheetIn } from "../missingSheetShadows";
import type { CellValue } from "../types";
import { cellFormatCode, negativeInColour, positiveInBrackets } from "../cellFormatCode";
import { quotedSheetNameAfterBook } from "../sheetNameQuoting";
import { referenced } from "./workbook-info";
import { sheetNumber, sheetOfArea, topLeftCell } from "./workbook-info-math";

const CATEGORY = "Information";
const PLACE = /^([A-Z]+)(\d+)$/;

/** One cell CELL reads: its reference as the engine reads it, its sheet's name and its place. */
interface ReadCell {
  ref: string;
  sheet: string;
  sheetIsCurrent: boolean;
  col: number;
  row: number;
}

const currentSheetOf = (context: FunctionContext): string => context.currentSheet ?? context.sheetNames?.[0] ?? "";

/** The cell the formula is in, read when CELL's reference is left out. */
function ownCell(context: FunctionContext): ReadCell | SpreadsheetError {
  const place = context.currentCell;
  if (place === undefined) return VALUE_ERROR;
  const ref = `${indexToColumn(place.col)}${place.row + 1}`;
  return { ref, sheet: currentSheetOf(context), sheetIsCurrent: true, col: place.col + 1, row: place.row + 1 };
}

/** The upper-left cell of the one area `arg` names; #VALUE! for no reference or more than one area. */
function readCell(arg: string | undefined, context: FunctionContext): ReadCell | SpreadsheetError {
  if (arg === undefined || arg.trim() === "") return ownCell(context);
  const read = referenced(arg, context);
  if (read.kind === "error") return read.error;
  if (read.kind === "value" || read.areas.length !== 1) return VALUE_ERROR;
  const ref = topLeftCell(read.areas[0] ?? "");
  const [, letters = "A", digits = "1"] = PLACE.exec(ref.slice(ref.lastIndexOf("!") + 1)) ?? [];
  const names = context.sheetNames ?? [currentSheetOf(context)];
  const written = sheetOfArea(read.areas[0] ?? "", currentSheetOf(context));
  // A missing sheet's shadow has no place in the workbook to tell.
  if (isShadowSheetIn(context.shadowReading, written)) return REF_ERROR;
  const sheet = names[(sheetNumber(written, names) ?? 1) - 1] ?? written;
  return { ref, sheet, sheetIsCurrent: sheet === currentSheetOf(context), col: columnToIndex(letters) + 1, row: Number(digits) };
}

const absoluteAddress = (cell: ReadCell): string =>
  `${cell.sheetIsCurrent ? "" : `${quotedSheetNameAfterBook(cell.sheet)}!`}$${indexToColumn(cell.col - 1)}$${cell.row}`;

const isBlank = (cell: ReadCell, context: FunctionContext): boolean => context.isBlankReference?.(cell.ref) === true;

/** CELL("type"): b for a blank cell, l for text, v for anything else. */
function typeLetter(cell: ReadCell, context: FunctionContext): string {
  if (isBlank(cell, context)) return "b";
  return typeof context.getCellValue(cell.ref) === "string" ? "l" : "v";
}

/** CELL("prefix"): text is left-aligned here, as Excel aligns it by default, so `'`; anything else "". */
const prefixMark = (cell: ReadCell, context: FunctionContext): string => (typeLetter(cell, context) === "l" ? "'" : "");

/** CELL("contents"): a blank cell reads as 0, as Excel answers. */
const contentsOf = (cell: ReadCell, context: FunctionContext): CellValue => (isBlank(cell, context) ? 0 : context.getCellValue(cell.ref));

// Excel locks every cell until it is unlocked, and no cell here can be unlocked.
const LOCKED = 1;

const formatOf = (cell: ReadCell, context: FunctionContext): string | undefined => context.cellFormat?.(cell.ref) ?? undefined;

type CellAnswer = (cell: ReadCell, context: FunctionContext) => CellValue;

const CELL_ANSWERS: Record<string, CellAnswer> = {
  address: (cell) => absoluteAddress(cell),
  col: (cell) => cell.col,
  row: (cell) => cell.row,
  contents: contentsOf,
  type: typeLetter,
  prefix: prefixMark,
  format: (cell, context) => cellFormatCode(formatOf(cell, context)),
  color: (cell, context) => (negativeInColour(formatOf(cell, context)) ? 1 : 0),
  parentheses: (cell, context) => (positiveInBrackets(formatOf(cell, context)) ? 1 : 0),
  filename: () => "",
  protect: () => LOCKED,
};
const CELL_NOT_KEPT = new Set(["width"]);

const infoTypeOf = (args: string[], context: FunctionContext): string | SpreadsheetError => {
  const value = context.evaluateFormula(requiredArg(context, args, 0));
  return isSpreadsheetErrorValue(value) ? value : toString(value).toLowerCase();
};

const cellHandler: FunctionHandler = (args, context) => {
  const infoType = infoTypeOf(args, context);
  if (isSpreadsheetErrorValue(infoType)) return infoType;
  const answer = CELL_ANSWERS[infoType];
  if (answer === undefined) return CELL_NOT_KEPT.has(infoType) ? NA_ERROR : VALUE_ERROR;
  const cell = readCell(args[1], context);
  return isSpreadsheetErrorValue(cell) ? cell : answer(cell, context);
};

const INFO_ANSWERS: Record<string, (context: FunctionContext) => CellValue> = {
  numfile: (context) => {
    const names = context.sheetNames ?? [currentSheetOf(context)];
    return (context.shadowReading?.tabsOf(names) ?? names).length;
  },
  recalc: () => "Automatic",
};
const INFO_NOT_KEPT = new Set(["directory", "origin", "osversion", "release", "system"]);

const infoHandler: FunctionHandler = (args, context) => {
  const infoType = infoTypeOf(args, context);
  if (isSpreadsheetErrorValue(infoType)) return infoType;
  const answer = INFO_ANSWERS[infoType];
  if (answer !== undefined) return answer(context);
  return INFO_NOT_KEPT.has(infoType) ? NA_ERROR : VALUE_ERROR;
};

functionRegistry.register({
  name: "CELL",
  handler: cellHandler,
  minArgs: 1,
  maxArgs: 2,
  description: "Returns information about a cell: its address, column, row, contents, type or number format",
  examples: ['CELL("address", B2)', 'CELL("format", C3)'],
  category: CATEGORY,
});

functionRegistry.register({
  name: "INFO",
  handler: infoHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Returns information about the workbook: the number of sheets, or how it recalculates",
  examples: ['INFO("numfile")', 'INFO("recalc")'],
  category: CATEGORY,
});
