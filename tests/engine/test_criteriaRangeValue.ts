// A calculated value at a criteria function's range place is read as the one cell its value is, as a name LET binds
// to it: `COUNTIF(ABS(2),">0")` is 1, as `LET(a,ABS(2),COUNTIF(a,">0"))` is.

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
      ["COUNTIF(?,1)", 'IF(TRUE,1,"!")', 1],
      ['AVERAGEIF(?,">0")', "1+0", 1],
      ['SUMIF(A1,">0",?)', "5+0", 5],
      ['COUNTIFS(?,"<>")', 'IF(TRUE,"x")', 1],
      ['COUNTIFS(A1,"<>",?,"<>")', "(5)", 1],
      ['SUMIFS(?,A1,">0")', "ABS(2)", 2],
      ['MAXIFS(A1,?,"<>")', "ABS(2)", 1],
      ["AVERAGEIFS(?,A1,1)", "ABS(2)", 2],
      ["AVERAGEIFS(A1,?,2)", "ABS(2)", 1],
      ['MINIFS(?,A1,"<>")', "-ABS(11)", -11],
    ].forEach(([call, value, expected]) => {
      const [inline, bound] = inlineAndBound(String(call), String(value));
      assert.equal(answer(`=${bound}`), expected, bound);
      assert.equal(answer(`=${inline}`), expected, inline);
    });
  });

  it("keeps a reference, a table, an error, a union, a missing sheet and a calculation reading a cell as before", () => {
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
      ['=COUNTIF(A1+0,">0")', 0],
      ['=COUNTIF(CELL("row"),">0")', 0],
      ['=COUNTIF(TODAY(),">0")', 0],
      ['=COUNTIF(LOG10(10),">0")', 0],
      ['=COUNTIF(IFERROR(1B2,5),">0")', 0],
      ['=COUNTIF(IFERROR(.B2,5),">0")', 0],
      ['=COUNTIF(IFERROR([A1],5),">0")', 0],
    ].forEach(([formula, expected]) => assert.equal(answer(String(formula)), expected, String(formula)));
  });
});

describe("a drawn value at a criteria range place", () => {
  it("draws once and counts the drawn value", () => {
    ['COUNTIF(?,">0")', 'SUMIF(?,">0")', 'SUMIFS(?,A1,">0")'].forEach((call) => {
      const [inline, bound] = inlineAndBound(call, "RAND()");
      assert.deepEqual(measured(inline), measured(bound), inline);
      assert.equal(measured(inline).draws, 1, inline);
    });
  });

  it("counts a drawn value written with an exponent, either sign", () => {
    ['COUNTIFS(?,">0",RAND(),">0")', 'SUMIF(?,">0")']
      .flatMap((call) => ["RAND()/10000000", "RAND()*1E+22"].map((value) => inlineAndBound(call, value)))
      .forEach(([inline, bound]) => assert.deepEqual(measured(inline), measured(bound), inline));
  });

  it("counts a value a LAMBDA call draws, as the LET binding it", () => {
    [
      ['LAMBDA(x,COUNTIF(1+x+0,">0")+0)(RAND())', 'LET(x,RAND(),LET(z,1+x+0,COUNTIF(z,">0"))+0)'],
      ['SUMIF(1+LAMBDA(x,x+0)(RAND())+0,">0")', 'LET(z,1+LAMBDA(x,x+0)(RAND())+0,SUMIF(z,">0"))'],
      ['COUNTIF(LAMBDA(x,x+0)(RAND()),">0")', 'LET(z,LAMBDA(x,x+0)(RAND()),COUNTIF(z,">0"))'],
      ['LET(f,LAMBDA(x,x+0),COUNTIF(f(RAND()),">0"))', 'LET(f,LAMBDA(x,x+0),LET(z,f(RAND()),COUNTIF(z,">0")))'],
      ['LET(f,LAMBDA(x,x+x),COUNTIF(LAMBDA(y,f(RAND()))(1),">0"))', 'LET(f,LAMBDA(x,x+x),LET(z,LAMBDA(y,f(RAND()))(1),COUNTIF(z,">0")))'],
      ['LET(f,LAMBDA(x,y,x+COUNTIF(y,">0")+0),f(0,f(RAND(),A1)))', 'LET(z,RAND()+COUNTIF(A1,">0")+0,0+COUNTIF(z,">0")+0)'],
    ].forEach(([inline = "", bound = ""]) => assert.deepEqual(measured(inline), measured(bound), inline));
  });

  // The evaluator reads a drawn range argument ahead on main too, reading its cells; only how its value counts changes.
  it("counts a drawn value reading a cell, as the LET binding it", () => {
    ['COUNTIF(?,">0")', "SUMIFS(?,A1,1)"].forEach((call) => {
      const [inline, bound] = inlineAndBound(call, "A1+RAND()");
      assert.deepEqual(measured(inline), measured(bound), inline);
    });
  });

  // Left open: the drawn LET's error after an earlier drawn range is read as a cell, where LET answers #DIV/0!.
  it("reads a drawn LET's error after an earlier drawn range as a cell holding it", () => {
    assert.deepEqual(measured("COUNTIFS(RAND(),1,LET(x,RAND(),x/0),1)"), { answer: 0, draws: 2 });
  });
});
