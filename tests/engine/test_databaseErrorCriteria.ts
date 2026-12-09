// A database criteria cell holding an error matches the field cells holding the same error, as COUNTIF
// reads an error criteria; the function does not answer the error (#1019). Rerun with
// DATABASE_ERROR_CRITERIA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueTest } from "../../src/engine/functions/database-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NAME_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const FIELD_VALUES: CellValue[] = [NA_ERROR, DIV_ZERO_ERROR, NAME_ERROR, "#N/A", "Apple", 1, 0, true, ""];

describe("valueTest of an error criteria", () => {
  it("matches the cells holding the same error", () => {
    const test = valueTest(NA_ERROR, false);
    assert.ok(test);
    assert.deepEqual(
      FIELD_VALUES.map((value) => test(value)),
      [true, false, false, false, false, false, false, false, false],
    );
  });

  it("matches no cell of another kind, for each error", () => {
    [DIV_ZERO_ERROR, NAME_ERROR, VALUE_ERROR].forEach((error) => {
      const test = valueTest(error, false);
      assert.ok(test);
      assert.deepEqual(
        FIELD_VALUES.filter((value) => test(value)),
        FIELD_VALUES.filter((value) => value === error),
        error.code,
      );
    });
  });
});

const FRUIT: (string | number)[][] = [
  ["Fruit", "Region", "Sales", "", "Fruit"],
  ["Apple", "East", 100, "", "=Apple"],
  ["Apple", "West", 200],
  ["Pear", "East", 50],
  ["Banana", "West", 300],
];

describe("an error criteria, as recorded on Mac en-US, Mac ja-JP and Win ja-JP", () => {
  it("answers 0 for a #NAME? criteria over a field without errors", () => {
    assert.equal(valueBelow(FRUIT, '=DSUM(A1:C5, "Sales", E1:E2)'), 0);
    assert.equal(valueBelow(FRUIT, "=DCOUNTA(A1:C5,, E1:E2)"), 0);
    assert.equal(valueBelow(FRUIT, '=DGET(A1:C5, "Sales", E1:E2)'), "#VALUE!");
  });

  it("selects the records whose field holds the same error", () => {
    const rows = [
      ["Fruit", "Region", "Sales", "", "Fruit"],
      ["Apple", "East", 100, "", "=NA()"],
      ["=NA()", "West", 200],
      ["=1/0", "East", 50],
    ];
    assert.equal(valueBelow(rows, '=DSUM(A1:C4, "Sales", E1:E2)'), 200);
    assert.equal(valueBelow(rows, '=DGET(A1:C4, "Sales", E1:E2)'), 200);
    assert.equal(valueBelow(rows, '=DSUM(A1:C4, "Sales", {"Fruit";#DIV/0!})'), 50);
  });
});

const baseSeed = Number(process.env["DATABASE_ERROR_CRITERIA_SEED"] ?? Date.now() % 1_000_000);
const WRITTEN_VALUES: Record<string, string | number> = { "#N/A": "=NA()", "#DIV/0!": "=1/0", "#NAME?": "=Nope", x: "x", one: 1 };
const KEYS = Object.keys(WRITTEN_VALUES);
const ERROR_KEYS = ["#N/A", "#DIV/0!", "#NAME?"];
const RECORDS = 8;

describe(`error criteria over generated databases (seed ${baseSeed})`, () => {
  it("count and sum exactly the records whose field holds the criteria's error", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 60 }).forEach(() => {
      const keys = Array.from({ length: RECORDS }, () => pick(random, KEYS));
      const criterion = pick(random, ERROR_KEYS);
      const rows: (string | number)[][] = [["Key", "Amount", "", "Key"], ...keys.map((key, index) => [WRITTEN_VALUES[key] ?? "", index + 1])];
      rows[1]?.push("", WRITTEN_VALUES[criterion] ?? "");
      const matching = keys.flatMap((key, index) => (key === criterion ? [index + 1] : []));
      const label = `seed ${baseSeed}: ${criterion} over ${keys.join(",")}`;
      assert.equal(valueBelow(rows, `=DCOUNT(A1:B${RECORDS + 1},"Amount",D1:D2)`), matching.length, label);
      assert.equal(
        valueBelow(rows, `=DSUM(A1:B${RECORDS + 1},"Amount",D1:D2)`),
        matching.reduce((sum, amount) => sum + amount, 0),
        label,
      );
    });
  });
});
