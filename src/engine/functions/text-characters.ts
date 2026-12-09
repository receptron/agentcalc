/**
 * CHAR, CODE, UNICHAR, UNICODE, CLEAN, REPT, TEXTJOIN, TEXTBEFORE, TEXTAFTER and TEXTSPLIT. The rules
 * live in text-characters-math.ts, text-delimiters-math.ts and text-split-math.ts; an error in an
 * argument is the answer.
 */

import { cellsOf } from "../cellArray";
import { blankElementRead } from "../blankElement";
import { snappedToWhole } from "../digitCount";
import {
  answersTable,
  blankAwareRangeReader,
  functionRegistry,
  requiredArg,
  toString,
  valueReadAsText,
  type FunctionContext,
  type FunctionDefinition,
  type FunctionHandler,
} from "../registry";
import { NA_ERROR, VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { isSoleRangeReference } from "../spillCandidate";
import type { CellValue, FormulaValue } from "../types";
import { allRead, booleanArg, isLeftOut, numberArg, optionalNumberArg, padArg, type Read } from "./table-args";
import {
  characterOfCode,
  characterOfCodePoint,
  codeOfFirstCharacter,
  codePointOfFirstCharacter,
  repeated,
  withoutControlCharacters,
} from "./text-characters-math";
import { textBeside, type DelimiterSearch } from "./text-delimiters-math";
import { firstRunError, joinedRuns, sparseTextRuns, type TextRun } from "./textRuns";
import { splitText } from "./text-split-math";

const CATEGORY = "Text";
// Excel: the delimiter and ignore_empty, then up to 252 texts.
const MAX_JOIN_ARGS = 254;

const asText = (value: CellValue): Read<string> => (isSpreadsheetErrorValue(value) ? value : toString(value));

/** A text argument; a reference to a blank cell, or a blank element, is "" (evaluating it would read 0). */
export const textArg = (args: string[], context: FunctionContext, index: number): Read<string> =>
  asText(valueReadAsText(requiredArg(context, args, index).trim(), context));

/** A table's cells as text, a blank element as "" (blankElement.ts). */
const tableTexts = (text: string, evaluate: (formula: string) => FormulaValue): Read<string>[] =>
  cellsOf(evaluate(text)).map((cell) => asText(blankElementRead(cell, "text")));

/** Every cell an argument stands for, as text: a range's (a blank one ""), a table's (a blank element ""),
 *  or its one value. */
function textsOf(arg: string, context: FunctionContext): Read<string>[] {
  const text = arg.trim();
  if (isSoleRangeReference(text)) return blankAwareRangeReader(context)(text).map(asText);
  const evaluateTable = context.evaluateKeepingBlanks ?? context.evaluateValue;
  if (answersTable(text) && evaluateTable) return tableTexts(text, evaluateTable);
  return [asText(valueReadAsText(text, context))];
}

/** The texts an argument stands for as runs: a range reaching past the sheet as its cells inside the
 *  sheet and counts of blank cells (textRuns.ts), anything else as `textsOf` reads it. */
export function textRunsOf(arg: string, context: FunctionContext): TextRun[] {
  const text = arg.trim();
  const sparse = isSoleRangeReference(text) ? context.getSparseRangeValues?.(text) : null;
  return sparse ? sparseTextRuns(sparse, asText) : [{ texts: textsOf(text, context) }];
}

const ofText =
  (rule: (text: string) => FormulaValue): FunctionHandler =>
  (args, context) => {
    const text = textArg(args, context, 0);
    return isSpreadsheetErrorValue(text) ? text : rule(text);
  };

const ofNumber =
  (rule: (value: number) => FormulaValue): FunctionHandler =>
  (args, context) => {
    const value = numberArg(args, context, 0);
    return isSpreadsheetErrorValue(value) ? value : rule(value);
  };

const reptHandler: FunctionHandler = (args, context) => {
  const text = textArg(args, context, 0);
  if (isSpreadsheetErrorValue(text)) return text;
  const times = numberArg(args, context, 1);
  return isSpreadsheetErrorValue(times) ? times : repeated(text, times);
};

/** TEXTJOIN(delimiter, ignore_empty, text1, …): ignore_empty's failure first, then the delimiter's, as Excel records. */
const textJoinHandler: FunctionHandler = (args, context) => {
  const ignoreEmpty = booleanArg(args, context, 1);
  if (isSpreadsheetErrorValue(ignoreEmpty)) return ignoreEmpty;
  const delimiters = allRead(textsOf(requiredArg(context, args, 0), context));
  if (isSpreadsheetErrorValue(delimiters)) return delimiters;
  const runs = args.slice(2).flatMap((arg) => textRunsOf(arg, context));
  return firstRunError(runs) ?? joinedRuns(delimiters, ignoreEmpty, runs);
};

/** match_mode and match_end take 0 or 1 only; anything else is #VALUE!. */
const isFlag = (value: number): boolean => value === 0 || value === 1;

/** The delimiters and the optional instance_num, match_mode and match_end of TEXTBEFORE / TEXTAFTER. */
function delimiterSearch(args: string[], context: FunctionContext): Read<DelimiterSearch> {
  const delimiters = allRead(textsOf(requiredArg(context, args, 1), context));
  if (isSpreadsheetErrorValue(delimiters)) return delimiters;
  const numbers = allRead([optionalNumberArg(args, context, 2, 1), optionalNumberArg(args, context, 3, 0), optionalNumberArg(args, context, 4, 0)]);
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  const [instance = 1, matchMode = 0, matchEnd = 0] = numbers;
  if (!isFlag(matchMode) || !isFlag(matchEnd)) return VALUE_ERROR;
  // Excel takes a fraction down, as INT does: an instance of -1.2 is the second match from the end.
  const chosen = Math.floor(snappedToWhole(instance));
  return { delimiters, instance: chosen, instanceGiven: !isLeftOut(args, 2), ignoreCase: matchMode === 1, matchEnd: matchEnd === 1 };
}

/** The optional if_not_found: its value, or #N/A when it is left out. */
const ifNotFoundArg = (args: string[], context: FunctionContext): Read<string> => ((args[5]?.trim() ?? "") === "" ? NA_ERROR : textArg(args, context, 5));

/** TEXTBEFORE / TEXTAFTER(text, delimiter, [instance_num], [match_mode], [match_end], [if_not_found]). */
const besideHandler =
  (side: "before" | "after"): FunctionHandler =>
  (args, context) => {
    const text = textArg(args, context, 0);
    if (isSpreadsheetErrorValue(text)) return text;
    const search = delimiterSearch(args, context);
    return isSpreadsheetErrorValue(search) ? search : textBeside(text, search, side, ifNotFoundArg(args, context));
  };

/** The delimiters written at `index`, none when the argument is left out or empty. */
export const delimitersArg = (args: string[], context: FunctionContext, index: number): Read<string[]> =>
  (args[index]?.trim() ?? "") === "" ? [] : allRead(textsOf(args[index] ?? "", context));

/** TEXTSPLIT(text, col_delimiter, [row_delimiter], [ignore_empty], [match_mode], [pad_with]). */
const textSplitHandler: FunctionHandler = (args, context) => {
  const text = textArg(args, context, 0);
  if (isSpreadsheetErrorValue(text)) return text;
  const delimiters = allRead([delimitersArg(args, context, 1), delimitersArg(args, context, 2)]);
  if (isSpreadsheetErrorValue(delimiters)) return delimiters;
  const flags = allRead([booleanArg(args, context, 3), optionalNumberArg(args, context, 4, 0)]);
  if (isSpreadsheetErrorValue(flags)) return flags;
  const [ignoreEmpty, matchMode] = flags;
  if (typeof matchMode !== "number" || !isFlag(matchMode)) return VALUE_ERROR;
  const padWith = padArg(args, context, 5);
  const [columnDelimiters = [], rowDelimiters = []] = delimiters;
  return splitText(text, { columnDelimiters, rowDelimiters, ignoreEmpty: ignoreEmpty === true, ignoreCase: matchMode === 1, padWith });
};

const definition = (name: string, handler: FunctionHandler, arity: [number, number], description: string, example: string): FunctionDefinition => ({
  name,
  handler,
  minArgs: arity[0],
  maxArgs: arity[1],
  description,
  examples: [example],
  category: CATEGORY,
});

[
  definition("CHAR", ofNumber(characterOfCode), [1, 1], "Returns the character with a code: 1 to 255 by Windows-1252, then JIS X 0208", "CHAR(65)"),
  definition("CODE", ofText(codeOfFirstCharacter), [1, 1], "Returns the code (Windows-1252, then JIS X 0208) of the first character", 'CODE("A")'),
  definition("UNICHAR", ofNumber(characterOfCodePoint), [1, 1], "Returns the Unicode character with a code point", "UNICHAR(9731)"),
  definition("UNICODE", ofText(codePointOfFirstCharacter), [1, 1], "Returns the Unicode code point of the first character", 'UNICODE("€")'),
  definition("CLEAN", ofText(withoutControlCharacters), [1, 1], "Removes the control characters 0–31 from text", "CLEAN(A1)"),
  definition("REPT", reptHandler, [2, 2], "Repeats text a number of times", 'REPT("-", 10)'),
  definition("TEXTJOIN", textJoinHandler, [3, MAX_JOIN_ARGS], "Joins text with a delimiter, optionally skipping empty cells", 'TEXTJOIN(", ", TRUE, A1:A10)'),
  {
    ...definition("TEXTSPLIT", textSplitHandler, [2, 6], "Splits text into columns and rows at delimiters", 'TEXTSPLIT("a,b;c,d", ",", ";")'),
    spills: true,
    // `=TEXTSPLIT("a,b",)` names no delimiter, #VALUE!, where dropping the empty one would be too few arguments.
    readsTrailingEmpty: true,
  },
  definition(
    "TEXTBEFORE",
    besideHandler("before"),
    [2, 6],
    "Returns the text before a delimiter (a negative instance counts from the end)",
    'TEXTBEFORE("a-b-c", "-")',
  ),
  definition(
    "TEXTAFTER",
    besideHandler("after"),
    [2, 6],
    "Returns the text after a delimiter (a negative instance counts from the end)",
    'TEXTAFTER("a-b-c", "-", -1)',
  ),
].forEach((each) => functionRegistry.register(each));
