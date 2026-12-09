/**
 * FUZZYSCORE and FUZZYLOOKUP: not Excel or Google Sheets functions; they score and look up text that is
 * nearly the same ("Jon Smith" and "john smith"), as rapidfuzz does in pandas work and Power Query's
 * fuzzy merge does in Excel. The rules live in fuzzy-text-math.ts.
 */

import { functionRegistry, requiredArg, toString, type FunctionContext, type FunctionHandler } from "../registry";
import { NA_ERROR, NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { bestMatch, codePoints, isFuzzyMethod, MAX_COMPARED_PAIRS, similarity, type FuzzyMethod } from "./fuzzy-text-math";
import { booleanArg, cellGrid, isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { textArg } from "./text-characters";

// Power Query's fuzzy merge matches at a similarity of 0.80 unless told otherwise.
const DEFAULT_THRESHOLD = 0.8;

/** The method at `index`: "levenshtein" when left out, else that name or "jaro-winkler", in any case. */
function methodArg(args: string[], context: FunctionContext, index: number): Read<FuzzyMethod> {
  if (isLeftOut(args, index)) return "levenshtein";
  const value = context.evaluateFormula(requiredArg(context, args, index));
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return isFuzzyMethod(name) ? name : VALUE_ERROR;
}

/** A text's code points as compared: lower case unless the case is to match. */
const comparedPoints = (text: string, matchCase: boolean): number[] => codePoints(matchCase ? text : text.toLowerCase());

// FUZZYSCORE(text1, text2, [method], [match_case]): elementwise, so each argument here is one value.
const fuzzyScoreHandler: FunctionHandler = (args, context) => {
  const [first, second] = [textArg(args, context, 0), textArg(args, context, 1)];
  const method = methodArg(args, context, 2);
  const matchCase = booleanArg(args, context, 3, false);
  if (isSpreadsheetErrorValue(first) || isSpreadsheetErrorValue(second) || isSpreadsheetErrorValue(method) || isSpreadsheetErrorValue(matchCase))
    return [first, second, method, matchCase].find(isSpreadsheetErrorValue) ?? VALUE_ERROR;
  const [a, b] = [comparedPoints(first, matchCase), comparedPoints(second, matchCase)];
  return a.length * b.length > MAX_COMPARED_PAIRS ? NUM_ERROR : similarity(method, a, b);
};

/** A one-row or one-column argument's cells, in order; #VALUE! for a table both wider and taller. */
function vectorArg(args: string[], context: FunctionContext, index: number): Read<CellValue[]> {
  const grid = cellGrid(args, context, index);
  return grid.length > 1 && (grid[0]?.length ?? 0) > 1 ? VALUE_ERROR : grid.flat();
}

/** A candidate's code points as compared, or null for a cell that takes no part: a blank, empty text or an error. */
const candidatePoints = (cell: CellValue, matchCase: boolean): number[] | null =>
  isSpreadsheetErrorValue(cell) || cell === "" ? null : comparedPoints(toString(cell), matchCase);

/** What FUZZYLOOKUP reads besides the lookup values. */
interface LookupSetting {
  candidates: (number[] | null)[];
  returned: CellValue[];
  threshold: number;
  method: FuzzyMethod;
  matchCase: boolean;
}

/** The return array: the lookup array when left out, else as many cells in one row or column. */
function returnedArg(args: string[], context: FunctionContext, lookupArray: CellValue[]): Read<CellValue[]> {
  if (isLeftOut(args, 2)) return lookupArray;
  const returned = vectorArg(args, context, 2);
  return isSpreadsheetErrorValue(returned) || returned.length === lookupArray.length ? returned : VALUE_ERROR;
}

/** FUZZYLOOKUP's arguments after the lookup values, or the first error, left to right; a threshold outside 0–1 is #NUM!. */
function lookupSetting(args: string[], context: FunctionContext): Read<LookupSetting> {
  const lookupArray = vectorArg(args, context, 1);
  if (isSpreadsheetErrorValue(lookupArray)) return lookupArray;
  const returned = returnedArg(args, context, lookupArray);
  const threshold = optionalNumberArg(args, context, 3, DEFAULT_THRESHOLD);
  const method = methodArg(args, context, 4);
  const matchCase = booleanArg(args, context, 5, false);
  if (isSpreadsheetErrorValue(returned) || isSpreadsheetErrorValue(threshold) || isSpreadsheetErrorValue(method) || isSpreadsheetErrorValue(matchCase))
    return [returned, threshold, method, matchCase].find(isSpreadsheetErrorValue) ?? VALUE_ERROR;
  if (threshold < 0 || threshold > 1) return NUM_ERROR;
  return { candidates: lookupArray.map((cell) => candidatePoints(cell, matchCase)), returned, threshold, method, matchCase };
}

/** One lookup value's answer: the returned cell beside the best candidate, #N/A when none reaches the threshold. */
function lookedUp(value: CellValue, setting: LookupSetting): CellValue {
  if (isSpreadsheetErrorValue(value)) return value;
  const query = comparedPoints(toString(value), setting.matchCase);
  const choice = bestMatch({ query, candidates: setting.candidates, threshold: setting.threshold, method: setting.method });
  if (choice === "too large") return NUM_ERROR;
  return choice === null ? NA_ERROR : (setting.returned[choice.index] ?? NA_ERROR);
}

// FUZZYLOOKUP(lookup_value, lookup_array, [return_array], [threshold], [method], [match_case]): several
// lookup values answer one each, in their shape.
const fuzzyLookupHandler: FunctionHandler = (args, context) => {
  const values: CellArray = cellGrid(args, context, 0);
  const setting = lookupSetting(args, context);
  if (isSpreadsheetErrorValue(setting)) return setting;
  const answers = values.map((row) => row.map((value) => lookedUp(value, setting)));
  return answers.length === 1 && answers[0]?.length === 1 ? (answers[0][0] ?? NA_ERROR) : answers;
};

[
  {
    name: "FUZZYSCORE",
    handler: fuzzyScoreHandler,
    minArgs: 2,
    maxArgs: 4,
    category: "Text",
    description:
      'How alike two texts are, from 0 to 1, by "levenshtein" (default: 1 - edit distance / the longer length) or "jaro-winkler", as rapidfuzz scores them; case is ignored unless match_case is TRUE; compares Unicode characters (not an Excel function)',
    examples: ['FUZZYSCORE("Jon Smith", "john smith")', 'FUZZYSCORE(A2:A100, "Acme Corp", "jaro-winkler")'],
  },
  {
    name: "FUZZYLOOKUP",
    handler: fuzzyLookupHandler,
    minArgs: 2,
    maxArgs: 6,
    category: "Lookup & Reference",
    spills: true,
    description:
      "Looks up the nearest text: the return_array cell beside the lookup_array text most like the lookup value by FUZZYSCORE, the first of equals, #N/A when none scores the threshold (0.8 when left out); several lookup values spill one answer each (not an Excel function)",
    examples: ["FUZZYLOOKUP(A2, Vendors!A2:A500)", 'FUZZYLOOKUP(A2:A100, Vendors!A2:A500, Vendors!B2:B500, 0.85, "jaro-winkler")'],
  },
].forEach((definition) => functionRegistry.register(definition));
