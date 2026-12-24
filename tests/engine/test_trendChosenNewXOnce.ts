// A choosing call as TREND's new x is decided once, and what it chooses is read in its place as main reads it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** Numbers in A, number-like text in B, logicals in C, blanks in D, text a formula answers in E; the formula in A5. */
const DATA = [
  [{ v: 1 }, { v: "5" }, { v: true }, { v: "" }, { v: '="5"' }],
  [{ v: 2 }, { v: " 7 " }, { v: false }, { v: "" }, { v: '="x"' }],
  [{ v: 4 }, { v: 3 }, { v: "" }, { v: "" }, { v: "" }],
  [{ v: "" }, { v: "" }, { v: "" }, { v: "" }, { v: "" }],
];
const FORMULA_ROW = DATA.length;
const SEPARATOR = "|";
const KNOWN = "{1;2;3},{2;4;6}";

/** What `formula` answers in A5. */
function answer(formula: string): CellValue {
  const data = [...DATA.map((row) => [...row]), [{ v: formula }]];
  return new SpreadsheetEngine().calculate({ name: "S", data }).data[FORMULA_ROW]?.[0] ?? null;
}

/** The cell's first draws, in order. */
const firstDraws = (): number[] =>
  String(answer(`=RAND()&"${SEPARATOR}"&RAND()&"${SEPARATOR}"&RAND()`))
    .split(SEPARATOR)
    .map(Number);

/** What `formula` answers (an error as "error"), and how many draws it takes before a RAND() bound after it. A LET
 *  binding is calculated once, so the error can be told apart without calculating `formula` again. */
function answerAndDraws(formula: string): [string, number] {
  const joined = answer(`=LET(t,${formula},r,RAND(),IF(ISERROR(t),"error",t)&"${SEPARATOR}"&r)`);
  const [answered = "", drawn] = String(joined).split(SEPARATOR);
  return [answered, firstDraws().indexOf(Number(drawn))];
}

describe("TREND's chosen new x is decided once", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["IF(RAND()<2,5,6)", "2.5"],
    ["IFS(RAND()<2,5)", "2.5"],
    ['IFS(RAND()<2,"5")', "2.5"],
    ["IFERROR(1/0*RAND(),4)", "2"],
    ["IFNA(RAND()*0+5,1)", "2.5"],
    ["SWITCH(RANDBETWEEN(1,1),1,7,8)", "3.5"],
    ["SWITCH(RANDBETWEEN(1,1),1,TRUE,8)", "0.5"],
    ["CHOOSE(RANDBETWEEN(1,1),5,6)", "2.5"],
    ["IF(RAND()<2,A3,6)", "2"],
    ['IF(RAND()<2,"5",6)', "2.5"],
    ["IF(RAND()<2,TRUE,6)", "0.5"],
    ["IF(RAND()<2,,6)", "0"],
    ["IF(RAND()<2,D1,6)", "error"],
    ["IF(RAND()<2,5,LET(t,,t))", "2.5"],
    ["IF(RAND()<2,IF(RAND()<2,5,6),6)", "2.5"],
  ];
  cases.forEach(([newX, expected]) => {
    it(`TREND(${KNOWN},${newX}) answers ${expected} from its first draws`, () => {
      const nestedDraws = newX.split("RAND").length - 1;
      assert.deepEqual(answerAndDraws(`TREND(${KNOWN},${newX})`), [expected, nestedDraws]);
    });
  });

  it("reads the argument its first draw chose, whichever kind it is", () => {
    const [first] = firstDraws();
    assert.ok(first !== undefined);
    const fives = { "<": first < 0.5, ">=": first >= 0.5 };
    Object.entries(fives).forEach(([comparison, choosesText]) => {
      [`IF(RAND()${comparison}0.5,"5",A1)`, `IF(RAND()${comparison}0.5,1/0,5)`].forEach((newX, form) => {
        const chosen = form === 0 ? (choosesText ? "2.5" : "0.5") : choosesText ? "error" : "2.5";
        assert.deepEqual(answerAndDraws(`TREND(${KNOWN},${newX})`), [chosen, 1], newX);
      });
    });
  });
});

describe("what TREND's chosen new x chooses is read as main reads it", () => {
  const cases: readonly (readonly [string, CellValue])[] = [
    ["IF(TRUE,B1)", 2.5],
    ["IF(TRUE,E1)", "#VALUE!"],
    ["E1", "#VALUE!"],
    ["IF(TRUE,C1)", "#VALUE!"],
    ["IF(TRUE,D1)", "#VALUE!"],
    ["TAKE(D1:D3,1)", "#VALUE!"],
    ["DROP(D1:D3,2)", "#VALUE!"],
    ["IF(TRUE,XLOOKUP(1,A1:A3,D1:D3),6)", "#VALUE!"],
    ['IF(TRUE,{"5"})', "#VALUE!"],
    ["IF(TRUE,{TRUE})", "#VALUE!"],
    ["LET(x,,x)", "#VALUE!"],
    ["IF(TRUE,LET(x,,x))", "#VALUE!"],
    ['IF(TRUE,"5")', 2.5],
    ['IF(TRUE," 7 ")', 3.5],
    ["IF(TRUE,A1:A2)", 0.5],
  ];
  cases.forEach(([newX, expected]) => {
    it(`TREND(${KNOWN},${newX}) answers ${String(expected)}`, () => assert.equal(answer(`=TREND(${KNOWN},${newX})`), expected));
  });

  it("reads a catcher's own first argument through the call, as main", () => {
    assert.equal(answer('=TREND({1;2;3},{1;2;3},IFERROR(IF(FALSE,{1,2},{"5"}),{1,2}),FALSE)'), "#VALUE!");
    assert.equal(answer("=TREND({1;2;3},{1;2;3},IFNA(LET(x,,x),A1:B1),TRUE)"), 0);
  });

  it("spills what a choice of a table chooses, as main", () => {
    assert.equal(answer(`=ROWS(TREND(${KNOWN},IF(TRUE,A1:A3)))`), 3);
  });
});
