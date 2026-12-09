// A cell read through another sheet's name compares as it does on the formula's own sheet: a blank
// equals "", 0 and FALSE (#1132). The `!` of a sheet reference used to count as a comparison
// character (src/engine/comparisonMark.ts), so `=W!D4=""` was no comparison and read the blank as 0.
// The generated property writes one formula on the data's own sheet and, sheet-qualified, on another,
// and asks for the same answer. Rerun one with CROSS_SHEET_BLANK_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateWorkbook, type SheetData } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { isComparisonMarkAt } from "../../src/engine/comparisonMark.ts";
import { splitTopLevelComparisons } from "../../src/engine/textComparison.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { seededRandom, pick, type Random } from "./seededRandom.ts";

const marksOf = (expr: string): boolean[] => expr.split("").map((_, index) => isComparisonMarkAt(expr, index));

describe("isComparisonMarkAt", () => {
  it("counts = < > wherever they stand", () => {
    assert.deepEqual(marksOf("a=b<c>d"), [false, true, false, true, false, true, false]);
  });

  it("counts ! only where it starts !=", () => {
    assert.deepEqual(marksOf("a!=b"), [false, true, true, false]);
    assert.deepEqual(marksOf("!="), [true, true]);
  });

  it("does not count the ! of a sheet reference, quoted or not, or of a 3D span", () => {
    assert.deepEqual(marksOf("W!D4"), [false, false, false, false]);
    assert.equal(marksOf("'My Sheet'!A1").some(Boolean), false);
    assert.equal(marksOf("Jan:Mar!A1").some(Boolean), false);
  });

  it("does not count the ! ending an error literal, or a trailing !", () => {
    assert.equal(marksOf("#REF!+#DIV/0!").some(Boolean), false);
    assert.deepEqual(marksOf("a!"), [false, false]);
  });

  it("answers false outside the text and for other characters", () => {
    assert.equal(isComparisonMarkAt("", 0), false);
    assert.equal(isComparisonMarkAt("a=b", -1), false);
    assert.equal(isComparisonMarkAt("a=b", 3), false);
    assert.equal(isComparisonMarkAt("a+b&c", 1), false);
  });
});

describe("splitTopLevelComparisons over sheet references", () => {
  it("splits a comparison whose side names another sheet", () => {
    assert.deepEqual(splitTopLevelComparisons('W!D4=""'), { operands: ["W!D4", '""'], operators: ["="] });
    assert.deepEqual(splitTopLevelComparisons("'My Sheet'!A1<>W!B$2"), { operands: ["'My Sheet'!A1", "W!B$2"], operators: ["<>"] });
    assert.deepEqual(splitTopLevelComparisons("Jan:Mar!A1>=1"), { operands: ["Jan:Mar!A1", "1"], operators: [">="] });
  });

  it("still refuses != and a bare sheet reference", () => {
    assert.equal(splitTopLevelComparisons('W!D4!=""'), null);
    assert.equal(splitTopLevelComparisons("W!D4"), null);
  });
});

const DATA_SHEET = "W";
const FORMULA_SHEET = "E";

/** The answers of `formulas`, each written on sheet E over sheet `dataName` holding `data`. */
function answersOnOtherSheet(data: SheetData["data"], formulas: readonly string[], dataName = DATA_SHEET): (CellValue | null)[] {
  const sheets = [
    { name: dataName, data },
    { name: FORMULA_SHEET, data: formulas.map((formula) => [{ v: `=${formula}` }]) },
  ];
  const formulaSheet = calculateWorkbook(sheets).find((sheet) => sheet.name === FORMULA_SHEET);
  return formulas.map((_, row) => formulaSheet?.data[row]?.[0] ?? null);
}

describe("a blank cell on another sheet (#1132)", () => {
  const data = [[{ v: 1 }], [null]];

  it("compares equal to the empty text, 0 and FALSE, on either side", () => {
    const formulas = ['W!D4=""', 'W!A2=""', '""=W!D4', "W!D4=0", "W!D4=FALSE", 'W!D4<>""', 'W!D4>=""', 'W!D4="a"'];
    assert.deepEqual(answersOnOtherSheet(data, formulas), [true, true, true, true, true, false, true, false]);
  });

  it("chooses the blank arm of IF and the calls that answer a blank", () => {
    const formulas = ['IF(W!D4="","blank","x")', 'AND(W!D4="",W!A1=1)', 'NOT(W!D4="")', 'INDIRECT("W!D4")=""', 'OFFSET(W!A1,3,3)=""', 'IFERROR(W!D4,1)=""'];
    assert.deepEqual(answersOnOtherSheet(data, formulas), ["blank", true, false, true, true, true]);
  });

  it("does so through a quoted sheet name", () => {
    const formulas = ["'My Sheet'!D4=\"\"", 'IF(\'My Sheet\'!A1=1,"one","x")', 'INDIRECT("\'My Sheet\'!D4")=""'];
    assert.deepEqual(answersOnOtherSheet(data, formulas, "My Sheet"), [true, "one", true]);
  });

  it("reads as 0 in arithmetic and as nothing in a join, as before", () => {
    assert.deepEqual(answersOnOtherSheet(data, ["W!D4+1", 'W!D4&"z"', "COUNTBLANK(W!C1:D4)", "ISBLANK(W!D4)"]), [1, "z", 8, true]);
  });
});

const GRID: SheetData["data"] = [
  [{ v: 1 }, { v: "abc" }, { v: true }, null],
  [{ v: "" }, { v: '=""' }, { v: 0 }, { v: -2 }],
  [{ v: "ABC" }, null, { v: false }, { v: "0" }],
];
const REFERENCES = ["A1", "B1", "C1", "D1", "A2", "B2", "C2", "D2", "A3", "B3", "C3", "D3", "D4", "F9"];
const LITERALS = ['""', "0", "1", "-2", "FALSE", "TRUE", '"abc"', '"a"', '"0"'];
const OPERATORS = ["=", "<>", "<", ">", "<=", ">="];
const SHEET_NAMES = ["W", "'My Sheet'", "'it''s'"];
const FORMULA_COLUMN = 7;
const DEFAULT_SEED = 1132;
const CASES = 400;

type Qualify = (reference: string) => string;

/** One side of a comparison: a reference, perhaps through a call that answers it, or a literal. */
function generatedSide(random: Random, qualify: Qualify): string {
  const reference = pick(random, REFERENCES);
  const sides = [
    qualify(reference),
    `(${qualify(reference)})`,
    `INDIRECT("${qualify(reference).replaceAll('"', '""')}")`,
    `IFERROR(${qualify(reference)},"e")`,
    `CHOOSE(1,${qualify(reference)})`,
    pick(random, LITERALS),
  ];
  return pick(random, sides);
}

/** A formula comparing two generated sides, perhaps inside IF, NOT or AND, or joined or added. */
function generatedFormula(random: Random, qualify: Qualify): string {
  const comparison = `${generatedSide(random, qualify)}${pick(random, OPERATORS)}${generatedSide(random, qualify)}`;
  const forms = [
    comparison,
    `IF(${comparison},"y","n")`,
    `NOT(${comparison})`,
    `AND(${comparison},TRUE)`,
    `${qualify(pick(random, REFERENCES))}&"|"`,
    `${qualify(pick(random, REFERENCES))}+0`,
  ];
  return pick(random, forms);
}

/** The data sheet's unquoted name, as the workbook holds it. */
const sheetNameOf = (written: string): string => (written.startsWith("'") ? written.slice(1, -1).replaceAll("''", "'") : written);

/** The answers of `formulas` written on the data's own sheet, beside the grid. */
function answersOnOwnSheet(formulas: readonly string[]): CellValue[] {
  const padding = Array.from({ length: FORMULA_COLUMN }, () => null);
  const rows = formulas.map((formula, row) => [...(GRID[row] ?? padding).concat(padding).slice(0, FORMULA_COLUMN), { v: `=${formula}` }]);
  const own = calculateWorkbook([{ name: DATA_SHEET, data: rows }])[0];
  return formulas.map((_, row) => own?.data[row]?.[FORMULA_COLUMN] ?? null);
}

describe("generated: a formula answers the same on its data's sheet and through the sheet's name", () => {
  const seed = Number(process.env["CROSS_SHEET_BLANK_SEED"] ?? DEFAULT_SEED);
  it(`seed ${seed}`, () => {
    const random = seededRandom(seed);
    const written = pick(random, SHEET_NAMES);
    const pairs = Array.from({ length: CASES }, () => {
      const choices = random();
      const own = generatedFormula(seededRandom(choices * DEFAULT_SEED), (reference) => reference);
      const other = generatedFormula(seededRandom(choices * DEFAULT_SEED), (reference) => `${written}!${reference}`);
      return { own, other };
    });
    const ownAnswers = answersOnOwnSheet(pairs.map((pair) => pair.own));
    const otherAnswers = answersOnOtherSheet(
      GRID,
      pairs.map((pair) => pair.other),
      sheetNameOf(written),
    );
    pairs.forEach((pair, index) => assert.deepEqual(otherAnswers[index], ownAnswers[index], `seed ${seed}: ${pair.own} vs ${pair.other}`));
  });
});
