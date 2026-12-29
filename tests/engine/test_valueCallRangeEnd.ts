// A range argument ending at a call that answers a value is an error whatever the call draws (#316).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { callsNothing, endsAtValueCall, namesOnlyKnownSheets } from "../../src/engine/valueCallRangeEnd.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import "../../src/engine/functions/index.ts";
import { answer, expectAnswers } from "./passedReferenceSheet.ts";

const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);
const SEPARATOR = "|";

/** The draw a trailing RAND() takes after `formula` (with no `=`), an error in it read as 0. */
const drawAfter = (formula: string): string => String(answer(`=IFERROR(${formula},0)&"${SEPARATOR}"&RAND()`)).split(SEPARATOR)[1] ?? "";
const drawAfterWritten = (formula: string): string => String(answer(`=${formula}&"${SEPARATOR}"&RAND()`)).split(SEPARATOR)[1] ?? "";
const FIRST_DRAW = drawAfterWritten("0");
const SECOND_DRAW = drawAfterWritten("0*RAND()");

describe("endsAtValueCall", () => {
  it("finds a range whose calls are built-ins answering a value, on either side, spaced, or beside an engine error", () => {
    ["A1:RAND()", "RAND():A1", " A1 : RANDBETWEEN(1,2) ", "A1:SUM(SAMPLE(A1:A9,1))", "A1:B2:NOW()", "Sheet2!A1:TODAY()", "A1:RAND():#CALC!"].forEach((text) =>
      assert.equal(endsAtValueCall(text, isBuiltIn), true, text),
    );
  });

  it("finds none where a call may answer a reference, a call is a workbook's own, or the text is no whole range", () => {
    [
      "A1:B2",
      "A1:IF(RAND()>2,A2,A3)",
      "A1:IF(RAND()<0.5,NA(),A1):SQRT(-1)",
      "A1:INDEX(A1:A12,RANDBETWEEN(11,12))",
      "A1:OFFSET(A1,RAND(),0)",
      "A1:TAKE(A1:A2,RANDBETWEEN(1,1))",
      "A1:DROP(A1:A3,RANDBETWEEN(1,1))",
      "A1:MYFUNC()",
      "(A1:A2,C1):RAND()",
      "Absent!foo:SQRT(-RAND())",
      "foo:RAND()",
      "SUM(A1:RAND())",
      "A1:RAND()+1",
      "RAND()",
      "",
      "A1:",
    ].forEach((text) =>
      assert.equal(
        endsAtValueCall(text, (name) => name !== "MYFUNC" && isBuiltIn(name)),
        false,
        text,
      ),
    );
  });
});

describe("callsNothing", () => {
  it("is true for a literal, a reference, a name, or a call written in a string", () => {
    ["1", "A1", "$A$1:B2", "TRUE", "x", '"SUM(1)"'].forEach((text) => assert.equal(callsNothing(text), true, text));
  });

  it("is false wherever a call is written, a database function's or a built-in that draws nothing", () => {
    ["SUM(A1)", "ABS(-1)", "DSUM(A1:A2,1,A1:A2)", "IF(1,2)", "1+RAND()"].forEach((text) => assert.equal(callsNothing(text), false, text));
  });
});

describe("namesOnlyKnownSheets", () => {
  const isSheet = (name: string): boolean => ["S", "Sheet2", "My Sheet", "O'S"].includes(name);

  it("accepts text naming known sheets, quoted or not, or none, and a sheet's name in a string", () => {
    [
      "A1:RAND()",
      "Sheet2!A1:RAND()",
      "'My Sheet'!A1:RAND()",
      "A1:SUM(RAND(),S!A1)",
      '"Absent!A1"',
      "",
      "A1:RAND():#CALC!",
      "#REF!:RAND()",
      "A1:RAND():#DIV/0!",
      "'O''S'!A1:RAND()",
    ].forEach((text) => assert.equal(namesOnlyKnownSheets(text, isSheet), true, text));
  });

  it("refuses a missing sheet anywhere, a span of sheets, and a sheet beside ':'", () => {
    [
      "Absent!A:B:RAND()",
      "Absent!1:2:RAND()",
      "S:Absent!A1:RAND()",
      "Absent:Sheet2!A1:RAND()",
      "(Absent!foo+0):SQRT(-RAND())",
      "A1:SUM(RAND(),Absent!A1)",
      "'Absent Sheet'!A1:RAND()",
      "A1:Sheet2!B2:RAND()",
      "'X''S'!A1:RAND()",
      "'Absent:O''S'!A1:RAND()",
      "!A1",
    ].forEach((text) => assert.equal(namesOnlyKnownSheets(text, isSheet), false, text));
  });
});

describe("a range argument ending at a call that draws", () => {
  it("answers as a range ending at any other value does, in COUNTBLANK, the criteria functions and XMATCH", () => {
    expectAnswers([
      ["=COUNTBLANK(A1:RAND())", "#VALUE!"],
      ["=COUNTBLANK(RAND():A1)", "#VALUE!"],
      ["=COUNTBLANK(A1:RANDBETWEEN(1,2))", "#VALUE!"],
      ["=COUNTBLANK(A1:SQRT(-RAND()))", "#NUM!"],
      ["=COUNTBLANK(A1:RAND():#CALC!)", "#VALUE!"],
      ["=COUNTBLANK(A1:RAND():#DIV/0!)", "#VALUE!"],
      ["=COUNTIF(A1:RAND(),1)", "#VALUE!"],
      ["=SUMIF(A1:NOW(),1)", "#VALUE!"],
      ["=COUNTIFS(A1:SUM(RAND(),NA()),1)", "#N/A"],
      ["=XMATCH(1,A1:RAND())", "#VALUE!"],
      ["=COUNTBLANK(A1:0.5)", "#VALUE!"],
    ]);
  });

  it("takes its draw once, in the call's turn, as ROWS does", () => {
    assert.equal(drawAfter("COUNTBLANK(A1:RAND())"), SECOND_DRAW);
    assert.equal(drawAfter("COUNTBLANK(A1:RAND():#DIV/0!)"), SECOND_DRAW);
    assert.equal(drawAfter("COUNTIF(A1:RANDBETWEEN(1,2),1)"), SECOND_DRAW);
    assert.equal(drawAfter("ROWS(A1:RAND())"), SECOND_DRAW);
  });

  it("leaves it to the call where an argument before it may draw or is an error the call answers first", () => {
    assert.equal(drawAfter("MATCH(NA(),A1:RAND(),0)"), FIRST_DRAW);
    assert.equal(answer("=MATCH(IF(RAND()<0.5,NA(),1),A1:RAND(),0)"), answer("=IF(RAND()<0.5,NA(),1)") === 1 ? "#VALUE!" : "#N/A");
    assert.equal(answer("=MATCH(IF(SUM(SAMPLE(A1:A10,1))<90,NA(),1),A1:RAND(),0)"), "#VALUE!");
    assert.equal(drawAfter("MATCH(SUM(SAMPLE(A1:A5,1)),A1:RAND(),0)"), drawAfterWritten("0*RAND()*RAND()"));
    const drawnChoice = answer("=IF(REDUCE(1,{100},RANDBETWEEN)<50,NA(),1)");
    assert.equal(answer("=MATCH(IF(REDUCE(1,{100},RANDBETWEEN)<50,NA(),1),A1:RAND(),0)"), drawnChoice === 1 ? "#VALUE!" : "#N/A");
  });

  it("leaves a range naming a missing sheet to its #REF!, drawing nothing", () => {
    expectAnswers([
      ["=COUNTBLANK(Absent!A1:SQRT(-RAND()))", "#REF!"],
      ["=COUNTIF('Absent Sheet'!A1:RAND(),1)", "#REF!"],
      ["=COUNTIF((Absent!A1):RAND(),1)", "#REF!"],
      ["=COUNTBLANK((Absent!A1,B2):SQRT(-RAND()))", "#REF!"],
      ["=COUNTBLANK(Absent!foo:SQRT(-RAND()))", "#REF!"],
      ["=COUNTBLANK(Absent!A:B:RAND())", "#REF!"],
      ["=COUNTIF(Absent!1:2:RAND(),1)", "#REF!"],
      ["=COUNTBLANK(S:Absent!A1:RAND())", "#REF!"],
      ["=COUNTBLANK((Absent!foo+0):SQRT(-RAND()))", "#REF!"],
      ["=COUNTBLANK('O''S'!A1:SQRT(-RAND()))", "#REF!"],
    ]);
    assert.equal(drawAfter("COUNTBLANK((Absent!A1,B2):SQRT(-RAND()))"), FIRST_DRAW);
    assert.equal(drawAfter("COUNTBLANK(Absent!A:B:RAND())"), FIRST_DRAW);
  });

  it("leaves a range beside a union to the call, drawing as main does whatever the union's size", () => {
    assert.equal(drawAfter("COUNTBLANK((A1:A2,C1):RAND())"), FIRST_DRAW);
    assert.equal(drawAfter("COUNTBLANK((A1:B2,C1):RAND())"), FIRST_DRAW);
  });

  it("leaves a range a call may end at a reference to be read", () => {
    ["=COUNTBLANK(A1:INDEX(A1:A12,RANDBETWEEN(11,12)))", "=COUNTBLANK(A1:IF(RAND()>2,A2,A3))", "=COUNTBLANK(A1:TAKE(A1:A2,RANDBETWEEN(1,1)))"].forEach(
      (formula) => assert.equal(typeof answer(formula), "number", formula),
    );
  });
});

describe("a range argument beside a missing sheet's cell IFERROR catches", () => {
  it("leaves a missing sheet's cell a range operator joins as written, the range end drawing nothing as before (#870)", () => {
    ["COUNTBLANK(Absent!A1:SQRT(-RAND()))", "COUNTBLANK(A1:SUM(RAND(),Absent!A1))", "COUNTBLANK(A1:SUM(RAND(),'O''S'!A1))"].forEach((formula) =>
      assert.equal(drawAfter(formula), FIRST_DRAW, formula),
    );
  });
});

describe("a range argument after an argument that calls anything", () => {
  it("leaves it to the call where an argument before it calls anything, as main does", () => {
    ["XMATCH(SUM(A1),A1:RAND())", "XMATCH(ABS(-1),A1:RAND())", "XMATCH(DSUM(A1:A2,1,A1:A2),A1:RAND())"].forEach((formula) => {
      assert.equal(answer(`=${formula}`), "#N/A", formula);
      assert.equal(drawAfter(formula), FIRST_DRAW, formula);
    });
  });

  it("runs a lookup value's call once", () => {
    const definition = functionRegistry.get("ABS");
    assert.ok(definition);
    const calls: string[] = [];
    functionRegistry.register({ ...definition, handler: (args, context) => (calls.push("ABS"), definition.handler(args, context)) });
    try {
      ["=MATCH(ABS(-1),A1:RAND(),0)", "=XMATCH(ABS(-1),A1:RAND())"].forEach((formula) => {
        calls.length = 0;
        answer(formula);
        assert.deepEqual(calls, ["ABS"], formula);
      });
    } finally {
      functionRegistry.register(definition);
    }
  });
});
