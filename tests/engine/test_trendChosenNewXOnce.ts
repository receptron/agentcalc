// A choosing call (IF, CHOOSE, IFS, SWITCH, IFERROR, IFNA) of literals and draws as TREND's new x is decided once;
// anything else is read as on main.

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
const SPILL_WIDTH = 3;

/** What `formula` answers in A5. */
function answer(formula: string): CellValue {
  const data = [...DATA.map((row) => [...row]), [{ v: formula }]];
  return new SpreadsheetEngine().calculate({ name: "S", data }).data[FORMULA_ROW]?.[0] ?? null;
}

/** What `formula` spills from A5, row by row. */
function spill(formula: string): CellValue[][] {
  const data = [...DATA.map((row) => [...row]), [{ v: formula }]];
  const rows = new SpreadsheetEngine().calculate({ name: "S", data }).data.slice(FORMULA_ROW);
  return rows.map((row) => row.slice(0, SPILL_WIDTH).filter((cell) => cell !== "" && cell !== null && cell !== undefined)).filter((row) => row.length > 0);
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

describe("TREND's new x, a choosing call of literals and draws, is decided once", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["IF(RAND()<2,5,6)", "2.5"],
    ["CHOOSE(RANDBETWEEN(1,1),5,6)", "2.5"],
    ['IF(RAND()<2,"5",6)', "2.5"],
    ["IF(RAND()<2,TRUE,6)", "0.5"],
    ["IF(RAND()<2,,6)", "0"],
    ["IF(RAND()<2,5)", "2.5"],
    ["IF(RAND()<2,IF(RAND()<2,5,6),6)", "2.5"],
    ["CHOOSE(RANDBETWEEN(1,1),IF(RAND()<2,5,6),6)", "2.5"],
    ["IF(RAND()<2,IFERROR(RAND()*0+5,2),4)", "2.5"],
    ["IF(TRUE,0^0,4)", "error"],
    ["IFERROR(RAND()*0+5,0)", "2.5"],
    ["IFNA(RAND()*0+5,0)", "2.5"],
    ["IFERROR(RAND()/0,5)", "2.5"],
    ["IFNA(IF(RAND()<2,NA(),6),5)", "2.5"],
    ['IFERROR(RAND()/0,"5")', "2.5"],
    ["IFNA(RAND()/0,5)", "error"],
    ["IFS(RAND()<2,5,TRUE,6)", "2.5"],
    ["SWITCH(RANDBETWEEN(1,1),1,5,6)", "2.5"],
    ["iferror(RAND()*0+5,0)", "2.5"],
    ["IF(RAND()<2,SWITCH(1,1,IFNA(NA(),5)),6)", "2.5"],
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
    const choosesFirst = { "<": first < 0.5, ">=": first >= 0.5 };
    Object.entries(choosesFirst).forEach(([comparison, isFirst]) => {
      [
        `IF(RAND()${comparison}0.5,"5",-1)`,
        `IF(RAND()${comparison}0.5,1/0,5)`,
        `IF(TRUE,IFERROR(IF(RAND()${comparison}0.5,5,6),2),4)`,
        `IFERROR(IF(RAND()${comparison}0.5,1/0,6),5)`,
        `IFS(RAND()${comparison}0.5,5,TRUE,6)`,
      ].forEach((newX, form) => {
        const chosen = [isFirst ? "2.5" : "-0.5", isFirst ? "error" : "2.5", isFirst ? "2.5" : "3", isFirst ? "2.5" : "3", isFirst ? "2.5" : "3"][form];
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

  it("spills as main where other operands or a computed range shape the choice", () => {
    const cases: readonly (readonly [string, CellValue[][]])[] = [
      ["IFERROR(A1:INDEX(A1:A3,2),5)", [[0.5], [1]]],
      ["IF(A1:INDEX(A1:A3,2),5,4)", [[2.5], [2.5]]],
      ["IF(LET(x,1,x),5,{1,2})", [[2.5, 2.5]]],
      ["IFERROR(LET(x,1,x),{1,2})", [[0.5, 0.5]]],
      ["IFNA((LET(x,,x)),{1,2})", [[0, 0]]],
      ["IF(1,5,{1,2})", [[2.5]]],
      ["IF(TRUE,0^0,4)", [["#VALUE!"]]],
      ["IF (TRUE,5,6)", [[2.5]]],
      ["CHOOSE (1,5,6)", [[2.5]]],
      ["IF(TRUE,IF (TRUE,5,6),4)", [[2.5]]],
      ["IF(TRUE,IFERROR (5,6),4)", [[2.5]]],
      ["IF(TRUE,IFNA (5,6),4)", [[2.5]]],
      ["IF(TRUE,5,6)+{0,0}", [[2.5, 2.5]]],
    ];
    cases.forEach(([newX, expected]) => assert.deepEqual(spill(`=TREND(${KNOWN},${newX})`), expected, newX));
  });

  it("spills what a choice of a table chooses, as main", () => {
    assert.equal(answer(`=ROWS(TREND(${KNOWN},IF(TRUE,A1:A3)))`), 3);
  });
});
