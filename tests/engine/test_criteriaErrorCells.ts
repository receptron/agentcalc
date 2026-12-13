// An error cell equals no text or number, so a criteria or a wildcard lookup matches it only through an
// inequality (`"<>*"` counts it, `"*"` and `"#N*"` skip it); a criteria naming the error is read apart
// (criteriaValue.ts). Rerun the generated cases with CRITERIA_ERROR_CELLS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseCriteria } from "../../src/engine/criteriaMatching.ts";
import { valueCriteria } from "../../src/engine/criteriaValue.ts";
import { CRITERIA_OPERATOR } from "../../src/engine/criteriaBlank.ts";
import { SpreadsheetEngine, errorCodeOf, type CellValue } from "../../src/engine/index.ts";
import { spreadsheetError, type SpreadsheetErrorCode } from "../../src/engine/spreadsheet-errors.ts";
import { criteriaText, storedCell } from "./criteriaGenerator.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

type Written = string | number | boolean;

/** The answers of `formulas`, written in column D beside the columns `columns` (A, B, …). */
function answersBeside(columns: readonly (readonly Written[])[], formulas: readonly string[]): (CellValue | string)[] {
  const rows = Math.max(formulas.length, ...columns.map((column) => column.length), 1);
  const data = Array.from({ length: rows }, (_, row) => [...[0, 1, 2].map((col) => ({ v: columns[col]?.[row] ?? "" })), { v: formulas[row] ?? "" }]);
  const calculated = new SpreadsheetEngine().calculate({ name: "S", data }).data;
  return formulas.map((_, row) => {
    const answer = calculated[row]?.[3] ?? "";
    return errorCodeOf(answer) ?? answer;
  });
}

const CELLS: Written[] = ["=NA()", 5, "x", "=1/0", "#N/A", "xy"];
const NUMBERS: Written[] = [1, 2, 3, 4, 5, 6];

describe("an error cell under a text pattern", () => {
  const cases: [string, CellValue | string][] = [
    ['=MATCH("*",A1:A6,0)', 3],
    ['=MATCH("#N*",A1:A6,0)', 5],
    ['=XMATCH("?*",A1:A6,2)', 3],
    ['=COUNTIF(A1:A6,"*")', 3],
    ['=COUNTIF(A1:A6,"<>*")', 3],
    ['=COUNTIF(A1:A6,"#*")', 1],
    ['=COUNTIF(A1:A6,"#N/A")', 1],
    ['=COUNTIF(A1:A6,"<>x")', 5],
    ['=SUMIF(A1:A6,"*",B1:B6)', 14],
    ['=COUNTIFS(A1:A6,"x*",B1:B6,">2")', 2],
    ['=VLOOKUP("*",A1:A6,1,FALSE)', "x"],
    ['=XLOOKUP("*",A1:A6,B1:B6,"none",2)', 3],
    ['=HLOOKUP("?*",TRANSPOSE(A1:A6),1,FALSE)', "x"],
  ];
  const answers = answersBeside(
    [CELLS, NUMBERS],
    cases.map(([formula]) => formula),
  );
  cases.forEach(([formula, expected], at) => {
    it(formula, () => assert.equal(answers[at], expected));
  });
});

const DATABASE: Written[] = ["k", "=NA()", "#N/A text", "=1/0", "x"];
const VALUES: Written[] = ["v", 10, 20, 30, 40];

/** DSUM over A1:B5 with the criteria `criterion` under the label k in C1:C2. */
const databaseSum = (criterion: Written): CellValue | string => {
  const [answer] = answersBeside([DATABASE, VALUES, ["k", criterion]], ['=DSUM(A1:B5,"v",C1:C2)']);
  return answer ?? "";
};

describe("a database criteria over error cells", () => {
  it("reads a criteria naming an error as COUNTIF does: the cells holding it, or every other cell", () => {
    assert.equal(databaseSum('="#N/A"'), 10);
    assert.equal(databaseSum('="=#N/A"'), 10);
    assert.equal(databaseSum("<>#N/A"), 90);
    assert.equal(databaseSum('="#div/0!"'), 30);
  });

  it("begins no error cell with plain text, while an inequality lets one through", () => {
    assert.equal(databaseSum("#"), 20);
    assert.equal(databaseSum("<>x"), 60);
    assert.equal(databaseSum("*"), 60);
  });
});

const ERRORS: SpreadsheetErrorCode[] = ["#N/A", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#NULL!"];
const ERROR_FORMULAS = ["=NA()", "=1/0", "=SQRT(-1)", '="a"+1'];
const PATTERNS = ["*", "?*", "#*", "#N*", "*A", "*!", "<>*", "<>#*", "~*", "=*", "!=*", "x*", "<>x*"];

const SEED = Number(process.env["CRITERIA_ERROR_CELLS_SEED"] ?? Date.now() % 1_000_000);
const CRITERIA_RUNS = 3000;
const SHEETS = 25;
const MAX_CELLS = 10;
const ERROR_SHARE = 0.3;

/** Whether a criteria is an inequality as parseCriteria reads it: a bare `<>`, or `<>`/`!=` before an operand. */
const isInequality = (criteria: string): boolean => criteria === "<>" || ["<>", "!="].includes(CRITERIA_OPERATOR.exec(criteria)?.[1] ?? "");

const generatedCriteria = (random: Random): string => (random() < ERROR_SHARE ? pick(random, PATTERNS) : criteriaText(random));

/** A generated criteria the text matcher reads: one naming a logical or an error value is read apart (criteriaValue.ts). */
const textCriteria = (random: Random): string => {
  const criteria = generatedCriteria(random);
  return valueCriteria(criteria) === null ? criteria : textCriteria(random);
};

describe(`parseCriteria over error cells (seed ${SEED})`, () => {
  it("matches an error exactly when the criteria is an inequality", () => {
    const random = seededRandom(SEED);
    Array.from({ length: CRITERIA_RUNS }, () => generatedCriteria(random)).forEach((criteria) => {
      const error = spreadsheetError(pick(random, ERRORS));
      assert.equal(parseCriteria(criteria)(error), isInequality(criteria), `${criteria} over ${error.code}`);
    });
  });
});

/** A column of stored texts and numbers with error formulas among them. */
const generatedColumn = (random: Random): Written[] =>
  Array.from({ length: 1 + Math.floor(random() * MAX_CELLS) }, () => (random() < ERROR_SHARE ? pick(random, ERROR_FORMULAS) : storedCell(random)));

const isErrorFormula = (cell: Written): boolean => typeof cell === "string" && ERROR_FORMULAS.includes(cell);

const quoted = (text: string): string => `"${text.replaceAll('"', '""')}"`;

/** COUNTIF and a wildcard MATCH over a column with errors, and over its other cells alone (none left counts nothing). */
function errorFreeCheck(column: Written[], criteria: string, pattern: string): void {
  const others = column.filter((cell) => !isErrorFormula(cell));
  const [a, b] = [`A1:A${column.length}`, `B1:B${Math.max(others.length, 1)}`];
  const formulas = [
    `=COUNTIF(${a},${quoted(criteria)})`,
    `=COUNTIF(${b},${quoted(criteria)})`,
    `=MATCH(${quoted(pattern)},${a},0)`,
    `=MATCH(${quoted(pattern)},${b},0)`,
  ];
  const [withErrors, without, matched, matchedWithout] = answersBeside([column, others], formulas);
  const counted = others.length === 0 ? 0 : Number(without);
  const errorCount = column.length - others.length;
  assert.equal(withErrors, counted + (isInequality(criteria) ? errorCount : 0), `COUNTIF ${criteria} over ${JSON.stringify(column)}`);
  const otherPlaces = column.flatMap((cell, at) => (isErrorFormula(cell) ? [] : [at + 1]));
  const expectedPlace = typeof matchedWithout === "number" && others.length > 0 ? otherPlaces[matchedWithout - 1] : "#N/A";
  assert.equal(matched, expectedPlace, `MATCH ${pattern} over ${JSON.stringify(column)}`);
}

describe(`COUNTIF and wildcard MATCH over columns with error cells (seed ${SEED})`, () => {
  it("count and find as over the column's other cells, errors added only for an inequality", () => {
    const random = seededRandom(SEED);
    Array.from({ length: SHEETS }, () => generatedColumn(random)).forEach((column) => {
      errorFreeCheck(column, textCriteria(random), pick(random, ["*", "?*", "#*", "*a*", "x?", "#N*"]));
    });
  });
});
