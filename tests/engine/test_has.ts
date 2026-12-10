// HAS, HASANY and HASALL against Microsoft's function pages (Excel for Microsoft 365):
// https://support.microsoft.com/excel/functions/has-function, .../hasany-function, .../hasall-function.
// Their examples, their rules (strict type, case-insensitive text, #CALC! for an empty array, an error
// in the values answered), and this engine's choices where the pages say nothing (plans/feat-has-hasany-hasall.md).
// Generated cases print their seed; rerun with HAS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hasValue, hasValues, searchedKeys } from "../../src/engine/functions/has-math.ts";
import { isSameLookupValue, type LookupCell } from "../../src/engine/functions/lookup-math.ts";
import { lookupTextKey } from "../../src/engine/lookupTextKey.ts";
import { CALC_ERROR, DIV_ZERO_ERROR, NA_ERROR, isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { expectAll, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { excelStoredFormula } from "../../src/vue/xlsxFormula.ts";

const TENS = [[10, 20, 30, 40, 50]];

describe("the examples on Microsoft's pages", () => {
  it("HAS over A2:E2 holding 10 to 50", () => {
    assert.equal(valueBelow(TENS, "=HAS(A1:E1,30)"), true);
    assert.equal(valueBelow(TENS, "=HAS(A1:E1,99)"), false);
  });

  it("HAS with a column of values answers one result per value", () =>
    assert.deepEqual(spilledBeside("=HAS(A1:C1,{2;5;3})", [[1, 2, 3]]), [[true], [false], [true]]));

  it("HASANY over A2:E2 holding 10 to 50", () => {
    assert.equal(valueBelow(TENS, "=HASANY(A1:E1,{20,99})"), true);
    assert.equal(valueBelow(TENS, "=HASANY(A1:E1,{7,8,9})"), false);
    assert.equal(valueBelow(TENS, "=HASANY(A1:E1,30)"), true);
  });

  it("HASALL over 1 to 5, and over 1, 2 where repeats need no repeats", () => {
    const ones = [[1, 2, 3, 4, 5]];
    assert.equal(valueBelow(ones, "=HASALL(A1:E1,{2,4})"), true);
    assert.equal(valueBelow(ones, "=HASALL(A1:E1,{2,9})"), false);
    assert.equal(valueBelow(ones, "=HASALL(A1:E1,{1,2,3,4,5,6})"), false);
    assert.equal(valueBelow([[1, 2]], "=HASALL(A1:B1,{2,2,2})"), true);
    assert.equal(valueBelow([[1, 2]], "=HASALL(A1:B1,{1,2,3})"), false);
  });

  it("several cells are searched as one collection", () => assert.equal(valueBelow([["urgent"], ["shipped"], ["Q2"]], '=HASANY(A1:A3,"shipped")'), true));
});

describe("the pages' rules", () => {
  it('are strict about type: 1 is neither "1" nor TRUE', () =>
    expectAll([
      ['=HAS({1,2},"1")', false],
      ["=HAS({1,2},TRUE)", false],
      ['=HAS({"1",TRUE},1)', false],
      ['=HASANY({"1",TRUE},{1,0})', false],
      ["=HAS({1,TRUE},TRUE)", true],
    ]));

  it("compare text without case, as = does", () =>
    expectAll([
      ['=HAS({"apple"},"APPLE")', true],
      ['=HASALL({"Apple","pear"},{"APPLE","PEAR"})', true],
      ['=HAS("Straße","STRASSE")', true],
      ['=HAS({"apple"},"apples")', false],
    ]));

  it("answer an error in the value or values", () =>
    expectAll([
      ['=HAS({"a"},NA())', "#N/A"],
      ['=HASANY({"a"},{"b",#N/A})', "#N/A"],
      ["=HASANY({1},{1,#N/A})", "#N/A"],
    ]));

  it("answer an error the values calculate", () => assert.equal(valueBelow([[1], ["=1/0"]], "=HASALL(A1,A1:A2)"), "#DIV/0!"));

  it("answer each element's error where HAS is given an array value", () =>
    assert.deepEqual(spilledBeside("=HAS(A1:B1,{1;#N/A})", [[1, 2]]), [[true], ["#N/A"]]));

  it("answer #CALC! for an empty array", () => {
    assert.equal(valueBelow([["", ""]], "=HAS(A1:B1,1)"), "#CALC!");
    assert.equal(valueBelow([["", ""]], "=HASANY(A1:B1,{1,2})"), "#CALC!");
    assert.equal(valueBelow([["", ""]], "=HASALL(A1:B1,{1,2})"), "#CALC!");
  });

  it("take exactly two arguments", () =>
    expectAll([
      ["=HAS({1,2})", "#ERROR!"],
      ["=HASALL({1},1,1)", "#ERROR!"],
    ]));
});

describe("where the pages say nothing", () => {
  it("a blank cell is no element: it matches neither 0 nor an empty text", () => {
    assert.equal(valueBelow([[1, "", 3]], "=HAS(A1:C1,0)"), false);
    assert.equal(valueBelow([[1, "", 3]], '=HAS(A1:C1,"")'), false);
  });

  it("a call's blank element is no element either", () => {
    assert.equal(valueBelow([[1, ""]], "=HAS(SORT(A1:B1,,,TRUE),0)"), false);
    assert.equal(valueBelow([["", ""]], "=HAS(TAKE(A1:B1,1),1)"), "#CALC!");
  });

  it("an empty text from a formula is a text", () => assert.equal(valueBelow([['=""', 1]], '=HAS(A1:B1,"")'), true));

  it("a blank value is not found, alone or as an element", () => {
    assert.equal(
      valueBelow(
        [
          [1, ""],
          ["", ""],
        ],
        "=HAS(A1:B1,A2)",
      ),
      false,
    );
    assert.deepEqual(
      spilledBeside("=HAS(A1:C1,A2:C2)", [
        [1, "", 3],
        [0, "", 3],
      ]),
      [[false, false, true]],
    );
  });

  it("blanks among the values are not asked for; values with none left are #CALC!", () => {
    assert.equal(
      valueBelow(
        [
          [1, 2],
          [2, ""],
        ],
        "=HASALL(A1:B1,A2:B2)",
      ),
      true,
    );
    assert.equal(
      valueBelow(
        [
          [1, 2],
          ["", ""],
        ],
        "=HASANY(A1:B1,A2:B2)",
      ),
      "#CALC!",
    );
  });

  it("an error inside the array matches nothing and is not the answer", () =>
    expectAll([
      ["=HAS({1,#N/A,2},2)", true],
      ["=HASALL({#N/A,1},{1})", true],
      ["=HAS({#N/A,3},1)", false],
    ]));

  it("an error given as the whole array is the answer", () =>
    expectAll([
      ["=HAS(NA(),1)", "#N/A"],
      ["=HASANY(1/0,1)", "#DIV/0!"],
    ]));

  it("one value is an array of one", () =>
    expectAll([
      ["=HAS(1,1)", true],
      ['=HASALL("a","A")', true],
    ]));

  it("a row of values spills a row, this engine having no array in one cell", () =>
    assert.deepEqual(spilledBeside("=HAS(A1:C1,{2,5})", [[1, 2, 3]]), [[true, false]]));
});

describe("the Excel download", () => {
  it("writes them under Excel's prefix for functions added after Excel 2007", () =>
    assert.equal(
      excelStoredFormula("=HAS(A1:A3,1)+HASANY(A1:A3,B1:B2)+HASALL(A1:A3,B1:B2)"),
      "_xlfn.HAS(A1:A3,1)+_xlfn.HASANY(A1:A3,B1:B2)+_xlfn.HASALL(A1:A3,B1:B2)",
    ));
});

describe("has-math", () => {
  it("searchedKeys: #CALC! for no element, text by its collation key", () => {
    assert.equal(searchedKeys([]), CALC_ERROR);
    assert.equal(searchedKeys([null, null]), CALC_ERROR);
    assert.deepEqual(searchedKeys([1, "A", true, null, NA_ERROR]), new Set([1, lookupTextKey("A", "collation"), true]));
  });

  it("searchedKeys: built once per array read, so HAS over many values stays linear", () => {
    const cells = [1, "a"];
    assert.equal(searchedKeys(cells), searchedKeys(cells));
    assert.notEqual(searchedKeys(cells), searchedKeys([1, "a"]));
  });

  it("hasValue: the value's error first, then the array's emptiness", () => {
    assert.equal(hasValue([], NA_ERROR), NA_ERROR);
    assert.equal(hasValue([], 1), CALC_ERROR);
    assert.equal(hasValue([1], null), false);
    assert.equal(hasValue([0, -0], -0), true);
  });

  it("hasValues: the array's emptiness, then the values' first error, then their emptiness", () => {
    assert.equal(hasValues([], [NA_ERROR], true), CALC_ERROR);
    assert.equal(hasValues([1], [null, DIV_ZERO_ERROR, NA_ERROR], false), DIV_ZERO_ERROR);
    assert.equal(hasValues([1], [null], true), CALC_ERROR);
    assert.deepEqual([hasValues([1, 2], [2, 3], false), hasValues([1, 2], [2, 3], true)], [true, false]);
  });
});

const baseSeed = Number(process.env["HAS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 2000;
const MAX_LENGTH = 8;
const POOL: readonly LookupCell[] = [0, 1, 2, -0, 1.5, "1", "a", "A", "b", "", "ß", "SS", "ss", true, false, null, NA_ERROR];

const drawnCells = (random: Random): LookupCell[] => Array.from({ length: Math.floor(random() * MAX_LENGTH) }, () => pick(random, POOL));

/** HAS as the pages state it, by scanning every element. */
const scanned = (cells: readonly LookupCell[], value: LookupCell): boolean =>
  value !== null &&
  !isSpreadsheetErrorValue(value) &&
  cells.some((cell) => cell !== null && !isSpreadsheetErrorValue(cell) && isSameLookupValue(cell, value, "collation"));

describe(`agrees with a scan of every element (seed ${baseSeed})`, () => {
  it("HAS, HASANY and HASALL", () =>
    forTrials(baseSeed, TRIALS, (random) => {
      const cells = drawnCells(random);
      const values = drawnCells(random);
      const label = `seed ${baseSeed}: ${JSON.stringify({ cells, values })}`;
      if (cells.every((cell) => cell === null)) return assert.equal(hasValue(cells, 1), CALC_ERROR, label);
      const asked = values.filter((value) => value !== null);
      const error = values.find(isSpreadsheetErrorValue);
      values.forEach((value) => assert.equal(hasValue(cells, value), isSpreadsheetErrorValue(value) ? value : scanned(cells, value), label));
      const expected = (every: boolean) =>
        error ?? (asked.length === 0 ? CALC_ERROR : every ? asked.every((v) => scanned(cells, v)) : asked.some((v) => scanned(cells, v)));
      assert.equal(hasValues(cells, values, false), expected(false), label);
      assert.equal(hasValues(cells, values, true), expected(true), label);
    }));
});
