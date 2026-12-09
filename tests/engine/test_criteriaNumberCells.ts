// A criteria's ordering or `<>` against a number compares number cells only: Excel's `">1"` skips the text "23" and
// its `"<>23"` counts it, while `"=23"` matches both. Expected answers are Excel's, saved in IronCalc's test
// workbooks (tests/engine/fixtures/criteria-numeric-text-ironcalc.json). The generated check compares parseCriteria
// with the rule written here; rerun one seed with CRITERIA_NUMBER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { differsFromNumber, isNumberCell, numberSortsAs } from "../../src/engine/criteriaNumberCells.ts";
import { parseCriteria } from "../../src/engine/criteriaMatching.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const NOT_NUMBERS: CellValue[] = ["23", "", "hey", " 23", "1e3", true, false, Number.NaN, spreadsheetError("#N/A")];
const isGreater = (order: number): boolean => order > 0;

describe("criteriaNumberCells", () => {
  it("takes a number as a number cell, and nothing else", () => {
    [23, 0, -1.5].forEach((value) => assert.equal(isNumberCell(value), true, String(value)));
    NOT_NUMBERS.forEach((value) => assert.equal(isNumberCell(value), false, String(value)));
  });

  it("sorts number cells against the target and matches nothing else", () => {
    assert.equal(numberSortsAs(1, isGreater)(23), true);
    assert.equal(numberSortsAs(1, isGreater)(1), false);
    assert.equal(numberSortsAs(1, isGreater)(-23), false);
    NOT_NUMBERS.forEach((value) => assert.equal(numberSortsAs(1, isGreater)(value), false, String(value)));
  });

  it("differs from the target unless the cell is that number", () => {
    assert.equal(differsFromNumber(23)(23), false);
    assert.equal(differsFromNumber(23)(-23), true);
    NOT_NUMBERS.forEach((value) => assert.equal(differsFromNumber(23)(value), true, String(value)));
  });
});

const ROWS = [[23], ['="23"'], ["TRUE"], [1], [-23], ["hey"], ["FALSE"], [123]];

describe("a criteria against a number over numeric text", () => {
  it("orders number cells only", () => {
    assert.equal(valueBelow(ROWS, '=COUNTIF(A1:A8,">1")'), 2);
    assert.equal(valueBelow(ROWS, '=COUNTIF(A1:A8,"<100")'), 3);
    assert.equal(valueBelow(ROWS, '=SUMIF(A1:A8,">=23")'), 146);
  });

  it("counts the numeric text as unequal, but equal to `=`", () => {
    assert.equal(valueBelow(ROWS, '=COUNTIF(A1:A8,"<>23")'), 7);
    assert.equal(valueBelow(ROWS, '=COUNTIF(A1:A8,"=23")'), 2);
    assert.equal(valueBelow(ROWS, "=COUNTIF(A1:A8,23)"), 2);
  });

  it("leaves a typed number a number", () => {
    assert.equal(valueBelow([[23], ["23"]], '=COUNTIF(A1:A2,">1")'), 2);
    assert.equal(valueBelow([[23], ["23"]], '=COUNTIF(A1:A2,"<>23")'), 0);
  });

  it("leaves a criteria against text as it was", () => {
    assert.equal(valueBelow(ROWS, '=COUNTIF(A1:A8,"<>hey")'), 7);
    assert.equal(valueBelow(ROWS, '=COUNTIF(A1:A8,"=hey")'), 1);
  });
});

describe("criteria against a number against Excel's recorded answers", () => {
  recordedCases("criteria-numeric-text-ironcalc.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const seed = Number(process.env["CRITERIA_NUMBER_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 2000;
const TARGETS = [-23, 0, 1, 2.5, 23, 100];
const OPERATORS = ["<", "<=", ">", ">=", "<>", "=", ""];
const ORDERINGS: Record<string, (order: number) => boolean> = {
  "<": (order) => order < 0,
  "<=": (order) => order <= 0,
  ">": (order) => order > 0,
  ">=": (order) => order >= 0,
};

/** A cell to test: a number, the text spelling one, other text, a logical, an error or a blank. */
function randomCell(random: Random): CellValue {
  const target = pick(random, TARGETS);
  return pick(random, [target, String(target), "hey", random() < 0.5, spreadsheetError("#N/A"), ""]);
}

/** Whether Excel's criteria `${operator}${target}` matches `cell`, as the recordings show. */
function expectedMatch(operator: string, target: number, cell: CellValue): boolean {
  const ordering = ORDERINGS[operator];
  if (ordering) return typeof cell === "number" && ordering(cell - target);
  if (operator === "<>") return !(typeof cell === "number" && cell === target);
  return cell === target || cell === String(target);
}

describe(`criteria against a number over generated cells (seed ${seed})`, () => {
  it("matches number cells for an ordering and `<>`, numeric text as well for `=`", () => {
    const random = seededRandom(seed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [operator, target, cell] = [pick(random, OPERATORS), pick(random, TARGETS), randomCell(random)];
      const criteria = `${operator}${target}`;
      assert.equal(parseCriteria(criteria)(cell), expectedMatch(operator, target, cell), `seed ${seed}: ${criteria} against ${JSON.stringify(cell)}`);
    });
  });
});
