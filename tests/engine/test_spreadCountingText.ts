// VARA, VARPA, STDEVA and STDEVPA (#331): the spread over the values AVERAGEA counts.
// The generated check: over a column of numbers, text, logical values and blanks, each equals its
// plain function over the column with text as 0, TRUE/FALSE as 1/0 and blanks left out.
// Rerun with SPREADA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const TOOL_STRENGTH = [[1345], [1301], [1368], [1322], [1310], [1370], [1318], [1350], [1303], [1299]];
const close = (actual: unknown, expected: number): void => assert.ok(Math.abs(Number(actual) - expected) < 1e-4, `${String(actual)} vs ${expected}`);

describe("VARA, VARPA, STDEVA, STDEVPA", () => {
  it("answer Microsoft's examples", () => {
    close(valueBelow(TOOL_STRENGTH, "=VARA(A1:A10)"), 754.2667);
    close(valueBelow(TOOL_STRENGTH, "=VARPA(A1:A10)"), 678.84);
    close(valueBelow(TOOL_STRENGTH, "=STDEVA(A1:A10)"), 27.46392);
    close(valueBelow(TOOL_STRENGTH, "=STDEVPA(A1:A10)"), 26.05456);
  });

  it("count text in a reference as 0 and TRUE as 1, and leave a blank out", () => {
    const rows = [[1], ["x"], [true], [""], [3]];
    assert.equal(valueBelow(rows, "=VARA(A1:A5)"), formulaValue("=VAR.S(1,0,1,3)"));
    assert.equal(valueBelow(rows, "=STDEVPA(A1:A5)"), formulaValue("=STDEV.P(1,0,1,3)"));
  });

  it("read a value written as an argument as SUM does, and pass errors on", () => {
    assert.equal(formulaValue('=VARA(1,"2",TRUE)'), formulaValue("=VAR.S(1,2,1)"));
    assert.equal(formulaValue('=VARA(1,"x")'), "#VALUE!");
    assert.equal(formulaValue("=VARA(1,1/0)"), "#DIV/0!");
    assert.equal(formulaValue("=STDEVA(1)"), "#DIV/0!");
    assert.equal(formulaValue("=VARPA(5)"), 0);
  });
});

const baseSeed = Number(process.env["SPREADA_SEED"] ?? Date.now() % 1_000_000);
const CELLS: (string | number | boolean)[] = [0, 1, 2.5, -3, 7, "x", "", true, false];

describe(`generated columns (seed ${baseSeed})`, () => {
  it("equal the plain function over the counted values", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 200 }).forEach(() => {
      const column = Array.from({ length: 2 + Math.floor(random() * 6) }, () => CELLS[Math.floor(random() * CELLS.length)] ?? 0);
      const counted = column.filter((cell) => cell !== "").map((cell) => (typeof cell === "number" ? cell : cell === true ? 1 : 0));
      const rows = column.map((cell) => [cell]);
      const range = `A1:A${rows.length}`;
      const list = counted.length === 0 ? "" : counted.join(",");
      [
        ["VARA", "VAR.S"],
        ["VARPA", "VAR.P"],
        ["STDEVA", "STDEV.S"],
        ["STDEVPA", "STDEV.P"],
      ].forEach(([withText, plain]) => {
        const expected = list === "" ? "#DIV/0!" : formulaValue(`=${plain}(${list})`);
        assert.deepEqual(valueBelow(rows, `=${withText}(${range})`), expected, `seed ${baseSeed}: ${withText} ${JSON.stringify(column)}`);
      });
    });
  });
});
