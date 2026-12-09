// DESCRIBE's include argument against pandas' describe(include=...), each rule both ways, and
// properties that hold for any table. Rerun a generated case with TABLE_DESCRIBE_SEED=<seed>.
//
// The expected values come from pandas 3.0.5:
//   python3 -c "import pandas as pd; df=pd.DataFrame({'n':[1.0,2,None,4],'t':['b','a','a',None],
//     'm':pd.Series([1,'a',1,'b'],dtype=object)}); print(df.describe(include='all'))"
// A cell pandas writes NaN because the row does not apply to the column's kind is blank here.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { describeIncluded, isTextColumn, objectSummary } from "../../src/engine/functions/table-describe-math.ts";
import { describeColumns } from "../../src/engine/functions/table-profile-math.ts";
import { CALC_ERROR, NA_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const TABLE: StoredCellValue[][] = [
  ["n", "t", "m"],
  [1, "b", 1],
  [2, "a", "a"],
  ["", "a", 1],
  [4, "", "b"],
];

const MEAN = 7 / 3;
const STD = 1.5275252316519465;

describe("DESCRIBE with include", () => {
  it('"all" answers pandas\' describe(include="all"): the object rows, then the number rows, blank where a row does not apply', () => {
    const answer = spilledBeside('=DESCRIBE(A1:C5, TRUE, "all")', TABLE);
    assert.deepEqual(answer.slice(0, 5), [
      ["", "n", "t", "m"],
      ["count", 3, 3, 4],
      ["unique", "", 2, 3],
      ["top", "", "a", 1],
      ["freq", "", 2, 2],
    ]);
    assert.deepEqual(
      answer.slice(5).map((row) => row[0]),
      ["mean", "std", "min", "25%", "50%", "75%", "max"],
    );
    assert.ok(Math.abs(Number(answer[5]?.[1]) - MEAN) < 1e-12 && Math.abs(Number(answer[6]?.[1]) - STD) < 1e-12);
    assert.deepEqual(
      answer.slice(5).map((row) => row.slice(2)),
      Array.from({ length: 7 }, () => ["", ""]),
    );
  });

  it('"object" keeps the text columns with their headers, "number" the number columns with today\'s rows', () => {
    assert.deepEqual(spilledBeside('=DESCRIBE(A1:C5, TRUE, "Object")', TABLE), [
      ["", "t", "m"],
      ["count", 3, 4],
      ["unique", 2, 3],
      ["top", "a", 1],
      ["freq", 2, 2],
    ]);
    const numbers = spilledBeside('=DESCRIBE(A1:C5, TRUE, "number")', TABLE);
    assert.deepEqual(numbers, spilledBeside("=DESCRIBE(A1:A5, TRUE)", TABLE));
  });

  it("leaves include out as before: every column over its numbers", () => {
    assert.deepEqual(spilledBeside("=DESCRIBE(A1:C5, TRUE)", TABLE), spilledBeside("=DESCRIBE(A1:C5, TRUE, )", TABLE));
    assert.deepEqual(spilledBeside("=DESCRIBE(B2:B5)", TABLE)[0], ["count", 0]);
  });

  it("takes ties for top in order of first appearance, and groups text without regard to case", () => {
    assert.deepEqual(objectSummary(["b", "a", "c"]), [3, 3, "b", 1]);
    assert.deepEqual(objectSummary(["B", "b", "", "a"]), [3, 2, "B", 2]);
  });

  it("calls a column text when a non-blank cell is not a number, logicals included; blanks alone are a number column", () => {
    assert.equal(isTextColumn([1, "", "x"]), true);
    assert.equal(isTextColumn([true, ""]), true);
    assert.equal(isTextColumn([1, "", 2]), false);
    assert.equal(isTextColumn(["", ""]), false);
  });

  it("is #CALC! with no column of the kind asked, #VALUE! for another include, and the first error", () => {
    assert.equal(describeIncluded([[1, 2]], "object"), CALC_ERROR);
    assert.equal(describeIncluded([["a"]], "number"), CALC_ERROR);
    assert.equal(valueBelow([[1, "a"]], '=DESCRIBE(A1:B1, , "text")'), "#VALUE!");
    assert.equal(valueBelow([[1, "a"]], "=DESCRIBE(A1:B1, , 1)"), "#VALUE!");
    assert.equal(valueBelow([[1, "a"]], "=DESCRIBE(A1:B1, , NA())"), "#N/A");
    assert.equal(describeIncluded([["a", NA_ERROR]], "all"), NA_ERROR);
    assert.equal(describeIncluded([["a"]], "all", [NUM_ERROR]), NUM_ERROR);
  });
});

const baseSeed = Number(process.env["TABLE_DESCRIBE_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const LONGEST = 10;
const WIDEST = 4;
const isStoredCellValue = (cell: unknown): cell is StoredCellValue => typeof cell === "string" || typeof cell === "number" || typeof cell === "boolean";

const POOL: StoredCellValue[] = ["", "", "x", "Y", "y", 1, 2.5, -3, true];

const generatedTable = (random: () => number): StoredCellValue[][] => {
  const height = 1 + Math.floor(random() * LONGEST);
  return Array.from({ length: 1 + Math.floor(random() * WIDEST) }, () => Array.from({ length: height }, () => POOL[Math.floor(random() * POOL.length)] ?? ""));
};

describe(`DESCRIBE with include over generated tables (seed ${baseSeed})`, () => {
  it('"object" counts the non-blank cells, unique and freq never past count, top a value of the column', () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const columns = generatedTable(random);
      const answer = describeIncluded(columns, "object");
      const texts = columns.filter(isTextColumn);
      if (!Array.isArray(answer)) return assert.equal(texts.length, 0, `seed ${baseSeed}`);
      texts.forEach((cells, at) => {
        const [count, unique, top, freq] = answer.map((row) => row[at + 1]);
        assert.equal(count, cells.filter((cell) => cell !== "").length, `seed ${baseSeed}`);
        assert.ok(Number(unique) <= Number(count) && Number(freq) <= Number(count) && Number(freq) >= 1, `seed ${baseSeed}`);
        const topCell = top ?? "";
        assert.ok(isStoredCellValue(topCell) && cells.includes(topCell), `seed ${baseSeed}`);
      });
    });
  });

  it('"all" answers each number column\'s rows as DESCRIBE without include does', () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const columns = generatedTable(random);
      const all = describeIncluded(columns, "all");
      assert.ok(Array.isArray(all), `seed ${baseSeed}`);
      const labels = all.map((row) => row[0]);
      columns.forEach((cells, at) => {
        if (isTextColumn(cells)) return;
        const plain = describeColumns([cells]);
        assert.ok(Array.isArray(plain));
        plain.forEach(([label, value]) => assert.deepEqual(all[labels.indexOf(label ?? "")]?.[at + 1], value, `seed ${baseSeed}`));
      });
    });
  });
});
