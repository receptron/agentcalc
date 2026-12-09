// GROUPBY and PIVOTBY write #VALUE! where their function answers an array, of any size, one cell included.
// Expected answers are Mac ja-JP Excel's (tests/engine/fixtures/groupby-array-answer-excel.json). The
// generated check compares each group's cell with the function called on that group's values alone; rerun
// one seed with GROUP_CELL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { groupCell } from "../../src/engine/functions/groupCell.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

describe("GROUPBY and PIVOTBY against Excel's recorded answers", () => {
  recordedCases("groupby-array-answer-excel.json").forEach((recorded) => {
    it(`${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("groupCell", () => {
  it("writes #VALUE! for an array of any size", () => {
    [[[1]], [[1, 2]], [[1], [2]], [[]], [[""]], [[NA_ERROR]]].forEach((answer) => assert.equal(groupCell(answer), VALUE_ERROR, JSON.stringify(answer)));
  });

  it("writes any one value as it is, an error, a blank and a logical included", () => {
    [0, 1.5, -2, "", "a", true, false, NA_ERROR].forEach((answer) => assert.equal(groupCell(answer), answer, String(answer)));
  });
});

const TYPE_OF_ARRAY = 64;
// Each written as a function argument; some answer one value, some an array, LAMBDA(v,IF(…)) either.
const FUNCTIONS = [
  "SUM",
  "MAX",
  "COUNT",
  "ABS",
  "SQRT",
  "LAMBDA(v,v)",
  "LAMBDA(v,INDEX(v,1))",
  "LAMBDA(v,SEQUENCE(1))",
  "LAMBDA(v,SUM(v)*2)",
  "LAMBDA(v,ROWS(v))",
  "LAMBDA(v,TAKE(v,1))",
  "LAMBDA(v,IF(ROWS(v)>1,v,7))",
];
const KEYS = ["a", "b", "c"];
const MAX_ROWS = 6;
const MAX_VALUE = 9;
const GENERATED_CASES = 80;

const column = (cells: (string | number)[]): string => `{${cells.map((cell) => (typeof cell === "string" ? `"${cell}"` : cell)).join(";")}}`;

/** The function called on `values` alone: what GROUPBY's cell holds, by `groupCell`'s rule. */
function calledAlone(fn: string, values: number[]): unknown {
  const call = `${fn}(${column(values)})`;
  return formulaValue(`=TYPE(${call})`) === TYPE_OF_ARRAY ? VALUE_ERROR.toString() : formulaValue(`=${call}`);
}

function generatedCase(random: Random): { keys: string[]; values: number[]; fn: string } {
  const rows = 1 + Math.floor(random() * MAX_ROWS);
  const keys = Array.from({ length: rows }, () => pick(random, KEYS));
  const values = Array.from({ length: rows }, () => 1 + Math.floor(random() * MAX_VALUE));
  return { keys, values, fn: pick(random, FUNCTIONS) };
}

const seed = Number(process.env["GROUP_CELL_SEED"] ?? Date.now() % 1_000_000);

describe(`each group's cell is the function on its values alone (seed ${seed})`, () => {
  it("for generated groups and functions", () => {
    const random = seededRandom(seed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const { keys, values, fn } = generatedCase(random);
      const formula = `=GROUPBY(${column(keys)},${column(values)},${fn},,0)`;
      const answered = spilledBeside(formula, [[""]]);
      answered.forEach(([key, cell]) => {
        const group = values.filter((_, index) => keys[index] === key);
        assert.deepEqual(String(cell), String(calledAlone(fn, group)), `seed ${seed}: ${formula} at ${String(key)}`);
      });
    });
  });
});
