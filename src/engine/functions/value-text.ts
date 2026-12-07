/**
 * VALUETOTEXT, ARRAYTOTEXT and ENCODEURL. The text they write lives in value-text-math.ts.
 */

import { isCellArray } from "../cellArray";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { dayFirst, toScalarNumber } from "../numericCoercion";
import { isSoleRangeReference } from "../spillCandidate";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { caughtValue } from "./information";
import { namesOneBlankCell } from "../blankReferenceArgument";
import { soleErrorOf } from "./soleError";
import { arrayText, encodedUrl, valueText, valueTextFormat, type BlankPlaces, type ValueTextFormat } from "./value-text-math";

const CATEGORY = "Text";

/** An argument as a table: a range's cells (a blank one as ""), an array, or one value as a 1×1 table. */
function tableOf(arg: string, context: FunctionContext): CellArray {
  const trimmed = arg.trim();
  if (context.isBlankReference?.(trimmed) === true) return [[""]];
  if (isSoleRangeReference(trimmed) && context.getRangeGrid) return context.getRangeGrid(trimmed);
  const value = caughtValue(trimmed, context);
  return isCellArray(value) ? value : [[value]];
}

/** The blank cells of a sole range reference: the "" places that are not a formula's empty text. */
function blankPlacesOf(arg: string, context: FunctionContext): BlankPlaces {
  const trimmed = arg.trim();
  if (!isSoleRangeReference(trimmed) || !context.getCriteriaRangeCells) return new Set();
  const { values, emptyText } = context.getCriteriaRangeCells(trimmed);
  return new Set(values.flatMap((value, place) => (value === "" && !emptyText.has(place) ? [place] : [])));
}

/** One value: a table's first element, as a function taking one value reads a 1×1 table. */
const oneValue = (arg: string, context: FunctionContext): CellValue => tableOf(arg, context)[0]?.[0] ?? "";

/** The format argument: concise when left out; 0 or 1; #VALUE! for anything else. */
function formatOf(arg: string | undefined, context: FunctionContext): ValueTextFormat | SpreadsheetError {
  if (arg === undefined || arg.trim() === "") return "concise";
  const code = toScalarNumber(oneValue(arg, context), dayFirst(context));
  return isSpreadsheetErrorValue(code) ? code : (valueTextFormat(code) ?? VALUE_ERROR);
}

// A blank cell is nothing to write, in either format (`VALUETOTEXT(B2,1)` is "" where `VALUETOTEXT("",1)` is `""`).
const valueToTextHandler: FunctionHandler = (args, context) => {
  const format = formatOf(args[1], context);
  if (isSpreadsheetErrorValue(format)) return format;
  const arg = requiredArg(context, args, 0);
  return namesOneBlankCell(arg, context.isBlankReference) ? "" : valueText(oneValue(arg, context), format);
};

// Excel answers #VALUE! for one blank cell, though `ARRAYTOTEXT("")` is "".
// An array that is one error value is that error, ahead of the format's failure.
const arrayToTextHandler: FunctionHandler = (args, context) => {
  const arg = requiredArg(context, args, 0);
  const table = tableOf(arg, context);
  const format = soleErrorOf(table) ?? formatOf(args[1], context);
  if (isSpreadsheetErrorValue(format)) return format;
  if (namesOneBlankCell(arg, context.isBlankReference)) return VALUE_ERROR;
  return arrayText(table, format, format === "strict" ? blankPlacesOf(arg, context) : undefined);
};

const encodeUrlHandler: FunctionHandler = (args, context) => {
  const value = oneValue(requiredArg(context, args, 0), context);
  return isSpreadsheetErrorValue(value) ? value : encodedUrl(valueText(value, "concise"));
};

const definition = (name: string, handler: FunctionHandler, maxArgs: number, description: string, example: string): FunctionDefinition => ({
  name,
  handler,
  minArgs: 1,
  maxArgs,
  description,
  examples: [example],
  category: CATEGORY,
});

const WITH_FORMAT = 2;
const ONE_ARGUMENT = 1;

[
  definition("VALUETOTEXT", valueToTextHandler, WITH_FORMAT, "Returns a value as text; format 1 quotes text, as a formula writes it", "VALUETOTEXT(A1, 1)"),
  definition(
    "ARRAYTOTEXT",
    arrayToTextHandler,
    WITH_FORMAT,
    'Returns an array as text: "a, b, c", or with format 1 as an array constant {"a","b";"c","d"}',
    "ARRAYTOTEXT(A1:B2, 1)",
  ),
  definition("ENCODEURL", encodeUrlHandler, ONE_ARGUMENT, "Returns text percent-encoded for a URL", 'ENCODEURL("a b&c")'),
].forEach((each) => functionRegistry.register(each));
