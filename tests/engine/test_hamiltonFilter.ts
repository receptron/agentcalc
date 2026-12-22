// HAMILTON.FILTER: worked examples and refusals. Reference values are in test_hamiltonFilterReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectAll, spilledBeside } from "./formulaAnswers.ts";

describe("HAMILTON.FILTER", () => {
  it("leaves a straight line as all trend, no cycle", () => {
    const rows = spilledBeside("=HAMILTON.FILTER({1;2;3;4;5;6}, 1, 1)", [[0]]);
    assert.deepEqual(rows[0], ["trend", "cycle"]);
    assert.deepEqual(rows[1], ["#N/A", "#N/A"]);
    rows.slice(2).forEach((row, i) => {
      assert.ok(Math.abs(Number(row[0]) - (i + 2)) < 1e-12);
      assert.ok(Math.abs(Number(row[1])) < 1e-12);
    });
  });

  it("uses h 8 and p 4 by default", () => {
    const values = Array.from({ length: 20 }, (_, i) => `${(i * 7) % 5}`).join(";");
    assert.deepEqual(spilledBeside(`=HAMILTON.FILTER({${values}})`, [[0]]), spilledBeside(`=HAMILTON.FILTER({${values}}, 8, 4)`, [[0]]));
  });

  it("refuses too few values, a count that is not whole or below 1, and text", () => {
    expectAll([
      ["=HAMILTON.FILTER({1;2;3;4;5;6;7;8;9;10;11;12;13;14;15})", "#NUM!"],
      ["=HAMILTON.FILTER({1;2;3;4}, 1.5, 1)", "#NUM!"],
      ["=HAMILTON.FILTER({1;2;3;4}, 1, 0)", "#NUM!"],
      ['=HAMILTON.FILTER({1;"a";3;4}, 1, 1)', "#VALUE!"],
    ]);
  });
});
