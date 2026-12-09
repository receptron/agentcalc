// Spaces beside the range operator: dropped where the `:` stands between two reference operands, as Excel
// reads `A1 : B2` as `A1:B2`; kept everywhere else (the intersection operator, text, other operands). Rerun
// the generated part with RANGE_SPACE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { errorCodeOf, extractCellReferences } from "../../src/engine/index.ts";
import { calculateSheet } from "../../src/engine/calculator.ts";
import "../../src/engine/functions/index.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { rangeColonSpaces, withRangeColonSpacesClosed } from "../../src/engine/rangeColonSpaces.ts";
import { storedFormula } from "../../src/engine/storedFormula.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import { spacedExpression } from "./rangeColonSpacesGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEED = Number(process.env["RANGE_SPACE_SEED"] ?? Date.now() % 100000);
const FORMULA_COUNT = 150;
const GRID_SIZE = 6;
const SHEET2_OFFSET = 100;
const MY_SHEET_OFFSET = 1000;
const FORMULA_ROW = 7;
const FORMULA_COLUMN = 7;

describe("rangeColonSpaces: spaces dropped beside a `:` between references", () => {
  const closed: readonly (readonly [string, string])[] = [
    ["SUM(A1 :B2)", "SUM(A1:B2)"],
    ["SUM(A1: B2)", "SUM(A1:B2)"],
    ["SUM(A1 : B2)", "SUM(A1:B2)"],
    ["SUM(A1   :   B2)", "SUM(A1:B2)"],
    ["SUM($A$1 : $B2)", "SUM($A$1:$B2)"],
    ["COLUMNS(A : C)", "COLUMNS(A:C)"],
    ["ROWS(1 : 3)", "ROWS(1:3)"],
    ["ROWS($1 :$3)", "ROWS($1:$3)"],
    ["SUM(Sheet2!A1 : B2)", "SUM(Sheet2!A1:B2)"],
    ["SUM('My Sheet'!A1 : 'My Sheet'!B2)", "SUM('My Sheet'!A1:'My Sheet'!B2)"],
    ["SUM(A1 : INDEX(A1:C3,2,2))", "SUM(A1:INDEX(A1:C3,2,2))"],
    ["SUM(INDEX(A1:C3,1,1) : B2)", "SUM(INDEX(A1:C3,1,1):B2)"],
    ["SUM((A1) : (B2))", "SUM((A1):(B2))"],
    ["SUM(A1:B2 :C3)", "SUM(A1:B2:C3)"],
    ["SUM(A1 : B2 B1 : C3)", "SUM(A1:B2 B1:C3)"],
    ["SUM(Data : Other)", "SUM(Data:Other)"],
    ['A1 :B2&" : "', 'A1:B2&" : "'],
  ];
  closed.forEach(([typed, read]) => {
    it(`${typed} reads as ${read}`, () => assert.equal(withRangeColonSpacesClosed(typed), read));
  });
});

describe("rangeColonSpaces: spaces kept", () => {
  const kept: readonly string[] = [
    "",
    " ",
    ":",
    " : ",
    "A1 :",
    ": B2",
    "SUM(A1:B2 B1:C3)",
    "SUM(A1:B2 , C3)",
    "A1 + B2",
    '"1 :4"',
    'TIMEVALUE("1 : 4")',
    '"a" : B2',
    'A1 : "b"',
    "1.5 : 2",
    "A1 : 2.5",
    "#REF! : B2",
    "A1 : #REF!",
    "SUM(A1\t:B2)",
    "SUM(A1\n:B2)",
    "A1 :+B2",
    "A1- :B2",
  ];
  kept.forEach((text) => {
    it(`${JSON.stringify(text)} is left as written`, () => assert.equal(withRangeColonSpacesClosed(text), text));
  });

  it("marks nothing in an empty token list", () => assert.deepEqual(rangeColonSpaces([]), []));

  it("marks only the spaces, never the `:` or an operand", () => {
    const tokens = formulaTokens("A1 : B2", SPREADSHEET_ERRORS);
    assert.deepEqual(
      rangeColonSpaces(tokens),
      tokens.map((token) => token.text === " "),
    );
  });
});

/** Rows of numbers, a different run on each sheet so a misread sheet shows. */
const numbers = (offset: number): { v: number | string }[][] =>
  Array.from({ length: FORMULA_ROW + 1 }, (_, row) =>
    Array.from({ length: FORMULA_COLUMN + 1 }, (_cell, col) => ({ v: row < GRID_SIZE && col < GRID_SIZE ? row * 10 + col + offset : "" })),
  );

/** Every calculated cell of the sheet holding `formula` (body, no `=`), errors by their code. */
function answered(formula: string): unknown[][] {
  const sheet = numbers(0);
  const formulaRow = sheet[FORMULA_ROW];
  if (formulaRow) formulaRow[FORMULA_COLUMN] = { v: `=${formula}` };
  const books = [
    { name: "Sheet1", data: sheet },
    { name: "Sheet2", data: numbers(SHEET2_OFFSET) },
    { name: "My Sheet", data: numbers(MY_SHEET_OFFSET) },
  ];
  const [first] = books.map((book) => calculateSheet(book, books, { skipFormatting: true }));
  return (first?.data ?? []).map((row) => row.map((value) => errorCodeOf(value) ?? value));
}

/** What `formula` (body, no `=`) answers in its own cell. */
const answerOf = (formula: string): unknown => answered(formula)[FORMULA_ROW]?.[FORMULA_COLUMN];

describe("rangeColonSpaces: the engine reads a spaced range as the range", () => {
  const sameAs: readonly (readonly [string, string])[] = [
    ["SUM(A1 :B2)", "SUM(A1:B2)"],
    ["SUM(A1 : B2 B1 : C3)", "SUM(A1:B2 B1:C3)"],
    ["COLUMNS(A : C)", "COLUMNS(A:C)"],
    ["SUM(2 : 3)", "SUM(2:3)"],
    ["SUM(Sheet2!A1 : B2)", "SUM(Sheet2!A1:B2)"],
    ["A1 : A3", "A1:A3"],
  ];
  sameAs.forEach(([spaced, closed]) => {
    it(`${spaced} answers as ${closed}`, () => assert.deepEqual(answered(spaced), answered(closed)));
  });

  it("keeps the time a text holding ` :` is read as", () => {
    assert.equal(answerOf('TIMEVALUE("1 :4")'), answerOf('TIMEVALUE("1:4")'));
    assert.equal(answerOf('"1 :4"'), "1 :4");
  });

  it("stores the formula without the spaces, as FORMULATEXT shows it", () => {
    const workbook = { isKnownFunction: (name: string): boolean => functionRegistry.hasFunction(name), sheetNames: ["Sheet1"] };
    assert.equal(storedFormula("=sum(a1 : b2)", workbook), "=SUM(A1:B2)");
    assert.equal(storedFormula("=columns(c : d)", workbook), "=COLUMNS(C:D)");
    assert.equal(storedFormula('=sum(a1 : b2)&" : "', workbook), '=SUM(A1:B2)&" : "');
  });

  it("highlights every cell of a spaced range in the editor", () => {
    assert.deepEqual(extractCellReferences("=SUM(A1 : B2)"), extractCellReferences("=SUM(A1:B2)"));
  });
});

describe(`rangeColonSpaces: generated formulas (RANGE_SPACE_SEED=${SEED})`, () => {
  it("a formula with spaces beside its range operators answers as the one without", () => {
    const random = seededRandom(SEED);
    Array.from({ length: FORMULA_COUNT }, () => spacedExpression(random)).forEach(({ spaced, closed }) => {
      const note = `${spaced} (RANGE_SPACE_SEED=${SEED})`;
      assert.equal(withRangeColonSpacesClosed(spaced), closed, note);
      assert.deepEqual(answered(spaced), answered(closed), note);
    });
  });
});
