/**
 * SPLIT, JOIN and REGEXMATCH, from Google Sheets. The rules live in sheets-text-math.ts; an error in
 * an argument is the answer.
 */

import { answersTable, blankAwareRangeReader, functionRegistry, requiredArg, toString, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { isSoleRangeReference } from "../spillCandidate";
import type { CellValue } from "../types";
import { compiledPattern, regexTest } from "./regex-math";
import { isOneDimensional, joinedTexts, splitPieces, usesNonRe2Syntax } from "./sheets-text-math";
import { allRead, booleanArg, isLeftOut, tableArg, type Read } from "./table-args";
import { textArg } from "./text-characters";

const CATEGORY = "Text";
// The delimiter, then as many values as a call takes.
const MAX_JOIN_ARGS = 255;

/** A cell as JOIN writes it: a blank one as empty text. */
const cellText = (value: CellValue): string | SpreadsheetError =>
  isSpreadsheetErrorValue(value) ? value : value === null || value === undefined ? "" : toString(value);

/** The texts one JOIN argument stands for; a table of more than one row and column is #VALUE!. */
function joinTexts(args: string[], context: FunctionContext, index: number): Read<string>[] {
  const arg = requiredArg(context, args, index).trim();
  if (!answersTable(arg) && !isSoleRangeReference(arg)) return [textArg(args, context, index)];
  const table = tableArg(args, context, index);
  if (!isOneDimensional(table)) return [VALUE_ERROR];
  // A range's blank cells are read as blank, not as the 0 a table of its values holds.
  return isSoleRangeReference(arg) ? blankAwareRangeReader(context)(arg).map(cellText) : table.flat().map(cellText);
}

// SPLIT(text, delimiter, [split_by_each], [remove_empty_text])
const splitHandler: FunctionHandler = (args, context) => {
  const texts = allRead([textArg(args, context, 0), textArg(args, context, 1)]);
  if (isSpreadsheetErrorValue(texts)) return texts;
  const flags = allRead([booleanArg(args, context, 2, true), booleanArg(args, context, 3, true)]);
  if (isSpreadsheetErrorValue(flags)) return flags;
  const [text = "", delimiter = ""] = texts;
  const [splitByEach = true, removeEmpty = true] = flags;
  return splitPieces(text, delimiter, { splitByEach, removeEmpty });
};

// JOIN(delimiter, value_or_array1, [value_or_array2, …])
const joinHandler: FunctionHandler = (args, context) => {
  const delimiter = isLeftOut(args, 0) ? "" : textArg(args, context, 0);
  if (isSpreadsheetErrorValue(delimiter)) return delimiter;
  const texts = args.slice(1).flatMap((_arg, offset) => joinTexts(args, context, offset + 1));
  return joinedTexts(delimiter, texts);
};

/** REGEXMATCH's text: Sheets reads text only, so a number or a logical value is #VALUE!. */
function matchedText(args: string[], context: FunctionContext): Read<string> {
  const arg = requiredArg(context, args, 0).trim();
  if (context.isBlankReference?.(arg)) return "";
  const value = context.evaluateFormula(arg);
  if (isSpreadsheetErrorValue(value)) return value;
  return typeof value === "string" ? value : VALUE_ERROR;
}

// REGEXMATCH(text, regular_expression)
const regexMatchHandler: FunctionHandler = (args, context) => {
  const text = matchedText(args, context);
  if (isSpreadsheetErrorValue(text)) return text;
  const source = textArg(args, context, 1);
  if (isSpreadsheetErrorValue(source)) return source;
  const pattern = usesNonRe2Syntax(source) ? null : compiledPattern(source, false);
  return pattern ? regexTest(text, pattern) : VALUE_ERROR;
};

[
  {
    name: "SPLIT",
    handler: splitHandler,
    minArgs: 2,
    maxArgs: 4,
    description:
      "Splits text into a row at each character of delimiter (or at the whole delimiter when split_by_each is FALSE), dropping empty pieces unless remove_empty_text is FALSE",
    examples: ['SPLIT("1,2,3", ",")', 'SPLIT(A2, " - ", FALSE)'],
    spills: true,
  },
  {
    name: "JOIN",
    handler: joinHandler,
    minArgs: 2,
    maxArgs: MAX_JOIN_ARGS,
    description: "Joins values and one-row or one-column arrays with a delimiter, blank cells included",
    examples: ['JOIN("-", A1:A10)', 'JOIN(", ", {1,2,3}, B1)'],
  },
  {
    name: "REGEXMATCH",
    handler: regexMatchHandler,
    minArgs: 2,
    maxArgs: 2,
    description: "Whether any part of text matches a regular expression (text only: a number is #VALUE!)",
    examples: ['REGEXMATCH(A2, "^[0-9]{3}-[0-9]{4}$")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: CATEGORY }));
