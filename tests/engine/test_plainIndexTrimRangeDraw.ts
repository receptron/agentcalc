// TRIMRANGE of an INDEX over a union with plain positions (not taken element by element) whose area draws without a
// choice is left for TRIMRANGE's scoped read where the cell's formula is that call alone or under SUM or COUNTA: the
// area is drawn once and the answer follows that draw, as the area written as a choice does. A range ending at such an
// INDEX and an area drawing nothing read it as before (SINGLE and ROWS of it: test_drawnIndexAreaOnce.ts).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AREA_ONE_FIRST, AREA_TWO_FIRST, drawnAnswer } from "./drawnColumn.ts";

/** `formula` with `{area}` written as each spelling of a drawn area: arithmetic, ROUND, and a choice. */
const spellings = (formula: string): string[] => ["1+INT(2*RAND())", "ROUND(RAND(),0)+1", "IF(RAND()<0.5,1,2)"].map((area) => formula.replace("{area}", area));

describe("TRIMRANGE of a plain INDEX whose area draws without a choice", () => {
  it("is drawn once, its answer from that draw", () => {
    const index = "INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))";
    [`=TRIMRANGE(${index})`, `=SUM(TRIMRANGE(${index}))`, `=SUM(TRIMRANGE(${index},1))`].forEach((formula) => {
      assert.deepEqual(drawnAnswer(formula, AREA_ONE_FIRST), { answer: 1, draws: 1 }, formula);
      assert.deepEqual(drawnAnswer(formula, AREA_TWO_FIRST), { answer: 3, draws: 1 }, formula);
    });
    assert.deepEqual(drawnAnswer(`=COUNTA(TRIMRANGE(${index}))`, AREA_TWO_FIRST), { answer: 1, draws: 1 });
  });

  it("answers as the area written as a choice does, over positions, modes and readers", () => {
    const formulas = ["1,1", "2,1", "0,1", "1,0"].flatMap((positions) =>
      ["", ",1", ",,2", ",3,3"].flatMap((modes) =>
        ["{t}", "SUM({t})", "COUNTA({t})"].map((reader) => reader.replace("{t}", `TRIMRANGE(INDEX((A1:B2,A3:B4),${positions},{area})${modes})`)),
      ),
    );
    formulas.forEach((formula) =>
      [AREA_ONE_FIRST, AREA_TWO_FIRST].forEach((draws) => {
        const [arithmetic, rounded, choice] = spellings(`=${formula}`).map((spelled) => drawnAnswer(spelled, draws));
        assert.deepEqual(arithmetic, choice, formula);
        assert.deepEqual(rounded, choice, formula);
      }),
    );
  });

  it("is read as before as a range end and with an area drawing nothing", () => {
    const index = "INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))";
    assert.deepEqual(drawnAnswer(`=SUM(A1:${index})`, AREA_TWO_FIRST), { answer: 6, draws: 1 });
    assert.deepEqual(drawnAnswer("=SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),1,1,1+0*TODAY())))", AREA_ONE_FIRST), { answer: 1, draws: 0 });
  });
});
