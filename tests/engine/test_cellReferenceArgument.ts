// An aggregate's argument read as a cell reference only when it is written as one: a range whose end is no
// reference (`IF(TRUE,5):Sheet2!B2`) is evaluated, so the range operator's value rule answers #VALUE! as it does
// without the sheet. Rerun the generated part with CELL_REFERENCE_ARGUMENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { errorCodeOf, type SheetData } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { isCellReferenceArgument } from "../../src/engine/cellReferenceArgument.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["CELL_REFERENCE_ARGUMENT_SEED"] ?? Date.now() % 100000);
const FORMULA_COUNT = 150;
const GRID_ROWS = 3;
const GRID_COLUMNS = 3;
const ROW_STEP = 10;
const SHEET2_OFFSET = 100;

describe("isCellReferenceArgument: references", () => {
  const references: readonly string[] = [
    "A1",
    "$A$1",
    "A1:B3",
    "$A1:B$3",
    "Sheet2!A1",
    "Sheet2!A1:B3",
    "'My Sheet'!B2",
    "'My Sheet'!A1:B2",
    "'a!b'!A1:B2",
    "'a:b'!A1:B2",
    "'It''s'!A1",
    "基準!A1:B2",
    "Sheet2!A1:Sheet2!B2",
    "A1:Sheet2!B2",
    "A:Sheet2!B2",
    "A1:B2:Sheet2!C3",
    " Sheet2!A1",
    "TRUE:Sheet2!B2",
    "Sheet1:Sheet2!B2",
  ];
  references.forEach((arg) => {
    it(`${JSON.stringify(arg)} is one`, () => assert.equal(isCellReferenceArgument(arg), true));
  });
});

describe("isCellReferenceArgument: no reference", () => {
  const others: readonly string[] = [
    "",
    "5",
    "A",
    "A:A",
    "1:3",
    "SUM(A1)",
    "IF(TRUE,5):B2",
    "IF(TRUE,5):Sheet2!B2",
    '"a":Sheet2!B2',
    "(5):Sheet2!B2",
    "SUM(A1):Sheet2!B2",
    "1/0:Sheet2!B2",
    "-1:Sheet2!B2",
    "1:Sheet2!B2",
    "IF(TRUE,5):'My Sheet'!B2:C3",
    "A1:IF(TRUE,5):Sheet2!B2",
    "INDEX(Sheet2!A1:B2,1,1)",
    "Sheet2!A",
    "Sheet2!",
    "!A1",
  ];
  others.forEach((arg) => {
    it(`${JSON.stringify(arg)} is none`, () => assert.equal(isCellReferenceArgument(arg), false));
  });
});

const grid = (offset: number): SheetData["data"] =>
  Array.from({ length: GRID_ROWS }, (_, row) => Array.from({ length: GRID_COLUMNS }, (_cell, col) => ({ v: offset + row * ROW_STEP + col + 1 })));

/** What each formula answers on a sheet beside "Data" (numbers from 1) and "Sheet2" (numbers from 101), errors by code. */
function answersOf(formulas: string[]): unknown[] {
  const sheets: SheetData[] = [
    { name: "Data", data: grid(0) },
    { name: "Sheet2", data: grid(SHEET2_OFFSET) },
  ];
  return valuesOn(sheets, formulas).map((value) => errorCodeOf(value) ?? value);
}

describe("the engine: an aggregate over a range with a value end before a sheet", () => {
  const answers: readonly (readonly [string, unknown])[] = [
    ["=SUM(IF(TRUE,5):Sheet2!B2)", "#VALUE!"],
    ['=SUM("a":Sheet2!B2)', "#VALUE!"],
    ["=AVERAGE((5):Sheet2!B2)", "#VALUE!"],
    ["=MAX(SUM(Data!A1):Sheet2!B2)", "#VALUE!"],
    ["=STDEV(IF(TRUE,5):'Sheet2'!B2)", "#VALUE!"],
    ["=SUM(IF(TRUE,1/0):Sheet2!B2)", "#DIV/0!"],
    ["=COUNT(IF(TRUE,5):Sheet2!B2)", 0],
    ["=COUNTA(IF(TRUE,5):Sheet2!B2)", 1],
    ["=SUM(Sheet2!A1:B2)", 426],
    ["=SUM(Sheet2!A1:Sheet2!B2)", 426],
    ["=COUNTA(Sheet2!A1:B2)", 4],
  ];
  it("answers as Excel's range operator reads its operands", () => {
    assert.deepEqual(
      answersOf(answers.map(([formula]) => formula)),
      answers.map(([, expected]) => expected),
    );
  });
});

const VALUE_ENDS = ['"a"', "IF(TRUE,5)", "(5)", "SUM(Data!A1)", "IF(TRUE,NA())", "-(2)", "IF(TRUE,1/0)"];
const AGGREGATES = ["SUM", "COUNT", "COUNTA", "AVERAGE", "MAX", "MIN", "PRODUCT", "MEDIAN", "STDEV", "SUMSQ"];
const cell = (random: Random): string => `${pick(random, ["A", "B", "C"])}${1 + Math.floor(random() * GRID_ROWS)}`;

describe(`cellReferenceArgument: generated aggregates (CELL_REFERENCE_ARGUMENT_SEED=${SEED})`, () => {
  it("a value end before a sheet-qualified end answers as it does before the same end without the sheet", () => {
    const random = seededRandom(SEED);
    const pairs = Array.from({ length: FORMULA_COUNT }, (): readonly [string, string] => {
      const [aggregate, value, end] = [pick(random, AGGREGATES), pick(random, VALUE_ENDS), cell(random)];
      return [`=${aggregate}(${value}:Sheet2!${end})`, `=${aggregate}(${value}:${end})`];
    });
    const qualified = answersOf(pairs.map(([formula]) => formula));
    const plain = answersOf(pairs.map(([, formula]) => formula));
    pairs.forEach(([formula], index) => assert.deepEqual(qualified[index], plain[index], `${formula} (CELL_REFERENCE_ARGUMENT_SEED=${SEED})`));
  });
});
