/**
 * The B functions (LENB, LEFTB, RIGHTB, MIDB, FINDB, SEARCHB, REPLACEB), which count in bytes, and the
 * width conversions ASC, DBCS and JIS, with PHONETIC. Counts and starts are checked as the functions
 * without B check them; the byte rules live in byteText.ts and widthText.ts.
 */

import { functionRegistry, numberArgument, requiredArg, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import { byteLength, bytePositionOf, indexAtByte, leftBytes, midBytes, replaceBytes, rightBytes } from "../byteText";
import { toFullWidth, toHalfWidth } from "../widthText";
import { byteWildcardIndex } from "../byteSearch";
import { searchesNothing } from "../wildcardTokens";
import { normalizeCharCount, numberOf, snappedCharCount, startNumberOf, textArg } from "./text";
import { snappedPosition } from "../textPosition";
import { referenced } from "./workbook-info";
import { topLeftCell } from "./workbook-info-math";
import { joinedReadings } from "../phoneticReading";
import type { CellValue } from "../types";

const CATEGORY = "Text";
const DEFAULT_COUNT = 1;
const FIRST_BYTE = 1;

const lenbHandler: FunctionHandler = (args, context) => byteLength(textArg(context, args, 0));

/** LEFTB or RIGHTB: the text's bytes from one end, a count of 1 when it is left out. */
const endBytesHandler =
  (take: (text: string, count: number) => string): FunctionHandler =>
  (args, context) => {
    const text = textArg(context, args, 0);
    const count = snappedCharCount(args.length === 2 ? numberOf(context, args, 1) : DEFAULT_COUNT);
    return isSpreadsheetErrorValue(count) ? count : take(text, count);
  };

const midbHandler: FunctionHandler = (args, context) => {
  const text = textArg(context, args, 0);
  const start = startNumberOf(context, args, 1);
  if (isSpreadsheetErrorValue(start)) return start;
  const count = normalizeCharCount(numberOf(context, args, 2));
  if (isSpreadsheetErrorValue(count)) return count;
  return Number.isFinite(start) && start >= FIRST_BYTE ? midBytes(text, Math.trunc(start), count) : VALUE_ERROR;
};

const replacebHandler: FunctionHandler = (args, context) => {
  const text = textArg(context, args, 0);
  const start = snappedPosition(numberArgument(requiredArg(context, args, 1), context));
  const count = numberArgument(requiredArg(context, args, 2), context);
  const replacement = textArg(context, args, 3);
  return start < FIRST_BYTE || count < 0 ? VALUE_ERROR : replaceBytes(text, start, Math.trunc(count), replacement);
};

/** FINDB or SEARCHB: the byte where `find` first stands, looking from the byte start_num. */
const locateBytesHandler =
  (caseInsensitive: boolean): FunctionHandler =>
  (args, context) => {
    const find = textArg(context, args, 0);
    const within = textArg(context, args, 1);
    const start = args.length === 3 ? snappedPosition(numberOf(context, args, 2)) : FIRST_BYTE;
    const index = Number.isFinite(start) && start >= FIRST_BYTE ? indexAtByte(within, start) : null;
    if (index === null) return VALUE_ERROR;
    // An empty find_text, or a SEARCHB pattern reading as nothing, matches at start_num itself, as FIND's does.
    if (caseInsensitive ? searchesNothing(find) : find === "") return start;
    const found = caseInsensitive ? byteWildcardIndex(find, within, index) : within.indexOf(find, index);
    return found === -1 ? VALUE_ERROR : bytePositionOf(within, found + 1);
  };

const widthHandler =
  (convert: (text: string) => string): FunctionHandler =>
  (args, context) =>
    convert(textArg(context, args, 0));

/** The cells PHONETIC reads of one area: a range's filled cells in reading order (its blank cells read as
 *  nothing), or a single cell. */
const areaCells = (area: string, context: FunctionContext): CellValue[] => {
  const filled = area.includes(":") ? context.getFilledRangeValues?.(area) : undefined;
  return filled ?? [context.getCellValue(topLeftCell(area))];
};

/** PHONETIC: the readings of a one-area reference's cells joined in reading order (phoneticReading.ts); a union
 *  reads its first area's top-left cell, as before. */
const phoneticHandler: FunctionHandler = (args, context) => {
  const read = referenced(requiredArg(context, args, 0), context);
  if (read.kind === "error") return read.error;
  if (read.kind === "value") return VALUE_ERROR;
  const [area = ""] = read.areas;
  return joinedReadings(read.areas.length === 1 ? areaCells(area, context) : [context.getCellValue(topLeftCell(area))]);
};

const definition = (
  name: string,
  handler: FunctionHandler,
  argCounts: { minArgs: number; maxArgs: number },
  description: string,
  example: string,
): FunctionDefinition => ({
  name,
  handler,
  ...argCounts,
  description,
  examples: [example],
  category: CATEGORY,
});

const ONE = { minArgs: 1, maxArgs: 1 };
const ONE_OR_TWO = { minArgs: 1, maxArgs: 2 };
const TWO_OR_THREE = { minArgs: 2, maxArgs: 3 };

[
  definition("LENB", lenbHandler, ONE, "Returns the number of bytes in a text string, a double-byte character counted as two", 'LENB("熊本")'),
  definition("LEFTB", endBytesHandler(leftBytes), ONE_OR_TWO, "Returns the leftmost bytes of a text string", 'LEFTB("熊本", 2)'),
  definition("RIGHTB", endBytesHandler(rightBytes), ONE_OR_TWO, "Returns the rightmost bytes of a text string", 'RIGHTB("熊本", 2)'),
  definition("MIDB", midbHandler, { minArgs: 3, maxArgs: 3 }, "Returns bytes from the middle of a text string", 'MIDB("熊本市", 3, 4)'),
  definition(
    "FINDB",
    locateBytesHandler(false),
    TWO_OR_THREE,
    "Finds one text string within another (case-sensitive), as a byte position",
    'FINDB("本", "熊本")',
  ),
  definition(
    "SEARCHB",
    locateBytesHandler(true),
    TWO_OR_THREE,
    "Finds one text string within another (case-insensitive), as a byte position",
    'SEARCHB("b", "熊AB")',
  ),
  definition(
    "REPLACEB",
    replacebHandler,
    { minArgs: 4, maxArgs: 4 },
    "Replaces bytes of a text string with a different text string",
    'REPLACEB("熊本", 3, 2, "谷")',
  ),
  definition("ASC", widthHandler(toHalfWidth), ONE, "Changes full-width letters, digits and katakana to half-width", 'ASC("ＡＢＣ")'),
  definition("DBCS", widthHandler(toFullWidth), ONE, "Changes half-width letters, digits and katakana to full-width", 'DBCS("ABC")'),
  definition("JIS", widthHandler(toFullWidth), ONE, "Changes half-width letters, digits and katakana to full-width (DBCS)", 'JIS("ｶﾀｶﾅ")'),
  definition("PHONETIC", phoneticHandler, ONE, "Returns the reading of a cell's text; with no reading kept, the text itself", "PHONETIC(A1)"),
].forEach((each) => functionRegistry.register(each));
