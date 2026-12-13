// A database function given its database or criteria as a call reads the call's blank elements (blankElement.ts)
// as the blank cells a reference holds: a blank criteria sets no condition, a blank record field is blank. The
// generated check: over random databases and criteria, each function over TAKE of the ranges answers as over
// the ranges. Rerun with DATABASE_BLANK_ELEMENTS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculatedBelowData, type Written } from "./spacedFormulaSheet.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { errorCodeOf, type CellValue } from "../../src/engine/index.ts";
import { valueTest } from "../../src/engine/functions/database-math.ts";
import { BLANK_ELEMENT } from "../../src/engine/blankElement.ts";

const DATABASE_ROWS = 5;
const CRITERIA_ROWS = 3;
const CRITERIA_COLUMN = 3;
const LABELS = ["k", "v"];

/** The answers of `formulas` beside a database in A1:B5 and criteria in D1:E3, each written below its labels. */
function answersBeside(database: readonly Written[][], criteria: readonly Written[][], formulas: readonly string[]): (CellValue | string)[] {
  const answerAt = calculatedBelowData(
    DATABASE_ROWS,
    (write) => {
      [LABELS, ...database].forEach((row, at) => row.forEach((written, col) => write(at, col, written)));
      [LABELS, ...criteria].forEach((row, at) => row.forEach((written, col) => write(at, CRITERIA_COLUMN + col, written)));
    },
    formulas,
  );
  return formulas.map((_, index) => {
    const answer = answerAt(index, 0);
    return errorCodeOf(answer) ?? answer;
  });
}

describe("valueTest", () => {
  it("sets no condition for a blank element, as for a blank cell", () => {
    [false, true].forEach((preferDDMMYYYY) => {
      assert.equal(valueTest(BLANK_ELEMENT, preferDDMMYYYY), null);
      assert.equal(valueTest("", preferDDMMYYYY), null);
    });
  });
});

describe("a database function over a call's blank elements", () => {
  const database: Written[][] = [
    [0, 10],
    ["", 20],
    ["x", 30],
    ["", 40],
  ];
  const criteria: Written[][] = [
    ["", ">15"],
    ["", ""],
  ];
  const cases: [string, CellValue | string][] = [
    ['=DSUM(A1:B5,"v",EXPAND({"k"},2,1,))', 100],
    ['=DSUM(A1:B5,"v",HSTACK(EXPAND({"k"},2,1,),VSTACK("v",">15")))', 90],
    ['=DSUM(A1:B5,"v",TAKE(D1:E2,2))', 90],
    ['=DCOUNTA(TAKE(A1:B5,5),"k",VSTACK("k","<>"))', 2],
    ['=DCOUNTA(TAKE(A1:B5,5),"v",VSTACK("k","="))', 2],
    ['=DSUM(TAKE(A1:B5,5),"v",VSTACK("k",0))', 10],
    ['=DGET(TAKE(A1:B5,5),"k",VSTACK("v",20))&"y"', "y"],
    ["=DCOUNTA(TAKE(A1:B5,5),1,TAKE(D1:E3,3))", 2],
  ];
  const answers = answersBeside(
    database,
    criteria,
    cases.map(([formula]) => formula),
  );
  cases.forEach(([formula, expected], at) => {
    it(formula, () => assert.equal(answers[at], expected));
  });
});

const FIELDS: Written[] = [0, 1, -1, 2.5, "", "", "", "a", "x", true, "=NA()"];
const CRITERIA: Written[] = ["", "", "", "", 0, 1, "=", "<>", ">0", "<1", "a", "x*", '="="', "<>a", "TRUE"];
const FUNCTIONS = ["DSUM", "DCOUNT", "DCOUNTA", "DAVERAGE", "DMAX", "DMIN", "DPRODUCT"];
const SHEETS = 20;

const generatedRows = (random: Random, count: number, cells: readonly Written[]): Written[][] =>
  Array.from({ length: count }, () => LABELS.map(() => pick(random, cells)));

const taken = (range: string, rows: number): string => `TAKE(${range},${rows})`;

/** Each function and field over the ranges, and over TAKE of the database, the criteria, or both. */
function pairedFormulas(): [string, string][] {
  const [database, criteria] = [`A1:B${DATABASE_ROWS}`, `D1:E${CRITERIA_ROWS}`];
  const calls = [
    [taken(database, DATABASE_ROWS), criteria],
    [database, taken(criteria, CRITERIA_ROWS)],
    [taken(database, DATABASE_ROWS), taken(criteria, CRITERIA_ROWS)],
  ];
  return FUNCTIONS.flatMap((name) =>
    ['"v"', '"k"'].flatMap((field) =>
      calls.map(([db, cr]): [string, string] => [`=${name}(${db},${field},${cr})`, `=${name}(${database},${field},${criteria})`]),
    ),
  );
}

const seed = Number(process.env["DATABASE_BLANK_ELEMENTS_SEED"] ?? Date.now() % 1_000_000);

describe(`database functions over TAKE of generated ranges (seed ${seed})`, () => {
  const random = seededRandom(seed);
  const pairs = pairedFormulas();
  Array.from({ length: SHEETS }, () => [generatedRows(random, DATABASE_ROWS - 1, FIELDS), generatedRows(random, CRITERIA_ROWS - 1, CRITERIA)]).forEach(
    ([database = [], criteria = []], index) => {
      it(`sheet ${index}: each function over a call answers as over the ranges it takes`, () => {
        const answers = answersBeside(database, criteria, pairs.flat());
        pairs.forEach(([viaCall, viaRange], at) => {
          assert.deepEqual(answers[at * 2], answers[at * 2 + 1], `${viaCall} vs ${viaRange} over ${JSON.stringify({ database, criteria })}`);
        });
      });
    },
  );
});
