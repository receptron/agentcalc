// BLANDALTMAN, DEMING and PASSING.BABLOK: worked examples and refusals. Reference values are in
// test_methodComparisonReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectAll, spilledBeside } from "./formulaAnswers.ts";

const spilled = (formula: string): unknown[][] => spilledBeside(formula, [[0]]);
const near = (actual: unknown, expected: number, label: string): void => assert.ok(Math.abs(Number(actual) - expected) < 1e-12, `${label}: ${String(actual)}`);

describe("BLANDALTMAN", () => {
  it("answers the bias and the limits 1.96 sd either side, under a header", () => {
    const rows = spilled("=BLANDALTMAN({3;5;7;9}, {2;5;6;10})");
    assert.deepEqual(rows[0], ["", "estimate", "lower", "upper"]);
    assert.deepEqual(
      rows.map((row) => row[0]),
      ["", "bias", "lower_limit", "upper_limit"],
    );
    const sd = Math.sqrt(2.75 / 3);
    near(rows[1]?.[1], 0.25, "bias");
    near(rows[2]?.[1], 0.25 - 1.96 * sd, "lower limit");
    near(rows[3]?.[1], 0.25 + 1.96 * sd, "upper limit");
  });
});

describe("DEMING", () => {
  it("fits the line through points on it exactly, whatever the ratio", () => {
    [1, 4].forEach((ratio) => {
      const rows = spilled(`=DEMING({1;2;3;4;5}, {3;5;7;9;11}, ${ratio})`);
      assert.deepEqual(rows[0], ["", "estimate", "se"]);
      near(rows[1]?.[1], 1, "intercept");
      near(rows[2]?.[1], 2, "slope");
      near(rows[2]?.[2], 0, "slope se");
    });
  });
});

describe("PASSING.BABLOK", () => {
  it("answers the median slope and intercept of points on a line", () => {
    const rows = spilled("=PASSING.BABLOK({1;2;3;4;5;6;7;8;9;10}, {3;5;7;9;11;13;15;17;19;21})");
    assert.deepEqual(rows[1]?.slice(0, 2), ["intercept", 1]);
    assert.deepEqual(rows[2]?.slice(0, 4), ["slope", 2, 2, 2]);
  });
});

describe("method comparison refusals", () => {
  it("refuses unequal lengths, a table, a bad option, too few points and no co-variation", () => {
    expectAll([
      ["=BLANDALTMAN({1;2;3}, {1;2})", "#VALUE!"],
      ["=BLANDALTMAN({1,2;3,4}, {1,2;3,4})", "#VALUE!"],
      ["=BLANDALTMAN({1;2;3}, {1;2;4}, 1)", "#NUM!"],
      ["=BLANDALTMAN(1, 2)", "#DIV/0!"],
      ["=DEMING({1;2;3}, {1;2;4}, 0)", "#NUM!"],
      ["=DEMING({1;2}, {1;2})", "#DIV/0!"],
      ["=DEMING({1;2;3}, {5;5;5})", "#DIV/0!"],
      ["=PASSING.BABLOK({1;1}, {2;2})", "#NUM!"],
      ['=PASSING.BABLOK({1;"a"}, {2;3})', "#VALUE!"],
    ]);
    assert.equal(spilledBeside("=PASSING.BABLOK({1;2}, A1:A2)", [["=NA()"], [3]])[0]?.[0], "#N/A");
  });
});
