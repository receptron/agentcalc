// A drawing range argument that may answer a table, but whose IF is decided by a written TRUE or FALSE, fails the call
// with the error its selected operand is when that operand is written only in numbers, errors and arithmetic, drawing
// nothing (#644). Every other such argument is read as before.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isScalarCalculation, selectedScalarOperand } from "../../src/engine/selectedScalarOperand.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { valuesOn } from "./formulaAnswers.ts";

const STORED = { name: "S", data: [[{ v: 1 }], [{ v: 2 }], [{ v: 4 }]] };
// The first choice of `IF(RAND()<0.4,{1;2},{3;4})` takes its first table, the second its second.
const SCRIPT = [0.3, 0.8];

/** `formula` (no `=`) answered alone on the formula sheet while RAND answers SCRIPT, and the draws it took. */
const measured = (formula: string): [unknown, number] => {
  const { answer, draws } = withScriptedDraws(SCRIPT, () => valuesOn([STORED], [`=${formula}`])[0]);
  return [answer, draws];
};

const DRAWS = ["RAND()", "RANDBETWEEN(1,100)", "REDUCE(1,{100},LAMBDA(a,b,RANDBETWEEN(a,b)))"];
const erring = (draw: string): string => `IF(TRUE,1/0,IF(${draw}>0,{1;2},1))`;
const TABLES = "IF(RAND()<0.4,{1;2},{3;4})";

describe("a drawing range argument that may answer a table, deciding on a written logical", () => {
  it("fails the call with the error its selected operand is, drawing nothing", () => {
    DRAWS.forEach((draw) => {
      assert.deepEqual(measured(`SUMIF(${erring(draw)},1,${erring(draw)})`), ["#DIV/0!", 0], draw);
      assert.deepEqual(measured(`COUNTBLANK(${erring(draw)})`), ["#DIV/0!", 0], draw);
    });
    assert.deepEqual(measured("COUNTBLANK(IF(FALSE,IF(RAND()>0,{1;2},1),NA()))"), ["#N/A", 0]);
    assert.deepEqual(measured("COUNTBLANK(IF(TRUE,-(2^3)/(1-1),IF(RAND()>0,{1;2},1)))"), ["#DIV/0!", 0]);
    assert.deepEqual(measured("COUNTBLANK(IF(( (TRUE) ),1/0,IF(RAND()>0,{1;2},1)))"), ["#DIV/0!", 0]);
    assert.deepEqual(measured(`COUNTIFS(MAP({1;2},ABS),1,${erring("RAND()")},1)`), ["#DIV/0!", 0]);
    assert.deepEqual(measured("COUNTBLANK(IF(( (FALSE) ),IF(RAND()>0,{1;2},1),NA()))"), ["#N/A", 0]);
  });

  it("keeps an earlier argument's error first", () => {
    assert.deepEqual(measured(`SUMIF(NA(),1,${erring("RAND()")})`), ["#N/A", 0]);
    assert.deepEqual(measured(`SUMIF(${erring("RAND()")},1,NA())`), ["#DIV/0!", 0]);
  });

  // The error reaches a probe around the call, which then reads on: IFERROR's fallback draws in its turn.
  it("answers its error to a probe around the call", () => {
    assert.deepEqual(measured(`ISERROR(COUNTBLANK(${erring("RAND()")}))`), [true, 0]);
    assert.deepEqual(measured(`IFERROR(COUNTBLANK(${erring("RAND()")}),RAND())`), [SCRIPT[0], 1]);
  });

  // Main's answers and draws: the readers still read every operand that is no scalar error.
  it("is read as before where the selected operand is no scalar error", () => {
    const asBefore: readonly (readonly [string, unknown, number])[] = [
      ["COUNTBLANK(IF(TRUE,S!A1:A2,RAND()))", 0, 0],
      ["COUNTBLANK(IF(TRUE,NA ( ),IF(RAND()>0,{1;2},1)))", 0, 0],
      // Blank cells beside the formula's own cell, picked through the drawing IF.
      ["COUNTBLANK(IF(TRUE,A2:A3,IF(RAND()>0,{1;2},1)))", 2, 0],
      ["COUNTBLANK(IF(TRUE,TAKE(A2:A3,1),IF(RAND()>0,{1;2},1)))", 1, 0],
      ["COUNTBLANK(IF(TRUE,XLOOKUP(1,{1;2},A2:A3),IF(RAND()>0,{1;2},1)))", 1, 0],
      ["COUNTBLANK(IF(TRUE,TAKE(S!A1:A2,1),RAND()))", 0, 0],
      ["COUNTBLANK(IF(TRUE,XLOOKUP(1,{1;2},S!A1:A2),RAND()))", 0, 0],
      ["COUNTBLANK(IF(TRUE,SEQUENCE(0),RAND()))", 0, 0],
      ["COUNTBLANK(IF(TRUE,{1;2}/0,RAND()))", 0, 0],
      ["SUMIF(IF(TRUE,{1;2},RAND()),1,{5;6})", 5, 0],
      ["COUNTBLANK(IF(TRUE,5,IF(RAND()>0,{1;2},1)))", 0, 0],
      ["COUNTBLANK(IF(RAND()>0,1/0,{1;2}))", 0, 1],
      [`SUMIF(${TABLES},1,${TABLES})`, 3, 2],
      ["COUNTBLANK(IF(TRUE,IF(RAND()<0.4,RAND(),0),{1;2}))", 0, 1],
    ];
    asBefore.forEach(([formula, expected, draws]) => assert.deepEqual(measured(formula), [expected, draws], formula));
  });
});

describe("selectedScalarOperand", () => {
  it("selects a scalar calculation from a whole IF deciding on a written logical", () => {
    const selected: readonly (readonly [string, string])[] = [
      ["IF(TRUE,1/0,RAND())", "1/0"],
      ["IF(false,{1},NA())", "NA()"],
      ["(IF((TRUE),#N/A,x))", "#N/A"],
      ["IF(( (TRUE) ),1/0,x)", "1/0"],
      ["IF(TRUE,-(1.5E3+.5)^2/0%,y)", "-(1.5E3+.5)^2/0%"],
      ["IF(TRUE, #DIV/0! ,y)", "#DIV/0!"],
      ["IF(TRUE,na( ),y)", "na( )"],
    ];
    selected.forEach(([text, operand]) => assert.equal(selectedScalarOperand(text), operand, text));
  });

  it("selects nothing from any other text", () => {
    const refused = [
      "IF(TRUE,A1,1)",
      "IF(TRUE,{1;2}/0,1)",
      "IF(TRUE,SEQUENCE(0),1)",
      "IF(TRUE,E,1)",
      "IF(TRUE,1E,1)",
      "IF(TRUE,A1/0,1)",
      "IF(TRUE,,1)",
      "IF(TRUE,-,1)",
      'IF(TRUE,"#N/A",1)',
      "IF(TRUE,NA(1),1)",
      "IF(TRUE,X.NA(),1)",
      "IF(TRUE,NA (),1)",
      "IF(TRUE,RAND()/0,1)",
      "IF(TRUE,1/0)",
      "IF(TRUE,1/0,2,3)",
      "IF(1,1/0,2)",
      "IF(RAND()>0,1/0,2)",
      "IFS(TRUE,1/0)",
      "IF(TRUE,1/0,2)+1",
      "MYIF(TRUE,1/0,2)",
      "",
    ];
    refused.forEach((text) => assert.equal(selectedScalarOperand(text), null, text));
  });

  it("reads a scalar calculation as only numbers, errors, NA() and arithmetic", () => {
    assert.equal(isScalarCalculation("1+#REF!*NA()"), true);
    ["", " ", "()", "1:2", "1,2", "1&2", "1=1", "TRUE", "A1"].forEach((operand) => assert.equal(isScalarCalculation(operand), false, operand));
  });
});
