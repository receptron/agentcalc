/**
 * NGRAMS and TFIDF: not Excel or Google Sheets functions; scikit-learn's CountVectorizer and TfidfVectorizer
 * over a range of texts. The rules live in text-vectorize-math.ts.
 */

import { functionRegistry, toString, type FunctionContext, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { firstErrorCell } from "./completeRows";
import { ENGLISH_STOP_WORDS } from "./english-stop-words";
import { compiledPattern } from "./regex-math";
import { cellGridKeepingBlanks, isLeftOut, numberArg, optionalNumberArg, type Read } from "./table-args";
import { textArg } from "./text-characters";
import {
  countMatrix,
  DEFAULT_TOKEN_PATTERN,
  groupCount,
  isCount,
  rankedTermCounts,
  sheetSized,
  tfidfWeights,
  topTerms,
  weightRow,
  type Analysis,
} from "./text-vectorize-math";

const [TEXTS_AT, N_AT, TOP_AT, STOP_WORDS_AT, PATTERN_AT] = [0, 1, 2, 3, 4];
const NO_STOP_WORDS: ReadonlySet<string> = new Set();

/** Every cell of the texts as a document, row by row: a blank cell an empty one, a number or logical as
 *  its text; the first error cell is the answer. */
function textsArg(args: string[], context: FunctionContext): Read<string[]> {
  const cells = cellGridKeepingBlanks(args, context, TEXTS_AT);
  return firstErrorCell(cells) ?? cells.flat().map(toString);
}

/** The stop words: none when left out or FALSE, scikit-learn's English list for TRUE, or the words a value,
 *  range or array gives (blanks left out). A lone logical is the switch unless a cell reference gives it,
 *  where it is a word. */
function stopWordsArg(args: string[], context: FunctionContext): Read<ReadonlySet<string>> {
  if (isLeftOut(args, STOP_WORDS_AT)) return NO_STOP_WORDS;
  const cells = cellGridKeepingBlanks(args, context, STOP_WORDS_AT);
  const failed = firstErrorCell(cells);
  if (failed) return failed;
  const words = cells.flat();
  const [only] = words;
  const isSwitch = words.length === 1 && typeof only === "boolean" && !isSoleReference((args[STOP_WORDS_AT] ?? "").trim());
  if (isSwitch) return only ? ENGLISH_STOP_WORDS : NO_STOP_WORDS;
  return new Set(words.map(toString).filter((word) => word !== ""));
}

/** The token pattern: scikit-learn's default when left out, else a REGEX pattern with at most one group. */
function patternArg(args: string[], context: FunctionContext): Read<Pick<Analysis, "pattern" | "grouped">> {
  if (isLeftOut(args, PATTERN_AT)) return { pattern: DEFAULT_TOKEN_PATTERN, grouped: false };
  const source = textArg(args, context, PATTERN_AT);
  if (isSpreadsheetErrorValue(source)) return source;
  const pattern = compiledPattern(source, false);
  if (pattern === null || groupCount(pattern) > 1) return VALUE_ERROR;
  return { pattern, grouped: groupCount(pattern) === 1 };
}

interface Reading {
  texts: string[];
  analysis: Analysis;
  top: number | undefined;
}

/** The arguments in order, the first error among them; n and top whole numbers from 1, else #NUM!. */
function readingArgs(args: string[], context: FunctionContext): Read<Reading> {
  const texts = textsArg(args, context);
  if (isSpreadsheetErrorValue(texts)) return texts;
  const n = optionalNumberArg(args, context, N_AT, 1);
  if (isSpreadsheetErrorValue(n)) return n;
  const top = isLeftOut(args, TOP_AT) ? undefined : numberArg(args, context, TOP_AT);
  if (isSpreadsheetErrorValue(top)) return top;
  const stopWords = stopWordsArg(args, context);
  if (isSpreadsheetErrorValue(stopWords)) return stopWords;
  const pattern = patternArg(args, context);
  if (isSpreadsheetErrorValue(pattern)) return pattern;
  if (!isCount(n) || (top !== undefined && !isCount(top))) return NUM_ERROR;
  return { texts, top, analysis: { ...pattern, stopWords, n } };
}

// NGRAMS(texts, [n], [top], [stop_words], [token_pattern])
const ngramsHandler: FunctionHandler = (args, context) => {
  const reading = readingArgs(args, context);
  if (isSpreadsheetErrorValue(reading)) return reading;
  const matrix = countMatrix(reading.texts, reading.analysis);
  if (isSpreadsheetErrorValue(matrix)) return matrix;
  const ranked = rankedTermCounts(matrix).slice(0, reading.top);
  const fits = sheetSized(ranked.length, 2);
  return isSpreadsheetErrorValue(fits) ? fits : ranked;
};

// TFIDF(texts, [n], [top], [stop_words], [token_pattern])
const tfidfHandler: FunctionHandler = (args, context) => {
  const reading = readingArgs(args, context);
  if (isSpreadsheetErrorValue(reading)) return reading;
  const { top } = reading;
  const topFits = top === undefined ? true : sheetSized(reading.texts.length, top);
  if (isSpreadsheetErrorValue(topFits)) return topFits;
  const matrix = countMatrix(reading.texts, reading.analysis);
  if (isSpreadsheetErrorValue(matrix)) return matrix;
  const tableFits = top === undefined ? sheetSized(reading.texts.length + 1, matrix.vocabulary.length) : true;
  if (isSpreadsheetErrorValue(tableFits)) return tableFits;
  const weights = tfidfWeights(matrix);
  if (top !== undefined) return weights.map((row) => topTerms(row, top));
  return [matrix.vocabulary, ...weights.map((row) => weightRow(row, matrix.vocabulary))];
};

const SHARED_ARGUMENTS =
  "Each cell of texts is a document (a blank cell an empty one), lowercased and split into words of two or more letters, numbers (digits, fractions, numerals) or underscores as scikit-learn's default token pattern splits them, or by token_pattern (REGEX syntax); stop_words TRUE leaves out scikit-learn's English stop words, or give a range of words; n words per term (default 1)";

functionRegistry.register({
  name: "NGRAMS",
  handler: ngramsHandler,
  minArgs: 1,
  maxArgs: 5,
  description: `Each term of the texts beside its count over all of them, the most frequent first and a tie in alphabetical order, as scikit-learn's CountVectorizer counts them; top keeps the first top terms. ${SHARED_ARGUMENTS}; spills (not an Excel function)`,
  examples: ["NGRAMS(C2:C900, 2, 20)", "NGRAMS(C2:C900, 1, 50, TRUE)"],
  category: "Text",
  spills: true,
});

functionRegistry.register({
  name: "TFIDF",
  handler: tfidfHandler,
  minArgs: 1,
  maxArgs: 5,
  description: `The TF-IDF weights of the texts, as scikit-learn's TfidfVectorizer: a header row of every term in alphabetical order over a row of weights per document (smooth idf, each row scaled to unit length), or, given top, each document's top heaviest terms. ${SHARED_ARGUMENTS}; spills (not an Excel function)`,
  examples: ["TFIDF(C2:C900, 1, 5)", "TFIDF(C2:C100)"],
  category: "Text",
  spills: true,
});
