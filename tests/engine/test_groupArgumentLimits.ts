// The limits GROUPBY and PIVOTBY set on their arguments: a total depth whole and within the key columns,
// the values argument's own error before a failing function argument, and #VALUE! for a filter keeping no
// row. The pure rules both ways, Excel's recorded answers (tests/engine/fixtures/groupby-argument-limits-excel.json),
// and generated GROUPBY / PIVOTBY formulas checked against the rules. Rerun one seed with GROUP_LIMITS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { failedFunctionAnswer, rowsKept, totalDepthWithin } from "../../src/engine/functions/groupArgumentLimits.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NAME_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { describeRecordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("totalDepthWithin", () => {
  it("keeps a whole depth up to the key width either way, one at least", () => {
    [0, 1, -1, 2, -2, 3, -3].forEach((depth) => assert.equal(totalDepthWithin(depth, 3), depth, String(depth)));
    [0, 1, -1].forEach((depth) => assert.equal(totalDepthWithin(depth, 0), depth, `${depth} over no key column`));
  });

  it("refuses a depth past the key width, or not whole", () => {
    [4, -4, 2, -2].forEach((depth) => assert.equal(totalDepthWithin(depth, depth === 2 || depth === -2 ? 1 : 3), VALUE_ERROR, String(depth)));
    [2.5, -2.5, 0.5, 1.9, Number.NaN, Number.POSITIVE_INFINITY].forEach((depth) => assert.equal(totalDepthWithin(depth, 3), VALUE_ERROR, String(depth)));
  });
});

describe("failedFunctionAnswer", () => {
  it("answers the values' error when they are one cell holding it", () => {
    assert.equal(failedFunctionAnswer(VALUE_ERROR, [[NUM_ERROR]]), NUM_ERROR);
    assert.equal(failedFunctionAnswer(NUM_ERROR, [[DIV_ZERO_ERROR]]), DIV_ZERO_ERROR);
  });

  it("keeps the function's failure for values that are not one error", () => {
    assert.equal(failedFunctionAnswer(VALUE_ERROR, [[1]]), VALUE_ERROR);
    assert.equal(failedFunctionAnswer(NAME_ERROR, [[NA_ERROR], [1]]), NAME_ERROR, "an error among several rows");
    assert.equal(failedFunctionAnswer(NAME_ERROR, [[NA_ERROR, 1]]), NAME_ERROR, "an error among several columns");
    assert.equal(failedFunctionAnswer(VALUE_ERROR, []), VALUE_ERROR);
    assert.equal(failedFunctionAnswer(VALUE_ERROR, [[]]), VALUE_ERROR);
    assert.equal(failedFunctionAnswer(VALUE_ERROR, [[""]]), VALUE_ERROR);
  });
});

describe("rowsKept", () => {
  it("keeps the flags when any row is kept", () => {
    assert.deepEqual(rowsKept([false, true]), [false, true]);
    assert.deepEqual(rowsKept([true]), [true]);
  });

  it("is #VALUE! when none is", () => {
    assert.equal(rowsKept([false, false]), VALUE_ERROR);
    assert.equal(rowsKept([]), VALUE_ERROR);
  });
});

describeRecordedCases("GROUPBY and PIVOTBY argument limits against Excel's recorded answers", "groupby-argument-limits-excel.json");

const seed = Number(process.env["GROUP_LIMITS_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const MAX_ROWS = 5;
const MAX_KEY_WIDTH = 3;
const LETTERS = ["a", "b", "c"];
const DEPTHS = ["0", "1", "-1", "2", "-2", "3", "-3", "4", "-4", "0.5", "1.5", "-2.5", "2.5"];
const ERRORS: [string, string][] = [
  ["1/0", "#DIV/0!"],
  ["NA()", "#N/A"],
  ["SQRT(-1)", "#NUM!"],
];
const FAILING_FUNCTIONS = ["1", '"SUM"', "NA()", "1/0", "SQRT(-1)"];
const WORKING_FUNCTIONS = ["SUM", "COUNT", "MAX"];

const arrayOf = (rows: (string | number | boolean)[][]): string =>
  `{${rows.map((row) => row.map((cell) => (typeof cell === "string" ? `"${cell}"` : String(cell).toUpperCase())).join(",")).join(";")}}`;

function randomTable(random: Random): { keys: string; values: string; height: number; width: number } {
  const height = 1 + Math.floor(random() * MAX_ROWS);
  const width = 1 + Math.floor(random() * MAX_KEY_WIDTH);
  const keys = Array.from({ length: height }, () => Array.from({ length: width }, () => pick(random, LETTERS)));
  const values = Array.from({ length: height }, (_, row) => [row + 1]);
  return { keys: arrayOf(keys), values: arrayOf(values), height, width };
}

const depthAllowed = (depth: string, width: number): boolean => Number.isInteger(Number(depth)) && Math.abs(Number(depth)) <= width;

/** GROUPBY with a random total depth, or PIVOTBY with it as the row or the (one column wide) column depth. */
function depthCase(random: Random): { formula: string; allowed: boolean } {
  const rows = randomTable(random);
  const depth = pick(random, DEPTHS);
  const choice = pick(random, ["groupby", "pivot-row", "pivot-column"]);
  if (choice === "groupby") return { formula: `=GROUPBY(${rows.keys},${rows.values},SUM,0,${depth})`, allowed: depthAllowed(depth, rows.width) };
  const columnKeys = arrayOf(Array.from({ length: rows.height }, () => [pick(random, LETTERS)]));
  const depths = choice === "pivot-row" ? `${depth},,1` : `1,,${depth}`;
  return {
    formula: `=PIVOTBY(${rows.keys},${columnKeys},${rows.values},SUM,0,${depths})`,
    allowed: depthAllowed(depth, choice === "pivot-row" ? rows.width : 1),
  };
}

/** A function argument given with a values argument that is one error: the error answers when the function fails. */
function failingFunctionCase(random: Random): { formula: string; error: string; failing: boolean } {
  const [values, error] = pick(random, ERRORS);
  const failing = random() < 0.5;
  const fn = failing ? pick(random, FAILING_FUNCTIONS) : pick(random, WORKING_FUNCTIONS);
  const formula = random() < 0.5 ? `=GROUPBY("k",${values},${fn})` : `=PIVOTBY("k","c",${values},${fn})`;
  return { formula, error, failing };
}

/** A filter over the rows: #VALUE! when it keeps none, else the first kept key leads the table. */
function filterCase(random: Random): { formula: string; expected: string } {
  const height = 1 + Math.floor(random() * MAX_ROWS);
  const keys = Array.from({ length: height }, (_, row) => [`k${row}`]);
  const flags = Array.from({ length: height }, () => random() < 0.4);
  const values = Array.from({ length: height }, (_, row) => [row + 1]);
  const formula = `=GROUPBY(${arrayOf(keys)},${arrayOf(values)},SUM,0,1,,${arrayOf(flags.map((flag) => [flag]))})`;
  const first = flags.indexOf(true);
  return { formula, expected: first < 0 ? "#VALUE!" : `k${first}` };
}

describe("generated GROUPBY / PIVOTBY argument limits", () => {
  it(`refuse a total depth past the key columns or not whole, and lay out any other (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: CASES }).forEach(() => {
      const { formula, allowed } = depthCase(random);
      const answer = formulaValue(formula);
      if (allowed) assert.notEqual(answer, "#VALUE!", `${formula} (seed ${seed})`);
      else assert.equal(answer, "#VALUE!", `${formula} (seed ${seed})`);
    });
  });

  it(`answer the values' error when the function fails, and never a function failure when it works (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: CASES }).forEach(() => {
      const { formula, error, failing } = failingFunctionCase(random);
      const answer = formulaValue(formula);
      if (failing) assert.equal(answer, error, `${formula} (seed ${seed})`);
      else assert.ok(answer === "k" || answer === "" || answer === error, `${formula} gave ${String(answer)} (seed ${seed})`);
    });
  });

  it(`refuse a filter keeping no row, and keep the rows of any other (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: CASES }).forEach(() => {
      const { formula, expected } = filterCase(random);
      assert.equal(formulaValue(formula), expected, `${formula} (seed ${seed})`);
    });
  });
});
