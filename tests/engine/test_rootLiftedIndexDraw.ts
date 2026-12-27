// An INDEX over a union taken element by element whose area draws without a choice, read for a reference outside any
// reader's scope (TRIMRANGE's range, or standing as a range end), is left for the scoped read that keeps its draw: the
// area is drawn once and the answer follows that draw, as the area written as a choice already does. That holds where the
// cell's formula is the TRIMRANGE call or the range, alone or under SUM, COUNTA or SINGLE (whose range end is
// read twice, #803); every other formula, and one
// whose area draws nothing, reads it as before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";

// A1:A4 hold 1 to 4.
const STORED_ROWS = [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }], [{ v: 4 }]];

/** What `formula` answers with RAND answering `draws` in turn, and how many times RAND was called. */
function drawnAnswer(formula: string, draws: readonly number[]): { answer: CellValue; draws: number } {
  const rand = functionRegistry.get("RAND");
  assert.ok(rand);
  const taken: number[] = [];
  functionRegistry.register({ ...rand, handler: () => (taken.push(1), draws[(taken.length - 1) % draws.length] ?? 0) });
  try {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...STORED_ROWS, [{ v: formula }]] }]);
    return { answer: sheet?.data[STORED_ROWS.length]?.[0] ?? null, draws: taken.length };
  } finally {
    functionRegistry.register(rand);
  }
}

const AREA_ONE_FIRST = [0.1, 0.9];
const AREA_TWO_FIRST = [0.9, 0.1];

describe("a lifted INDEX whose area draws without a choice, read outside a reader's scope", () => {
  it("is drawn once under TRIMRANGE, its answer from that draw", () => {
    const index = "INDEX((A1:A2,A3:A4),{1;2},1,1+INT(2*RAND()))";
    [`=SUM(TRIMRANGE(${index}))`, `=SUM(TRIMRANGE(${index},1))`].forEach((formula) => {
      assert.deepEqual(drawnAnswer(formula, AREA_ONE_FIRST), { answer: 3, draws: 1 }, formula);
      assert.deepEqual(drawnAnswer(formula, AREA_TWO_FIRST), { answer: 7, draws: 1 }, formula);
    });
    ["=TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,1+INT(2*RAND())))", "=SINGLE(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,ROUND(RAND(),0)+1)))"].forEach((formula) =>
      assert.deepEqual(drawnAnswer(formula, AREA_TWO_FIRST), { answer: 3, draws: 1 }, formula),
    );
  });

  it("is drawn once as a range end, its answer from that draw", () => {
    const formula = "=SUM(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(RAND()*3)))";
    assert.deepEqual(drawnAnswer(formula, AREA_ONE_FIRST), { answer: "#VALUE!", draws: 1 });
    assert.deepEqual(drawnAnswer(formula, AREA_TWO_FIRST), { answer: "#REF!", draws: 1 });
    assert.equal(drawnAnswer("=SUM(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(RAND()*2)))", AREA_ONE_FIRST).draws, 1);
  });

  it("is read as before inside an OFFSET, one draw answering as the area written as a choice does", () => {
    const [arithmetic, choice] = ["1+INT(3*RAND())", "IF(RAND()<0.5,1,3)"].map((area) => `=OFFSET(SUM(A1:INDEX((A1:A2,A3:A4),{1;2},1,${area})),0,0)`);
    [AREA_ONE_FIRST, AREA_TWO_FIRST].forEach((draws) => {
      assert.deepEqual(drawnAnswer(arithmetic ?? "", draws), drawnAnswer(choice ?? "", draws));
      assert.equal(drawnAnswer(arithmetic ?? "", draws).draws, 1);
    });
    assert.deepEqual(drawnAnswer("=OFFSET(SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,1+INT(2*RAND())))),0,0)", AREA_TWO_FIRST).draws, 1);
  });

  it("is drawn once under TRIMRANGE with a mode left out, as the area written as a choice is", () => {
    const [arithmetic, choice] = ["1+INT(2*RAND())", "IF(RAND()<0.5,1,2)"].map((area) => `=TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,${area}),,2)`);
    assert.deepEqual(drawnAnswer(arithmetic ?? "", AREA_ONE_FIRST), drawnAnswer(choice ?? "", AREA_ONE_FIRST));
    assert.deepEqual(drawnAnswer(arithmetic ?? "", AREA_ONE_FIRST), { answer: 1, draws: 1 });
  });

  it("answers as the area written as a choice of the same draw", () => {
    const [arithmetic, choice] = ["1+INT(2*RAND())", "IF(RAND()<0.5,1,2)"].map((area) => `=SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,${area})))`);
    [AREA_ONE_FIRST, AREA_TWO_FIRST].forEach((draws) => assert.deepEqual(drawnAnswer(arithmetic ?? "", draws), drawnAnswer(choice ?? "", draws)));
  });
});

describe("a lifted INDEX outside the forms that keep its draw", () => {
  it("is read as before in a formula of any other form", () => {
    const index = (area: string): string => `INDEX((A1:A2,A3:A4),{1;2},1,${area})`;
    const asOnMain: [string, readonly number[], { answer: CellValue; draws: number }][] = [
      [`=SUMIF(A1:${index("NOFUNC()")},1)`, AREA_ONE_FIRST, { answer: "#NAME?", draws: 0 }],
      [`=SUMIF(A1:${index("1+INT(3*RAND())")},1)`, AREA_TWO_FIRST, { answer: "#REF!", draws: 1 }],
      [`=SUM(A1:${index("1+INT(3*RAND())")},OFFSET(A1,INT(RAND()*2),0))`, AREA_TWO_FIRST, { answer: "#REF!", draws: 2 }],
      [`=SUM(RAND(),ROWS(A1:${index("1+INT(3*RAND())")}))`, [0.9, 0.1, 0.1], { answer: "#REF!", draws: 2 }],
      [`=A1:${index("NOFUNC()")}#`, AREA_ONE_FIRST, { answer: "#NAME?", draws: 0 }],
      [`=SUM(A1.:${index("NOFUNC()")})`, AREA_ONE_FIRST, { answer: "#NAME?", draws: 0 }],
      [`=A1:${index("1+INT(3*RAND())")}#`, AREA_TWO_FIRST, { answer: "#REF!", draws: 1 }],
      [`=COUNTA(TRIMRANGE(${index("NOFUNC()")},1,2,3))`, AREA_ONE_FIRST, { answer: 1, draws: 0 }],
      [`=SUM(A1:INDEX((A1:A2,A3:A4),{1;2}+0*Missing!A1,1,1+INT(3*RAND())))`, AREA_ONE_FIRST, { answer: "#REF!", draws: 2 }],
      [`=SUM(TRIMRANGE(${index("1+INT(300%*RAND())")}))`, [0.1, 0.9, 0.1], { answer: 3, draws: 3 }],
      [`=SUM(TRIMRANGE(${index("+1+INT(3*RAND())")}))`, [0.1, 0.9, 0.1], { answer: 3, draws: 3 }],
      [`=TRIMRANGE(${index("INDEX({1;3},1+INT(2*RAND()))")})`, [0.1, 0.9, 0.1], { answer: "#REF!", draws: 2 }],
      [`=COUNTA(A1:INDEX ((A1:A2,A3:A4),{1;2},1,NOFUNC()))`, AREA_ONE_FIRST, { answer: 1, draws: 0 }],
      [`=A1:INDEX ((A1:A2,A3:A4),{1;2},1,1+INT(3*RAND()))`, AREA_TWO_FIRST, { answer: "#REF!", draws: 1 }],
    ];
    asOnMain.forEach(([formula, draws, expected]) => assert.deepEqual(drawnAnswer(formula, draws), expected, formula));
  });

  it("is read as before where its area draws nothing", () => {
    const formulas = [
      "=OFFSET(A1:INDEX((A1:A2,A3:A4),{1;2},1,NOFUNC()),0,0)",
      "=OFFSET(A1:INDEX((A1:A2,A3:A4),{1;2},1,3+0*TODAY()),0,0)",
      "=SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,1+0*TODAY())))",
    ];
    assert.deepEqual(
      formulas.map((formula) => drawnAnswer(formula, AREA_ONE_FIRST).answer),
      ["#NAME?", "#REF!", 3],
    );
  });
});
