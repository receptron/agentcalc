// What docs/functions.md, the model guidance and the bundled samples say a formula can
// call must be exactly what the engine registers: a documented name the engine
// lacks evaluates to #NAME?, and a registered one the page omits is invisible.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isRegisteredFunction, registeredFunctionsByCategory } from "../../src/core/functionList.ts";
import { SYSTEM_PROMPT, TOOL_DEFINITION } from "../../src/core/definition.ts";
import { samples } from "../../src/core/samples.ts";
import { FUNCTION_NAME_SOURCE } from "../../src/engine/functionName.ts";
import { isSpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const FUNCTIONS_DOC_PATH = path.join(import.meta.dirname, "../../docs/functions.md");
// The engine upper-cases a name before looking it up, so match any case. The
// whole text is scanned rather than just the formulas in it, so a prose word
// written directly before "(" fails the check too — deliberately, as a false
// alarm is cheaper than a missed call.
const FUNCTION_CALL = new RegExp(`\\b(${FUNCTION_NAME_SOURCE})\\(`, "gi");

/** `### Category` → the backticked names under it, within the page's "Supported Functions" section. */
const documentedFunctionsByCategory = (page: string): Map<string, string[]> => {
  const start = page.indexOf("## Supported Functions\n");
  assert.notEqual(start, -1, "docs/functions.md has a Supported Functions section");
  const end = page.indexOf("\n## ", start + 1);
  const section = page.slice(start, end === -1 ? undefined : end);
  const entries = section
    .split("\n### ")
    .slice(1)
    .map((block): [string, string[]] => {
      const [heading = "", ...lines] = block.split("\n");
      return [heading.trim(), [...lines.join("\n").matchAll(new RegExp(`\`(${FUNCTION_NAME_SOURCE})\``, "gi"))].map((match) => match[1] ?? "").toSorted()];
    });
  const headings = entries.map(([heading]) => heading);
  assert.deepEqual(headings, [...new Set(headings)], "each category appears once");
  return new Map(entries);
};

const functionsIn = (formula: string): string[] => [...formula.matchAll(FUNCTION_CALL)].map((match) => match[1] ?? "");

/** Every string value starting with "=" anywhere inside `value`. */
const formulasIn = (value: unknown): string[] => {
  if (typeof value === "string") return value.startsWith("=") ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(formulasIn);
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(formulasIn);
  return [];
};

// Upper case only, so a prose word in the list ("etc.") is not taken for a name.
const LISTED_NAME = new RegExp(`^(?:${FUNCTION_NAME_SOURCE})$`);

// Google Sheets functions an agent writes from Sheets habit.
const SHEETS_HABIT_FUNCTIONS = `SPLIT JOIN REGEXMATCH FLATTEN SORTN ARRAY_CONSTRAIN COUNTUNIQUE COUNTUNIQUEIFS
  ISBETWEEN AVERAGE.WEIGHTED MARGINOFERROR ISDATE ISEMAIL ISURL EPOCHTODATE TO_DATE TO_PERCENT TO_DOLLARS TO_PURE_NUMBER TO_TEXT
  ADD MINUS MULTIPLY DIVIDE EQ NE GT GTE LT LTE UMINUS UPLUS UNARY_PERCENT IMLOG IMTANH IMCOTH`.split(/\s+/);

// pandas-style analysis functions an agent reaches for to look at or clean data in one formula.
const ANALYSIS_FUNCTIONS = `DESCRIBE VALUECOUNTS CORRMATRIX COVMATRIX GROUPBY PIVOTBY CUMSUM CUMPROD CUMMAX CUMMIN FILLNA INTERPOLATE DIFF
  PCTCHANGE ROLLING RESAMPLE ROLLING2 EXPANDING SHIFT RANKS EMA ZSCORE OUTLIERS AUTOCORREL PACF CCF ADFULLER DECOMPOSE CUMCOUNT
  INTERP SPLINE CUT QCUT DUMMIES DROPNA DUPLICATED DROPDUPLICATES EXPLODE FUZZYSCORE FUZZYLOOKUP`.split(/\s+/);

// Weighted statistics an agent reaches for over survey weights and pre-aggregated counts.
const WEIGHTED_FUNCTIONS = ["AVERAGE.WEIGHTED", "MEDIAN.WEIGHTED", "PERCENTILE.WEIGHTED", "STDEV.WEIGHTED"];

// Numerical functions an agent reaches for to integrate, differentiate or transform sampled points, as numpy.
const NUMERICAL_FUNCTIONS = ["TRAPEZOID", "GRADIENT", "FFT", "IFFT", "PERIODOGRAM"];

// Linear algebra functions an agent reaches for to solve and decompose matrices, as numpy.linalg.
const LINEAR_ALGEBRA_FUNCTIONS = ["MSOLVE", "MEIGEN", "MSVD", "MCHOLESKY", "MRANK", "MTRACE", "MNORM"];

// Timestamp functions an agent reaches for to read log and API times in the user's zone.
const TIMESTAMP_FUNCTIONS = ["ISO.TODATE", "TZ.CONVERT"];

// Significance functions an agent reaches for to say whether a finding could be chance.
const SIGNIFICANCE_FUNCTIONS = [
  "CORREL.TEST",
  "OLS",
  "OLS.RESID",
  "VIF",
  "TTEST.1SAMP",
  "KRUSKAL.TEST",
  "LEVENE.TEST",
  "BARTLETT.TEST",
  "FISHER.TEST",
  "TUKEY.HSD",
  "LOGIT",
  "LOGIT.PREDICT",
  "CHISQ.CONTINGENCY",
  "CRAMERS.V",
  "PROPORTIONS.ZTEST",
  "MCNEMAR.TEST",
  "PADJUST",
  "COHEN.D",
  "HEDGES.G",
  "BOOTSTRAP.CI",
];

// A header row over three columns of numbers, as large as the examples' ranges.
const EXAMPLE_ROWS = 100;
const EXAMPLE_SPREAD = 50;
const EXAMPLE_TABLE = [
  ["a", "b", "c"],
  ...Array.from({ length: EXAMPLE_ROWS - 1 }, (_, row) => [row, (row * 7) % EXAMPLE_SPREAD, (row * row) % EXAMPLE_SPREAD]),
];

// The sheet fields where the model defines its own functions and names, whose examples call no built-in.
const DEFINING_FIELDS = ["functions", "names"];

/** The guidance's example calls of the named functions, "=NAME(…)", a call inside them included. */
const examplesCalling = (names: string[], text: string): string[] =>
  [...text.matchAll(new RegExp(`=(${FUNCTION_NAME_SOURCE})\\((?:[^()]|\\([^()]*\\))*\\)`, "g"))]
    .filter((match) => names.includes(match[1] ?? ""))
    .map((match) => match[0]);

/** The names in prose lists such as "functions (SUM, AVERAGE, IF, etc.)", which are not written as calls. */
const listedFunctions = (text: string): string[] =>
  [...text.matchAll(/functions \(([^)]*)\)/g)]
    .flatMap((match) => (match[1] ?? "").split(",").map((item) => item.trim()))
    .filter((item) => LISTED_NAME.test(item));

/** Each name is listed in the guidance, and each example call of one answers a value over a table, not an error. */
const assertListedAndAnswering = (names: string[]): void => {
  const listed = new Set(listedFunctions(SYSTEM_PROMPT));
  assert.deepEqual(
    names.filter((name) => !listed.has(name)),
    [],
  );
  const examples = examplesCalling(names, SYSTEM_PROMPT);
  assert.ok(examples.length > 0, "the guidance has example calls");
  examples.forEach((formula) => {
    const answer = spilledBeside(formula, EXAMPLE_TABLE).flat();
    assert.ok(answer.length > 0 && !answer.some(isSpreadsheetError), `${formula}: ${JSON.stringify(answer.slice(0, 3))}`);
  });
};

describe("documented functions match the registry", () => {
  it("docs/functions.md lists every registered function under its category, and nothing else", () => {
    // A Windows checkout gives the page CRLF line endings.
    const documented = documentedFunctionsByCategory(fs.readFileSync(FUNCTIONS_DOC_PATH, "utf8").replaceAll("\r\n", "\n"));
    assert.deepEqual(Object.fromEntries(documented), registeredFunctionsByCategory());
  });

  // The `functions` field (#114) and the `names` field are where the model DEFINES a workbook's own functions and
  // names: their examples call those (a named LAMBDA such as TAX), so neither is a built-in to look up.
  it("the model guidance only calls registered functions", () => {
    const guidance = `${SYSTEM_PROMPT}\n${JSON.stringify(TOOL_DEFINITION, (key, value: unknown) => (DEFINING_FIELDS.includes(key) ? undefined : value))}`;
    const called = [...functionsIn(guidance), ...listedFunctions(guidance)];
    assert.ok(listedFunctions(guidance).length > 0, "the guidance lists functions");
    assert.deepEqual(
      called.filter((name) => !isRegisteredFunction(name)),
      [],
    );
  });

  it("the model guidance names the Google Sheets functions an agent writes from habit", () => {
    const listed = new Set(listedFunctions(SYSTEM_PROMPT));
    assert.deepEqual(
      SHEETS_HABIT_FUNCTIONS.filter((name) => !listed.has(name)),
      [],
    );
  });

  it("the model guidance names the pandas-style analysis functions", () => {
    const listed = new Set(listedFunctions(SYSTEM_PROMPT));
    assert.deepEqual(
      ANALYSIS_FUNCTIONS.filter((name) => !listed.has(name)),
      [],
    );
  });

  it("each example call of an analysis function in the model guidance spills an answer over a table, not an error", () => {
    const examples = examplesCalling(ANALYSIS_FUNCTIONS, SYSTEM_PROMPT);
    assert.ok(examples.length > 0, "the guidance has example calls");
    examples.forEach((formula) => {
      const answer = spilledBeside(formula, EXAMPLE_TABLE).flat();
      assert.ok(answer.length > 1 && !answer.every(isSpreadsheetError), `${formula}: ${JSON.stringify(answer.slice(0, 3))}`);
    });
  });

  it("the model guidance names the significance functions, and each example answers a value over a table, not an error", () => {
    assertListedAndAnswering(SIGNIFICANCE_FUNCTIONS);
  });

  it("the model guidance names the weighted functions, and each example answers a value over a table, not an error", () => {
    assertListedAndAnswering(WEIGHTED_FUNCTIONS);
  });

  it("the model guidance names the numerical functions, and each example answers a value over a table, not an error", () => {
    assertListedAndAnswering(NUMERICAL_FUNCTIONS);
  });

  it("the model guidance names the linear algebra functions, and each example answers a value over a table, not an error", () => {
    assertListedAndAnswering(LINEAR_ALGEBRA_FUNCTIONS);
  });

  it("the model guidance names the timestamp functions, and each example answers a date-time, not an error", () => {
    const listed = new Set(listedFunctions(SYSTEM_PROMPT));
    assert.deepEqual(
      TIMESTAMP_FUNCTIONS.filter((name) => !listed.has(name)),
      [],
    );
    const examples = examplesCalling(TIMESTAMP_FUNCTIONS, SYSTEM_PROMPT);
    assert.ok(examples.length > 0, "the guidance has example calls");
    examples.forEach((formula) => {
      const [answer] = spilledBeside(formula, [["time"], ["2024-03-10T12:00:00Z"]]).flat();
      assert.ok(typeof answer === "string" && /^2024-03-10 \d\d:00:00$/.test(answer), `${formula}: ${JSON.stringify(answer)}`);
    });
  });

  it("the model guidance shows GROUPBY with several aggregations at once, each under its function's name", () => {
    const example = examplesCalling(ANALYSIS_FUNCTIONS, SYSTEM_PROMPT).find((formula) => formula.includes("HSTACK("));
    assert.ok(example, "an example with a vector of functions");
    assert.deepEqual(spilledBeside(example, EXAMPLE_TABLE)[0], ["", "SUM", "AVERAGE", "COUNT"]);
  });

  it("a listed name is read whole, with `_` and `.` parts, and a prose word is not one", () => {
    assert.deepEqual(listedFunctions("functions (ARRAY_CONSTRAIN, AVERAGE.WEIGHTED, T.DIST.2T, SUM, etc.)"), [
      "ARRAY_CONSTRAIN",
      "AVERAGE.WEIGHTED",
      "T.DIST.2T",
      "SUM",
    ]);
    assert.deepEqual(listedFunctions("functions (Sum, A_, .X, 1A)"), ["A_"]);
    assert.deepEqual(listedFunctions("functions ()"), []);
    assert.deepEqual(listedFunctions("no list here"), []);
  });

  it("the bundled samples only call registered functions", () => {
    const called = formulasIn(samples).flatMap(functionsIn);
    assert.ok(called.length > 0, "the samples contain formulas");
    assert.deepEqual(
      called.filter((name) => !isRegisteredFunction(name)),
      [],
    );
  });
});

describe("the fields that define a workbook's functions and names", () => {
  it("are in the tool definition, and only they were left out of the scan above, beside the tables field", () => {
    const sheetProperties = TOOL_DEFINITION.parameters?.properties["sheets"]?.items?.properties;
    assert.ok(sheetProperties !== undefined);
    DEFINING_FIELDS.forEach((field) => assert.ok(field in sheetProperties));
    assert.deepEqual(Object.keys(sheetProperties), [
      "name",
      "data",
      "csv",
      "json",
      "conditionalFormats",
      "filterViews",
      "activeFilterView",
      "slicers",
      "notes",
      "validations",
      "columns",
      "rows",
      "freeze",
      "hidden",
      "protection",
      "merges",
      "arrayFormulas",
      "functions",
      "names",
      "tables",
      "pivots",
      "iterativeCalculation",
      "dataTables",
      "scenarios",
    ]);
  });
});
