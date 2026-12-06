/**
 * REGEXTEST, REGEXEXTRACT and REGEXREPLACE. The rules live in regex-math.ts; an error in an argument
 * is the answer, and a pattern that is not one is #VALUE!.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { allRead, optionalNumberArg, type Read } from "./table-args";
import { textArg } from "./text-characters";
import {
  ALL_MATCHES,
  CASE_INSENSITIVE,
  CASE_SENSITIVE,
  FIRST_MATCH,
  FIRST_MATCH_GROUPS,
  compiledPattern,
  modeOf,
  regexExtract,
  regexReplace,
  regexTest,
} from "./regex-math";

const CATEGORY = "Text";
const CASE_MODES = [CASE_SENSITIVE, CASE_INSENSITIVE];
const RETURN_MODES = [FIRST_MATCH, ALL_MATCHES, FIRST_MATCH_GROUPS];
const OCCURRENCE_ALL = 0;

/** The text and the pattern, compiled with the case_sensitivity at `caseIndex`. */
function textAndPattern(args: string[], context: FunctionContext, caseIndex: number): Read<{ text: string; pattern: RegExp }> {
  const read = allRead([textArg(args, context, 0), textArg(args, context, 1)]);
  if (isSpreadsheetErrorValue(read)) return read;
  const caseMode = optionalNumberArg(args, context, caseIndex, CASE_SENSITIVE);
  const mode = isSpreadsheetErrorValue(caseMode) ? caseMode : modeOf(caseMode, CASE_MODES);
  if (isSpreadsheetErrorValue(mode)) return mode;
  const [text = "", source = ""] = read;
  const pattern = compiledPattern(source, mode === CASE_INSENSITIVE);
  return pattern ? { text, pattern } : VALUE_ERROR;
}

// REGEXTEST(text, pattern, [case_sensitivity])
const regexTestHandler: FunctionHandler = (args, context) => {
  const read = textAndPattern(args, context, 2);
  return isSpreadsheetErrorValue(read) ? read : regexTest(read.text, read.pattern);
};

// REGEXEXTRACT(text, pattern, [return_mode], [case_sensitivity])
const regexExtractHandler: FunctionHandler = (args, context) => {
  const read = textAndPattern(args, context, 3);
  if (isSpreadsheetErrorValue(read)) return read;
  const returnMode = optionalNumberArg(args, context, 2, FIRST_MATCH);
  const mode = isSpreadsheetErrorValue(returnMode) ? returnMode : modeOf(returnMode, RETURN_MODES);
  return isSpreadsheetErrorValue(mode) ? mode : regexExtract(read.text, read.pattern, mode);
};

// REGEXREPLACE(text, pattern, replacement, [occurrence], [case_sensitivity])
const regexReplaceHandler: FunctionHandler = (args, context) => {
  const read = textAndPattern(args, context, 4);
  if (isSpreadsheetErrorValue(read)) return read;
  const replacement = (args[2]?.trim() ?? "") === "" ? "" : textArg(args, context, 2);
  if (isSpreadsheetErrorValue(replacement)) return replacement;
  const occurrence = optionalNumberArg(args, context, 3, OCCURRENCE_ALL);
  return isSpreadsheetErrorValue(occurrence) ? occurrence : regexReplace(read.text, read.pattern, replacement, occurrence);
};

[
  {
    name: "REGEXTEST",
    handler: regexTestHandler,
    minArgs: 2,
    maxArgs: 3,
    description: "Whether text matches a regular expression; case_sensitivity 0 (default) matches case, 1 ignores it",
    examples: ['REGEXTEST(A2, "^[0-9]{3}-[0-9]{4}$")'],
  },
  {
    name: "REGEXEXTRACT",
    handler: regexExtractHandler,
    minArgs: 2,
    maxArgs: 4,
    description: "The part of text matching a regular expression: the first match (0), every match as a row (1), or the first match's groups as a row (2)",
    examples: ['REGEXEXTRACT(A2, "[0-9]+")', 'REGEXEXTRACT(A2, "[A-Z][a-z]+", 1)'],
    spills: true,
  },
  {
    name: "REGEXREPLACE",
    handler: regexReplaceHandler,
    minArgs: 3,
    maxArgs: 5,
    description:
      "Replaces the matches of a regular expression ($1 or \\1 for a group, $& the match, \\U…\\E upper case); occurrence 0 (default) replaces every one, n the nth, -n the nth from the end",
    examples: ['REGEXREPLACE(A2, "([a-z]+)@", "$1 at ")', 'REGEXREPLACE(A2, "[0-9]", "#", -1)'],
    // An empty replacement written last (`REGEXREPLACE(A2, "[0-9]",)`) deletes the matches.
    readsTrailingEmpty: true,
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: CATEGORY }));
