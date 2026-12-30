// The range-ending choosing calls written after a catcher, which resolveChoiceRanges would decide before it (#978).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { laterRangeChoices } from "../../src/engine/laterRangeChoices.ts";
import { blankedLiterals } from "../../src/engine/percentOperator.ts";

/** The texts of the later range choices `laterRangeChoices` finds in `formula` after `close`; null as it answers null. */
function laterTexts(formula: string, close: number): string[] | null {
  return laterRangeChoices(blankedLiterals(formula), close)?.map((span) => formula.slice(span.start, span.close + 1)) ?? null;
}

describe("laterRangeChoices", () => {
  it("finds IF, IFS, CHOOSE, SWITCH and LET after the position that end a range, in written order", () => {
    const formula = "SUM(IFERROR(1/0,A1):IF(RAND()<0.5,A3,A4))+SUM(A1:CHOOSE(2,A2,A3))+SUM(LET(x,A1,x):A4)";
    assert.deepEqual(laterTexts(formula, formula.indexOf("):")), ["IF(RAND()<0.5,A3,A4)", "CHOOSE(2,A2,A3)", "LET(x,A1,x)"]);
    const spread = "COUNTIF(IFERROR(1,A1):ifs(TRUE,A3) , 1)+ROWS(A1 : SWITCH(1,1,A2))";
    assert.deepEqual(laterTexts(spread, spread.indexOf("):")), ["ifs(TRUE,A3)", "SWITCH(1,1,A2)"]);
  });

  it("leaves out catchers, calls not beside a range operator, calls before the position and names ending in IF", () => {
    const formula = "IF(RAND()<0.5,A1,A2):IFERROR(1,A1):IFNA(1,A2)+IF(RAND()<0.5,1,2)+COUNTIF(A1:A2,1)+XIF(1):A2";
    assert.deepEqual(laterTexts(formula, formula.indexOf(",A2)") + ",A2".length), []);
  });

  it("keeps the outermost call only and reads past literals", () => {
    const formula = 'SUM(IFERROR(1,A1):IF(RAND()<0.5,IF(A1>0,A2,A3):A4,A4))+LEN("IF(:")';
    assert.deepEqual(laterTexts(formula, formula.indexOf("):")), ["IF(RAND()<0.5,IF(A1>0,A2,A3):A4,A4)"]);
  });

  it("answers null where a later choosing call's bracket never closes, and an empty list for nothing after", () => {
    assert.equal(laterTexts("SUM(IFERROR(1,A1):IF(RAND()<0.5,A3", 16), null);
    assert.deepEqual(laterTexts("SUM(IFERROR(1,A1):A2)", 16), []);
    assert.deepEqual(laterTexts("", 0), []);
  });
});
