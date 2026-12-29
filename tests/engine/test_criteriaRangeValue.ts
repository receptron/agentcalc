// A calculation at a criteria function's range place that names no area is read as the one cell its value is, as a
// name LET binds to it: `COUNTIF(ABS(2),">0")` is 1, as `LET(a,ABS(2),COUNTIF(a,">0"))` is.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import "../../src/engine/index.ts";

/** RAND's answers in turn. */
const SCRIPT = [0.3, 0.8];

/** What `formula` (no `=`) answers with RAND scripted, and the draws it takes. */
const measured = (formula: string): { answer: unknown; draws: number } => withScriptedDraws(SCRIPT, () => answer(`=${formula}`));

/** `call` with `value` written at `?`, and the same with `value` bound by an outer LET. */
const inlineAndBound = (call: string, value: string): [string, string] => [call.replaceAll("?", value), `LET(z,${value},${call.replaceAll("?", "z")})`];

describe("a calculated value at a criteria range place", () => {
  it("is read as one cell, as LET binding it", () => {
    [
      ['COUNTIF(?,">0")', "ABS(2)", 1],
      ['COUNTIF(?,">0")', "5", 1],
      ['SUMIF(?,">0")', "IF(TRUE,5)", 5],
      ['AVERAGEIF(?,">0")', "A1+0", 1],
      ['SUMIF(A1,">0",?)', "5+0", 5],
      ['COUNTIFS(?,"<>")', 'IF(TRUE,"x")', 1],
      ['COUNTIFS(A1,"<>",?,"<>")', "(5)", 1],
      ['SUMIFS(?,A1,">0")', "ABS(2)", 2],
      ['MAXIFS(A1,?,"<>")', "ABS(2)", 1],
      ['MINIFS(?,A1,"<>")', "-A2", -11],
    ].forEach(([call, value, expected]) => {
      const [inline, bound] = inlineAndBound(String(call), String(value));
      assert.equal(answer(`=${bound}`), expected, bound);
      assert.equal(answer(`=${inline}`), expected, inline);
    });
  });

  it("draws once and counts the drawn value", () => {
    ['COUNTIF(?,">0")', 'SUMIF(?,">0")', 'SUMIFS(?,A1,">0")'].forEach((call) => {
      const [inline, bound] = inlineAndBound(call, "RAND()");
      assert.deepEqual(measured(inline), measured(bound), inline);
      assert.equal(measured(inline).draws, 1, inline);
    });
  });

  it("keeps a reference, a table, an error, a union and a missing sheet as before", () => {
    [
      ['=COUNTIF(A1:A2,">0")', 2],
      ['=COUNTIF({5;6},">0")', 2],
      ['=COUNTIF(SEQUENCE(2),">0")', 2],
      ['=COUNTIF(INDEX(A1:A3,2),">0")', 1],
      ['=COUNTIF(NA(),">0")', "#N/A"],
      ['=COUNTIF((A1,A2),">0")', 0],
      ['=MAXIFS(A1,(A1,A2),"<>")', "#VALUE!"],
      ['=COUNTIF(Missing!A1,">0")', "#REF!"],
      ['=COUNTIF(A11,"")', 1],
    ].forEach(([formula, expected]) => assert.equal(answer(String(formula)), expected, String(formula)));
  });
});
