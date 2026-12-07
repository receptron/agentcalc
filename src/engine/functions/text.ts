/**
 * Text Functions
 */

import { numberArgument, functionRegistry, requiredArg, toString, valueReadAsText, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { propagatedError } from "../formulaError";
import { formatWithPattern } from "../textFormat";
import { renderTextSection, splitFormatSections, splitTextSection } from "../formatSections";
import { isRenderableSerial, parseDateFormat, renderDatePattern } from "../textDateFormat";
import { chosenSectionMixes } from "../mixedFormatCode";
import { refusesFormatCode } from "../formatCodeRefusal";
import { withSystemDateTime } from "../systemDateTimeTag";
import { withoutFills } from "../textFill";
import { dayFirst, formulaNumberText, numberFromText, parseNumericString } from "../numericCoercion";
import { withoutExtraSpaces } from "../trimSpaces";
import { excelLower, excelProper, excelUpper } from "../excelCaseMapping";
import { foldedIndexOf, searchFolded, searchFoldedText } from "../searchFold";
import { patternSource } from "../textFold";
import { dateTimeValueOf, formulaDateSerial, readingNow } from "../timeText";
import type { CellValue } from "../types";
import { textRunsOf } from "./text-characters";
import { concatenatedRuns, firstRunError } from "./textRuns";
import { withinTextCap } from "../textLengthCap";
import { withinFormattedTextLength } from "../formattedTextLength";
import { snappedWhole } from "../digitCount";
import { asciiDigits } from "../scriptDigits";
import {
  characterIndexOfUnit,
  characterLength,
  leftCharacters,
  midCharacters,
  replaceCharacters,
  rightCharacters,
  unitOffsetOfCharacter,
} from "./code-point-text-math";

// Excel LEFT/RIGHT reject a negative count with #VALUE!; 0 and over-length
// counts keep substring's clamping.
// Excel truncates a fractional count toward zero and rejects a non-finite or
// negative one with #VALUE! (LEFT/RIGHT with "x" or -1). Normalising once keeps
// LEFT and RIGHT consistent instead of each feeding a raw Number() to substring.
export const normalizeCharCount = (count: number): number | SpreadsheetError => {
  // Test the sign before truncating: Math.trunc(-0.5) is -0, which is not < 0.
  if (!Number.isFinite(count) || count < 0) return VALUE_ERROR;
  return Math.trunc(count);
};

/** LEFT's, RIGHT's, LEFTB's and RIGHTB's count: refused as `normalizeCharCount` refuses it, then
 *  read as `snappedWhole` reads it (`LEFT("abcdef",2.9999999)` is "abc"; MID only truncates). */
export const snappedCharCount = (count: number): number | SpreadsheetError => {
  const chars = normalizeCharCount(count);
  return isSpreadsheetErrorValue(chars) ? chars : snappedWhole(count);
};

export const takeLeft = (text: string, count: number): string | SpreadsheetError => {
  const chars = snappedCharCount(count);
  return isSpreadsheetErrorValue(chars) ? chars : leftCharacters(text, chars);
};

export const takeRight = (text: string, count: number): string | SpreadsheetError => {
  const chars = snappedCharCount(count);
  return isSpreadsheetErrorValue(chars) ? chars : rightCharacters(text, chars);
};

// Replace the nth (1-based) occurrence; split/join keeps matches non-overlapping,
// matching the replace-all path.
const replaceNthOccurrence = (text: string, oldText: string, newText: string, nth: number): string => {
  const parts = text.split(oldText);
  if (nth > parts.length - 1) return text;
  return parts.slice(0, nth).join(oldText) + newText + parts.slice(nth).join(oldText);
};

// Excel SUBSTITUTE: empty old_text returns the text unchanged (never inserts
// between characters); a supplied instance ≤ 0 or non-finite is a #VALUE! error.
export const substituteText = (text: string, oldText: string, newText: string, instance?: number): string | SpreadsheetError => {
  if (oldText === "") return text;
  if (instance === undefined) return text.split(oldText).join(newText);
  const nth = Math.trunc(instance);
  if (!Number.isFinite(nth) || nth <= 0) return VALUE_ERROR;
  return replaceNthOccurrence(text, oldText, newText, nth);
};

/** An error value raised, as `=A1+1` raises A1's: read as its text, a #DIV/0! cell made LEN answer 7 and
 *  CONCATENATE "a#DIV/0!". */
function raisingError(value: CellValue): CellValue {
  if (isSpreadsheetErrorValue(value)) throw propagatedError(value.code);
  return value;
}

/** An argument's value, an error raised. */
const valueOf = (context: FunctionContext, arg: string): CellValue => raisingError(context.evaluateFormula(arg));

/** A number argument, read as `Number` reads its value. */
export const numberOf = (context: FunctionContext, args: string[], index: number): number => Number(valueOf(context, requiredArg(context, args, index)));

/** MID's and MIDB's start_num, text that is no number failing as #VALUE! before num_chars is read, as
 *  Excel reads the arguments left to right; its range is checked with the count. */
export function startNumberOf(context: FunctionContext, args: string[], index: number): number | SpreadsheetError {
  const start = numberOf(context, args, index);
  return Number.isNaN(start) ? VALUE_ERROR : start;
}

/** An argument as text. A reference to a blank cell, or a blank element, is "", as Excel reads it in a text
 *  function, where evaluating it reads it as 0. */
const textOf = (context: FunctionContext, arg: string): string => toString(raisingError(valueReadAsText(arg, context)));

export const textArg = (context: FunctionContext, args: string[], index: number): string => textOf(context, requiredArg(context, args, index));

const concatenateHandler: FunctionHandler = (args, context) => withinTextCap("CONCATENATE", args.map((arg) => textOf(context, arg.trim())).join(""));

// CONCAT joins every cell of a range or table it is given, a blank one as "", as TEXTJOIN does;
// CONCATENATE takes one value in each argument and answers element by element over an array.
const concatHandler: FunctionHandler = (args, context) => {
  const runs = args.flatMap((arg) => textRunsOf(arg, context));
  return firstRunError(runs) ?? withinTextCap("CONCAT", concatenatedRuns(runs));
};

const leftHandler: FunctionHandler = (args, context) => {
  const text = textArg(context, args, 0);
  const numChars = args.length === 2 ? numberOf(context, args, 1) : 1;

  return takeLeft(text, numChars);
};

const rightHandler: FunctionHandler = (args, context) => {
  const text = textArg(context, args, 0);
  const numChars = args.length === 2 ? numberOf(context, args, 1) : 1;

  return takeRight(text, numChars);
};

/** Excel MID: 1-based start, count of characters. `substring` SWAPS its bounds
 *  when they are reversed, so a negative count read backwards from `start` and
 *  returned earlier characters — `MID("Hello",3,-1)` gave "e" instead of an
 *  error. Both arguments are validated here instead. */
export const takeMid = (text: string, start: number, count: number): string | SpreadsheetError => {
  const chars = normalizeCharCount(count);
  if (isSpreadsheetErrorValue(chars)) return chars;
  if (!Number.isFinite(start) || start < 1) return VALUE_ERROR;
  return midCharacters(text, Math.trunc(start) - 1, chars);
};

const midHandler: FunctionHandler = (args, context) => {
  const text = textArg(context, args, 0);
  const start = startNumberOf(context, args, 1);
  return isSpreadsheetErrorValue(start) ? start : takeMid(text, start, numberOf(context, args, 2));
};

const lenHandler: FunctionHandler = (args, context) => {
  const text = textArg(context, args, 0);
  return characterLength(text);
};

const upperHandler: FunctionHandler = (args, context) => {
  const text = textArg(context, args, 0);
  return excelUpper(text);
};

const lowerHandler: FunctionHandler = (args, context) => {
  const text = textArg(context, args, 0);
  return excelLower(text);
};

const properHandler: FunctionHandler = (args, context) => {
  const text = textArg(context, args, 0);
  return excelProper(text);
};

const trimHandler: FunctionHandler = (args, context) => {
  return withoutExtraSpaces(textArg(context, args, 0));
};

const substituteHandler: FunctionHandler = (args, context) => {
  const text = textArg(context, args, 0);
  const oldText = textArg(context, args, 1);
  const newText = textArg(context, args, 2);
  const instance = args.length === 4 ? numberOf(context, args, 3) : undefined;

  const substituted = substituteText(text, oldText, newText, instance);
  return isSpreadsheetErrorValue(substituted) ? substituted : withinTextCap("SUBSTITUTE", substituted);
};

const replaceHandler: FunctionHandler = (args, context) => {
  const oldText = textArg(context, args, 0);
  const startNum = numberArgument(requiredArg(context, args, 1), context);
  const numChars = numberArgument(requiredArg(context, args, 2), context);
  const newText = textArg(context, args, 3);
  // Excel refuses a start before the first character and a negative count.
  if (Math.trunc(startNum) < 1 || numChars < 0) return VALUE_ERROR;
  return withinTextCap("REPLACE", replaceCharacters(oldText, Math.trunc(startNum) - 1, Math.trunc(numChars), newText));
};

/** Where `find` first stands in `within` at or after the 0-based `start`, 1-based. FIND compares
 *  literally and with case; SEARCH ignores case and reads `?`, `*` and `~` as wildcards, as Microsoft's
 *  SEARCH page says. A start before the text or past its end, or no match, is #VALUE!; an empty
 *  `find` matches at the start. */
export const locateSubstring = (find: string, within: string, start: number, options: { caseInsensitive: boolean }): number | SpreadsheetError => {
  if (!Number.isFinite(start) || start < 0) return VALUE_ERROR;
  // An empty find_text matches at start_num itself, up to just past the end (`FIND("","abc",4)` is 4).
  if (find === "") return start <= within.length ? start + 1 : VALUE_ERROR;
  if (start >= within.length) return VALUE_ERROR;
  const index = options.caseInsensitive ? wildcardIndex(find, within, start) : within.indexOf(find, start);
  return index === -1 ? VALUE_ERROR : index + 1;
};

// SEARCH's `~` escapes only `?`, `*` and `~`; before any other character it is a `~` itself.
const SEARCH_ESCAPE = /~([?*~])|~/g;

/** `find` with each `~` that escapes nothing written as an escaped `~`, for the shared wildcard reading. */
const searchEscapes = (find: string): string => find.replace(SEARCH_ESCAPE, (token, escaped: string | undefined) => (escaped === undefined ? "~~" : token));

/** The first index at or after `start` where the wildcard pattern `find` matches, or -1. `within` and
 *  the pattern's literal runs are folded (searchFold.ts: case, width, kana), so a full-width `？` stays
 *  literal, and the match is answered where it stands in `within`.
 *  Positions count UTF-16 units and the pattern is not a Unicode one, so `?` matches one unit as Excel's
 *  does (`SEARCH("a?b","a😀b")` misses, `SEARCH("a??b","a😀b")` is 1). */
function wildcardIndex(find: string, within: string, start: number): number {
  const pattern = new RegExp(patternSource(searchEscapes(find), searchFoldedText), "gis");
  const { folded, origins } = searchFolded(within);
  pattern.lastIndex = foldedIndexOf(origins, start);
  const index = pattern.exec(folded)?.index;
  return index === undefined ? -1 : (origins[index] ?? -1);
}

/** `locateSubstring` with the start and the answer counted in characters, as FIND and SEARCH count
 *  them, where FINDB and SEARCHB pass UTF-16 offsets. A match starting inside a pair is in that character. */
const locateCharacters = (find: string, within: string, start: number, options: { caseInsensitive: boolean }): number | SpreadsheetError => {
  const position = locateSubstring(find, within, unitOffsetOfCharacter(within, start), options);
  return isSpreadsheetErrorValue(position) ? position : characterIndexOfUnit(within, position - 1) + 1;
};

// FIND and SEARCH differ only in whether case is ignored.
const makeLocateHandler =
  (caseInsensitive: boolean): FunctionHandler =>
  (args, context) => {
    const findText = textArg(context, args, 0);
    const withinText = textArg(context, args, 1);
    const startPos = args.length === 3 ? Math.trunc(numberOf(context, args, 2)) - 1 : 0;
    return locateCharacters(findText, withinText, startPos, { caseInsensitive });
  };

const findHandler: FunctionHandler = makeLocateHandler(false);

const searchHandler: FunctionHandler = makeLocateHandler(true);

// Excel's TEXT reads text that is a number or a date as that value, so a date
// kept as text (a CSV column) still takes a date format.
const textAsValue = (value: CellValue, preferDDMMYYYY = false): CellValue => {
  if (typeof value !== "string") return value;
  return parseNumericString(value) ?? formulaDateSerial(value, readingNow(preferDDMMYYYY)) ?? value;
};

const formatAsText = (value: number, format: string): string | SpreadsheetError | null => {
  // An empty format is one empty section, so a negative number keeps only its sign (`TEXT(-1,"")` is "-").
  if (format === "") return value < 0 ? "-" : "";
  if (chosenSectionMixes(value, format)) return VALUE_ERROR;
  const date = parseDateFormat(format, value);
  if (!date) return formatWithPattern(value, format);
  return isRenderableSerial(date.serial, date.tokens) ? renderDatePattern(date.serial, date.tokens, date.numerals, date.names) : VALUE_ERROR;
};

// Text goes through the format's text section, or comes back as it is when there is none.
const textThroughFormat = (text: string, format: string): string => {
  const { textSection } = splitTextSection(splitFormatSections(format));
  return textSection === undefined ? text : renderTextSection(textSection, text);
};

const textHandler: FunctionHandler = (args, context) => {
  const value = textAsValue(valueOf(context, requiredArg(context, args, 0)), context.preferDDMMYYYY);
  const writtenFormat = withoutFills(textArg(context, args, 1));
  if (writtenFormat === null || refusesFormatCode(writtenFormat)) return VALUE_ERROR;
  const format = withSystemDateTime(writtenFormat);
  if (typeof value === "string") return textThroughFormat(value, format);
  if (typeof value !== "number") return toString(value);
  return withinFormattedTextLength(formatAsText(value, format) ?? toString(value));
};

// Accounting's negative: the number in brackets, `(1,234.50)`, `($5)`, `$(5)` or `¥(5)`; a percent may follow them, `(5)%`.
const BRACKETED = /^\s*([$¥]?)\s*\((.*)\)\s*(%?)\s*$/s;
// What may not stand first inside the brackets: a sign, perhaps after a currency or a percent sign,
// or a `$` when one already stands outside them.
const SIGNED = /^\s*(?:[$€¥%]|US\$)?\s*[+-]/;
const CURRENCY_FIRST = /^\s*\$/;
// After an outer `$` or `¥` the brackets hold only what a cell reads: no other currency, no leading percent.
const outerCurrencyValue = (bracketed: string, percent: string): number | SpreadsheetError =>
  CURRENCY_FIRST.test(bracketed) || percent !== "" ? VALUE_ERROR : (parseNumericString(bracketed) ?? VALUE_ERROR);

/** Excel VALUE: the WHOLE string must be a number as a formula reads one (`formulaNumberText`:
 *  commas only between groups of three digits, a currency sign, a `%` before or after); trailing
 *  text is an error, not a prefix to salvage. A number in brackets is negative, as accounting
 *  writes it; one already signed there (`(-5)`) is #VALUE!. A percent after the brackets reads as
 *  one at the end inside them, never beside a currency. */
export const parseValueText = (raw: string): number | SpreadsheetError => {
  const [, outerCurrency = "", bracketed, percent = ""] = BRACKETED.exec(raw) ?? [];
  if (bracketed === undefined) return numericTextValue(raw);
  const isMalformed = SIGNED.test(bracketed) || BRACKETED.test(bracketed);
  const inner = isMalformed ? VALUE_ERROR : outerCurrency !== "" ? outerCurrencyValue(bracketed, percent) : numericTextValue(bracketed + percent);
  return typeof inner === "number" ? -inner : inner;
};

const numericTextValue = (raw: string): number | SpreadsheetError => formulaNumberText(raw) ?? VALUE_ERROR;

/** VALUE's reading of text: a number (perhaps in brackets), then a date (`2024-01-10`), and last
 *  a time, perhaps after a date (`16:48:00`, `2020-01-02 12:00`). */
export const valueTextNumber = (text: string, context: FunctionContext): number | SpreadsheetError => {
  const number = parseValueText(text);
  if (!isSpreadsheetErrorValue(number)) return number;
  return numberFromText(text, dayFirst(context)) ?? dateTimeValueOf(text, readingNow(context.preferDDMMYYYY)) ?? number;
};

const valueHandler: FunctionHandler = (args, context) => valueTextNumber(asciiDigits(toString(valueOf(context, requiredArg(context, args, 0)))), context);

const exactHandler: FunctionHandler = (args, context) => {
  const text1 = textArg(context, args, 0);
  const text2 = textArg(context, args, 1);

  return text1 === text2;
};

// Register all text functions
functionRegistry.register({
  name: "CONCATENATE",
  handler: concatenateHandler,
  minArgs: 1,
  description: "Joins several text strings into one string",
  examples: ['CONCATENATE("Hello", " ", "World")', "CONCATENATE(A1, B1)"],
  category: "Text",
});

functionRegistry.register({
  name: "CONCAT",
  handler: concatHandler,
  minArgs: 1,
  description: "Joins several text strings, and every cell of a range, into one string",
  examples: ['CONCAT("Hello", " ", "World")', "CONCAT(A1, B1)"],
  category: "Text",
});

functionRegistry.register({
  name: "LEFT",
  handler: leftHandler,
  minArgs: 1,
  maxArgs: 2,
  description: "Returns the leftmost characters from a text string",
  examples: ['LEFT("Hello", 2)', "LEFT(A1, 3)"],
  category: "Text",
});

functionRegistry.register({
  name: "RIGHT",
  handler: rightHandler,
  minArgs: 1,
  maxArgs: 2,
  description: "Returns the rightmost characters from a text string",
  examples: ['RIGHT("Hello", 2)', "RIGHT(A1, 3)"],
  category: "Text",
});

functionRegistry.register({
  name: "MID",
  handler: midHandler,
  minArgs: 3,
  maxArgs: 3,
  description: "Returns characters from the middle of a text string",
  examples: ['MID("Hello", 2, 3)', "MID(A1, 1, 5)"],
  category: "Text",
});

functionRegistry.register({
  name: "LEN",
  handler: lenHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Returns the number of characters in a text string",
  examples: ['LEN("Hello")', "LEN(A1)"],
  category: "Text",
});

functionRegistry.register({
  name: "UPPER",
  handler: upperHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Converts text to uppercase",
  examples: ['UPPER("hello")', "UPPER(A1)"],
  category: "Text",
});

functionRegistry.register({
  name: "LOWER",
  handler: lowerHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Converts text to lowercase",
  examples: ['LOWER("HELLO")', "LOWER(A1)"],
  category: "Text",
});

functionRegistry.register({
  name: "PROPER",
  handler: properHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Capitalizes the first letter of each word",
  examples: ['PROPER("hello world")', "PROPER(A1)"],
  category: "Text",
});

functionRegistry.register({
  name: "TRIM",
  handler: trimHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Removes extra spaces from text",
  examples: ['TRIM("  hello  world  ")', "TRIM(A1)"],
  category: "Text",
});

functionRegistry.register({
  name: "SUBSTITUTE",
  handler: substituteHandler,
  minArgs: 3,
  maxArgs: 4,
  description: "Replaces old text with new text in a string",
  examples: ['SUBSTITUTE("Hello World", "World", "Earth")', 'SUBSTITUTE(A1, "old", "new", 1)'],
  category: "Text",
});

functionRegistry.register({
  name: "REPLACE",
  handler: replaceHandler,
  minArgs: 4,
  maxArgs: 4,
  description: "Replaces part of a text string with a different text string",
  examples: ['REPLACE("Hello World", 7, 5, "Earth")', 'REPLACE(A1, 1, 3, "New")'],
  category: "Text",
});

functionRegistry.register({
  name: "FIND",
  handler: findHandler,
  minArgs: 2,
  maxArgs: 3,
  description: "Finds one text string within another (case-sensitive)",
  examples: ['FIND("o", "Hello")', 'FIND("World", A1)'],
  category: "Text",
});

functionRegistry.register({
  name: "SEARCH",
  handler: searchHandler,
  minArgs: 2,
  maxArgs: 3,
  description: "Finds one text string within another (case-insensitive)",
  examples: ['SEARCH("O", "Hello")', 'SEARCH("world", A1)'],
  category: "Text",
});

functionRegistry.register({
  name: "TEXT",
  handler: textHandler,
  minArgs: 2,
  maxArgs: 2,
  description: "Formats a number or a date and converts it to text",
  examples: ['TEXT(1234.5, "$#,##0.00")', 'TEXT(0.5, "0%")', 'TEXT(A2, "yyyy-mm")'],
  category: "Text",
});

functionRegistry.register({
  name: "VALUE",
  handler: valueHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Converts a text string to a number",
  examples: ['VALUE("123")', 'VALUE("$1,234.56")'],
  category: "Text",
});

functionRegistry.register({
  name: "EXACT",
  handler: exactHandler,
  minArgs: 2,
  maxArgs: 2,
  description: "Checks if two text strings are exactly the same",
  examples: ['EXACT("Hello", "hello")', "EXACT(A1, B1)"],
  category: "Text",
});
