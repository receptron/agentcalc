// NGRAMS and TFIDF against scikit-learn 1.10.0's CountVectorizer and TfidfVectorizer
// (tests/tools/generate_text_vectorize_reference.py writes the fixtures), their argument rules, and generated
// properties: counts add up to the terms, and every TF-IDF row has unit length.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { CellValue } from "../../src/engine/types.ts";
import { ENGLISH_STOP_WORDS } from "../../src/engine/functions/english-stop-words.ts";
import { compiledPattern } from "../../src/engine/functions/regex-math.ts";
import {
  analysedTerms,
  codePointOrder,
  countMatrix,
  DEFAULT_TOKEN_PATTERN,
  groupCount,
  rankedTermCounts,
  tfidfWeights,
  topTerms,
  weightRow,
  type Analysis,
  type CountMatrix,
} from "../../src/engine/functions/text-vectorize-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { exactSpill, field, firstCell } from "./latentSheet.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

// numpy's logarithm and scipy's summing order may differ from the engine's in the last bits of a weight.
const WEIGHT_TOLERANCE = 1e-15;
// Fixture corpora up to this many documents are also run through a sheet.
const SHEET_DOCUMENTS_LIMIT = 12;
// A case label shows its texts up to this many characters.
const LABEL_TEXT_LIMIT = 120;

type StopWords = null | "english" | string[];

interface VectorizeCase {
  texts: string[];
  n: number;
  top: number | null;
  stopWords: StopWords;
  pattern: string | null;
  empty: boolean;
  counts?: [string, number][];
  vocabulary?: string[];
  weights?: [number, number][][];
  topTerms?: string[][] | null;
}

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((cell) => typeof cell === "string");
const isPair = <T>(value: unknown, isFirst: (first: unknown) => first is T): value is [T, number] =>
  Array.isArray(value) && value.length === 2 && isFirst(value[0]) && typeof value[1] === "number";
const isText = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => typeof value === "number";
const isOptional = (value: unknown, check: (inner: unknown) => boolean): boolean => value === undefined || value === null || check(value);
const isCounts = (value: unknown): boolean => Array.isArray(value) && value.every((pair) => isPair(pair, isText));
const isWeights = (value: unknown): boolean => Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((pair) => isPair(pair, isNumber)));
const isTopTerms = (value: unknown): boolean => Array.isArray(value) && value.every(isStrings);
const isStopWords = (value: unknown): value is StopWords => value === null || value === "english" || isStrings(value);

const isVectorizeCase = (value: unknown): value is VectorizeCase =>
  isObject(value) &&
  isStrings(field(value, "texts")) &&
  isNumber(field(value, "n")) &&
  isOptional(field(value, "top"), isNumber) &&
  isStopWords(field(value, "stopWords")) &&
  isOptional(field(value, "pattern"), isText) &&
  typeof field(value, "empty") === "boolean" &&
  isOptional(field(value, "counts"), isCounts) &&
  isOptional(field(value, "vocabulary"), isStrings) &&
  isOptional(field(value, "weights"), isWeights) &&
  isOptional(field(value, "topTerms"), isTopTerms);

const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/text-vectorize-reference.json", import.meta.url), "utf8"));
const fixtureField = (name: string): unknown => (isObject(fixture) ? field(fixture, name) : undefined);
const CASES = ((): VectorizeCase[] => {
  const cases = fixtureField("cases");
  assert.ok(Array.isArray(cases) && cases.length > 0 && cases.every(isVectorizeCase), "text-vectorize-reference.json holds cases");
  return cases.filter(isVectorizeCase);
})();

function analysisOf({ n, stopWords, pattern }: VectorizeCase): Analysis {
  const words = stopWords === "english" ? ENGLISH_STOP_WORDS : new Set(stopWords ?? []);
  if (pattern === null) return { pattern: DEFAULT_TOKEN_PATTERN, grouped: false, stopWords: words, n };
  const compiled = compiledPattern(pattern, false);
  assert.ok(compiled, pattern);
  return { pattern: compiled, grouped: groupCount(compiled) === 1, stopWords: words, n };
}

const caseLabel = ({ texts, n, top, stopWords, pattern }: VectorizeCase): string =>
  `${texts.length} texts, n ${n}, top ${top}, stop ${JSON.stringify(stopWords)}, pattern ${pattern}: ${JSON.stringify(texts).slice(0, LABEL_TEXT_LIMIT)}`;

/** The fixture's sparse weights as a dense row over the vocabulary. */
const denseRow = (pairs: readonly [number, number][], width: number): number[] => {
  const row = Array.from({ length: width }, () => 0);
  pairs.forEach(([column, weight]) => {
    row[column] = weight;
  });
  return row;
};

function expectWeights(actual: readonly (readonly CellValue[])[], expected: readonly [number, number][][], width: number, label: string): void {
  assert.equal(actual.length, expected.length, `${label}: rows`);
  expected.forEach((pairs, at) =>
    denseRow(pairs, width).forEach((weight, column) => {
      const cell = actual[at]?.[column];
      assert.ok(typeof cell === "number" && Math.abs(cell - weight) <= WEIGHT_TOLERANCE, `${label} [${at}][${column}]: ${cell} vs ${weight}`);
    }),
  );
}

function checkRuleCase(vectorizeCase: VectorizeCase): void {
  const label = caseLabel(vectorizeCase);
  const matrix = countMatrix(vectorizeCase.texts, analysisOf(vectorizeCase));
  if (vectorizeCase.empty) return assert.ok(isSpreadsheetErrorValue(matrix) && matrix.code === "#CALC!", label);
  assert.ok(!isSpreadsheetErrorValue(matrix), label);
  assert.deepEqual(rankedTermCounts(matrix).slice(0, vectorizeCase.top ?? undefined), vectorizeCase.counts, label);
  assert.deepEqual(matrix.vocabulary, vectorizeCase.vocabulary, label);
  checkRuleWeights(matrix, vectorizeCase, label);
}

function checkRuleWeights(matrix: CountMatrix, { weights: expected, top, topTerms: tops }: VectorizeCase, label: string): void {
  const weights = tfidfWeights(matrix);
  const rows = weights.map((row) => weightRow(row, matrix.vocabulary));
  expectWeights(rows, expected ?? [], matrix.vocabulary.length, label);
  if (top !== null)
    assert.deepEqual(
      weights.map((row) => topTerms(row, top)),
      tops,
      label,
    );
}

describe("NGRAMS and TFIDF match scikit-learn 1.10.0 through the rule", () => {
  it("every fixture corpus: counts, vocabulary, weights and top terms", () => CASES.forEach(checkRuleCase));

  it("holds scikit-learn's English stop words, all 318", () => {
    assert.deepEqual([...ENGLISH_STOP_WORDS], fixtureField("englishStopWords"));
  });
});

const quoted = (text: string): string => `"${text.replaceAll('"', '""')}"`;
const stopWordsText = (stopWords: StopWords): string => {
  if (stopWords === null) return "";
  return stopWords === "english" ? "TRUE" : `{${stopWords.map(quoted).join(",")}}`;
};

function sheetFormula(name: string, { texts, n, top, stopWords, pattern }: VectorizeCase): string {
  const settings = [`${n}`, top === null ? "" : `${top}`, stopWordsText(stopWords), pattern === null ? "" : quoted(pattern)];
  return `=${name}(S!A1:A${texts.length}, ${settings.join(", ")})`;
}

const sheetRows = ({ texts }: VectorizeCase): string[][] => texts.map((text) => [text]);

/** The answer's block, after checking its size with ROWS and COLUMNS: a spilled block reads a cell the
 *  answer lacks as blank, so the block alone cannot tell a blank-padded answer from a short one. */
function sizedSpill(formula: string, rows: SheetRows, height: number, width: number): CellValue[][] {
  const inner = formula.slice(1);
  assert.deepEqual([firstCell(`=ROWS(${inner})`, rows), firstCell(`=COLUMNS(${inner})`, rows)], [height, width], `${formula} is ${height} × ${width}`);
  return exactSpill(formula, rows, height, width);
}

function checkSheetCase(vectorizeCase: VectorizeCase): void {
  const label = caseLabel(vectorizeCase);
  const rows = sheetRows(vectorizeCase);
  if (vectorizeCase.empty) {
    assert.equal(firstCell(sheetFormula("NGRAMS", vectorizeCase), rows), "#CALC!", label);
    return assert.equal(firstCell(sheetFormula("TFIDF", vectorizeCase), rows), "#CALC!", label);
  }
  const counts = vectorizeCase.counts ?? [];
  assert.deepEqual(sizedSpill(sheetFormula("NGRAMS", vectorizeCase), rows, counts.length, 2), counts, `NGRAMS ${label}`);
  checkSheetTfidf(vectorizeCase, rows, label);
}

function checkSheetTfidf(vectorizeCase: VectorizeCase, rows: SheetRows, label: string): void {
  const vocabulary = vectorizeCase.vocabulary ?? [];
  const { top, topTerms: tops } = vectorizeCase;
  const tfidf = sizedSpill(sheetFormula("TFIDF", vectorizeCase), rows, top === null ? rows.length + 1 : rows.length, top ?? vocabulary.length);
  if (top !== null) return assert.deepEqual(tfidf, tops, `TFIDF ${label}`);
  assert.deepEqual(tfidf[0], vocabulary, `TFIDF ${label}`);
  expectWeights(tfidf.slice(1), vectorizeCase.weights ?? [], vocabulary.length, `TFIDF ${label}`);
}

describe("NGRAMS and TFIDF match scikit-learn 1.10.0 through a sheet", () => {
  it("the smaller fixture corpora", () => CASES.filter(({ texts }) => texts.length <= SHEET_DOCUMENTS_LIMIT).forEach(checkSheetCase));
});

describe("Python's string order", () => {
  it("sorts by code point, a character past U+FFFF after U+FFFD", () => {
    assert.deepEqual(["\u{1D49C}", "�", "b", "ab", "a"].sort(codePointOrder), ["a", "ab", "b", "�", "\u{1D49C}"]);
  });
});

type SheetRows = string[][];
const corpus: SheetRows = [["Data data report"], ["The report, the data"], [""]];

/** Each refusal in the order the docs give it. */
const ERROR_CASES: readonly (readonly [string, SheetRows, string])[] = [
  ["=NGRAMS(S!A1:A2, 1/0)", [["ok go"], ["=NA()"]], "#N/A"],
  // Row by row: B1's error comes before A2's.
  [
    "=NGRAMS(S!A1:B2)",
    [
      ["ok", "=NA()"],
      ["=1/0", "go"],
    ],
    "#N/A",
  ],
  ["=NGRAMS(S!A1:A3, 1/0, NA())", corpus, "#DIV/0!"],
  ["=TFIDF(S!A1:A3, 1, NA(), 1/0)", corpus, "#N/A"],
  // Text that is no number, as Excel reads a number argument, before the count checks.
  ['=NGRAMS(S!A1:A3, "bad", 0)', corpus, "#VALUE!"],
  ['=TFIDF(S!A1:A3, 0, "bad")', corpus, "#VALUE!"],
  ['=NGRAMS(S!A1:A3, 1, 2, S!B1:B2, "(")', corpus.map((row, at) => [...row, ["x", "=NA()", ""][at] ?? ""]), "#N/A"],
  ['=NGRAMS(S!A1:A3, 0, 2, , "(")', corpus, "#VALUE!"],
  // An error as token_pattern is the answer, after stop_words' error and before the count checks.
  ['=NGRAMS("ok", 0, , , NA())', [], "#N/A"],
  ['=TFIDF("ok", 1, , 1/0, NA())', [], "#DIV/0!"],
  ['=TFIDF(S!A1:A3, 1, , , "(a)(b)")', corpus, "#VALUE!"],
  ...["0", "1.5", "-1", "1, 0", "1, 2.5"].map((spec): [string, SheetRows, string] => [`=NGRAMS(S!A1:A3, ${spec})`, corpus, "#NUM!"]),
  ...["0", "1, 0"].map((spec): [string, SheetRows, string] => [`=TFIDF(S!A1:A3, ${spec})`, corpus, "#NUM!"]),
  // Top terms past the sheet's columns before the empty vocabulary.
  ['=TFIDF("a", 1, 16385)', [], "#NUM!"],
  ["=NGRAMS(S!A1:A3, 5)", corpus, "#CALC!"],
  ["=TFIDF(S!A1:A3, 1, , TRUE)", [["the of"], ["a"], [""]], "#CALC!"],
  // One document of 16,385 distinct characters (CJK from U+4E00), one token each: past the columns only.
  ['=TFIDF(CONCAT(UNICHAR(SEQUENCE(16385, 1, 19968))), 1, , , ".")', [], "#NUM!"],
  // The widest table that fits: its last term is the last character, U+4E00 + 16383.
  ['=INDEX(TFIDF(CONCAT(UNICHAR(SEQUENCE(16384, 1, 19968))), 1, , , "."), 1, 16384)', [], "\u8DFF"],
  // One term per document: a vocabulary one column wider than a sheet, while NGRAMS' rows still fit.
  ['=TFIDF(SEQUENCE(16385), 1, , , "\\d+")', [], "#NUM!"],
  ['=INDEX(NGRAMS(SEQUENCE(16385), 1, , , "\\d+"), 16385, 1)', [], "9999"],
  // Past the cell limit alone: 1,025 × 1,024 with the header; and documents × top before the empty vocabulary.
  ['=TFIDF(SEQUENCE(1024), 1, , , "\\d+")', [], "#NUM!"],
  ["=TFIDF(SEQUENCE(65), 2, 16384)", [], "#NUM!"],
  // NGRAMS past the cell limit: 524,289 terms in two columns.
  ['=NGRAMS(SEQUENCE(524289), 1, , , "\\d+")', [], "#NUM!"],
];

describe("NGRAMS' and TFIDF's argument errors", () => {
  it("answers each refusal as the docs order them", () => {
    ERROR_CASES.forEach(([formula, rows, expected]) => assert.equal(firstCell(formula, rows), expected, formula));
  });
});

/** Each formula over its sheet, and the whole answer it spills. */
const READING_CASES: readonly (readonly [string, string, SheetRows, CellValue[][]])[] = [
  [
    "a number is its text",
    "=NGRAMS(S!A1:A3)",
    [["2024 sales"], ["2024"], [""]],
    [
      ["2024", 2],
      ["sales", 1],
    ],
  ],
  [
    "a blank cell is an empty document, padded with blanks",
    "=TFIDF(S!A1:A2, 1, 3)",
    [["sales"], [""]],
    [
      ["sales", "", ""],
      ["", "", ""],
    ],
  ],
  [
    "a pattern's one group is the token",
    '=NGRAMS("a1 b22 a3", 1, , , "([a-z])\\d+")',
    [],
    [
      ["a", 2],
      ["b", 1],
    ],
  ],
  ["the default pattern leaves Japanese as one token", '=NGRAMS("日本語のテキスト")', [], [["日本語のテキスト", 1]]],
  [
    "a pattern splits Japanese",
    '=NGRAMS("日本語", 1, , , "\\p{Script=Han}")',
    [],
    [
      ["日", 1],
      ["本", 1],
      ["語", 1],
    ],
  ],
  [
    "custom stop words compare as written",
    '=NGRAMS(S!A1:A3, 1, , {"Report","the"})',
    corpus,
    [
      ["data", 3],
      ["report", 2],
    ],
  ],
  [
    "a logical in a range is a word, not the switch",
    '=NGRAMS("the cat", 1, , S!A1:A1)',
    [["=TRUE()"]],
    [
      ["cat", 1],
      ["the", 1],
    ],
  ],
  ...["LET(x, TRUE, x)", 'IF(FALSE, {"unused"}, TRUE)', "{TRUE}"].map((switchOn): [string, string, SheetRows, CellValue[][]] => [
    `a computed TRUE is the switch: ${switchOn}`,
    `=NGRAMS("the cat", 1, , ${switchOn})`,
    [],
    [["cat", 1]],
  ]),
  ["an empty document holds the empty term a pattern matching empty text yields", '=TFIDF("", 1, , , "^")', [], [[""], [1]]],
  [
    "a two-column range is read row by row",
    "=TFIDF(S!A1:B2, 1, 1)",
    [
      ["alpha", "beta"],
      ["gamma", "delta"],
    ],
    [["alpha"], ["beta"], ["gamma"], ["delta"]],
  ],
  [
    "a fraction or numeral is a word character, lowercased",
    '=NGRAMS("x½ xⅫ")',
    [],
    [
      ["x½", 1],
      ["xⅻ", 1],
    ],
  ],
  ["a TRUE beside other words is a word", '=NGRAMS("the cat", 1, , {TRUE,"cat"})', [], [["the", 1]]],
  ["a computed blank is no stop word", '=NGRAMS("b", 1, , EXPAND("x", 2, 1, ), "(a)|b")', [], [["", 1]]],
  // A blank cell and an empty text read alike, so an empty text is no stop word either (scikit-learn takes [""] as one).
  [
    "an empty text is no stop word",
    '=NGRAMS("ab", 1, , {""}, "(a)|b")',
    [],
    [
      ["", 1],
      ["a", 1],
    ],
  ],
  // JavaScript's matching, as the docs say: ASCII \w, one character on after an empty match, the last repeat's group.
  ["\\w is ASCII: an accent ends the word and Japanese is no word", '=NGRAMS("café 東京", 1, , , "\\w+")', [], [["caf", 1]]],
  ["with (?i) a letter folding to ASCII is a word character", '=NGRAMS("ſ é", 1, , , "(?i)\\w+")', [], [["ſ", 1]]],
  // Python would also take １２３, and would find no boundary between é and 1.
  [
    "\\d and \\b are ASCII",
    '=NGRAMS("１２３ 456 é1", 1, , , "\\b\\d+")',
    [],
    [
      ["1", 1],
      ["456", 1],
    ],
  ],
  ["after an empty match the next starts one on", '=NGRAMS("a", 1, , , "^|a")', [], [["", 1]]],
  ["a repeated group keeps the last repeat's capture", '=NGRAMS("ab", 1, , , "(?:(a)|b){2}")', [], [["", 1]]],
];

describe("NGRAMS' and TFIDF's reading of their arguments", () => {
  READING_CASES.forEach(([title, formula, rows, expected]) => {
    it(title, () => {
      assert.deepEqual(sizedSpill(formula, rows, expected.length, expected[0]?.length ?? 0), expected);
    });
  });
});

// ------------------------------------------------------------------ generated properties

// A seed drawn from the clock, when none is given, is below this.
const SEED_RANGE = 1_000_000;
const baseSeed = Number(process.env["TEXT_SEED"] ?? Date.now() % SEED_RANGE);
const TRIALS = 200;
const MOST_TEXTS = 8;
const MOST_WORDS = 12;
const MOST_N = 3;
// A unit-length row's squares sum to 1 within a few epsilons.
const UNIT_TOLERANCE = 1e-12;
const WORD_POOL = ["alpha", "beta", "Beta", "gamma", "the", "of", "a", "x1", "ünï", "日本", "ok!", "data_set", "42"];

const generatedTexts = (random: Random): string[] =>
  Array.from({ length: 1 + Math.floor(random() * MOST_TEXTS) }, () =>
    Array.from({ length: Math.floor(random() * MOST_WORDS) }, () => pick(random, WORD_POOL)).join(" "),
  );

function checkCountsAddUp(random: Random): void {
  const texts = generatedTexts(random);
  const analysis: Analysis = {
    pattern: DEFAULT_TOKEN_PATTERN,
    grouped: false,
    stopWords: random() < 1 / 2 ? ENGLISH_STOP_WORDS : new Set(),
    n: 1 + Math.floor(random() * MOST_N),
  };
  const matrix = countMatrix(texts, analysis);
  const terms = texts.flatMap((text) => analysedTerms(text, analysis));
  const label = `${JSON.stringify(texts)} n ${analysis.n}`;
  if (isSpreadsheetErrorValue(matrix)) return assert.equal(terms.length, 0, label);
  assert.equal(
    rankedTermCounts(matrix).reduce((sum, [, count]) => sum + count, 0),
    terms.length,
    label,
  );
  expectUnitRows(matrix, label);
}

function expectUnitRows(matrix: CountMatrix, label: string): void {
  tfidfWeights(matrix).forEach((row, at) => {
    const squares = [...row.values()].reduce((sum, weight) => sum + weight * weight, 0);
    const expected = (matrix.counts[at]?.size ?? 0) === 0 ? 0 : 1;
    assert.ok(Math.abs(squares - expected) <= UNIT_TOLERANCE, `${label}: row ${at} has squares ${squares}`);
  });
}

describe(`generated texts (seed ${baseSeed}; rerun with TEXT_SEED=${baseSeed})`, () => {
  it("the counts add up to the terms, and each TF-IDF row is of unit length or all 0", () => forTrials(baseSeed, TRIALS, checkCountsAddUp));
});
