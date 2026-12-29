// AGGREGATE's reference form binds a calculated argument that can answer only a value as LET binds it, so a text or
// logical it answers is read as a bound value is (`LET(a,IF(TRUE,"2"),AGGREGATE(9,4,A1:A2,a))` is 12), not as one
// written in the call.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { isBoundValue } from "../../src/engine/aggregateDrawnValues.ts";
import { MAX_BRACKET_DEPTH } from "../../src/engine/drawingFallback.ts";
import "../../src/engine/index.ts";

/** What `formula` (no `=`) answers with RAND scripted, and the draws it takes. */
const measured = (formula: string): { answer: unknown; draws: number } => withScriptedDraws([0.1, 0.2, 0.3, 0.4], () => answer(`=${formula}`));

/** `AGGREGATE(f,o,…)` with `arg` written in place of `?`, and the same with `arg` bound by an outer LET. */
const inlineAndBound = (call: string, arg: string): [string, string] => [`=${call.replaceAll("?", arg)}`, `=LET(z,${arg},${call.replaceAll("?", "z")})`];

describe("AGGREGATE over a calculated value", () => {
  it("answers as the argument bound by LET", () => {
    [
      ["AGGREGATE(9,4,A1:A2,?)", 'IFERROR(GCD(1,),"2")', 12],
      ["AGGREGATE(9,4,A1:A2,?)", 'IF(TRUE,"2")', 12],
      ["AGGREGATE(9,4,?,A1:A2)", 'IFS(TRUE,"x")', 12],
      ["AGGREGATE(9,6,A1:A2,?)", 'IF(TRUE,"x")', 12],
      ["AGGREGATE(1,4,A1:A2,?)", 'IF(TRUE,"2")', 6],
      ["AGGREGATE(2,4,A1:A2,?)", "IF(TRUE,TRUE)", 2],
      ["AGGREGATE(3,4,A1:A2,?)", 'IF(TRUE,"")', 3],
      ["AGGREGATE(9,4,A1:A2,?)", 'LET(a,IF(TRUE,"2"),a)', 12],
      ["AGGREGATE(9,4,A1,?,?)", 'UPPER("2")', 1],
      ["AGGREGATE(9,4,A1,?)", 'IF(TRUE,"3",0)', 1],
      ["AGGREGATE(2,4,A1,?)", "NOT(FALSE)", 1],
    ].forEach(([call, arg, expected]) => {
      const [inline, bound] = inlineAndBound(String(call), String(arg));
      assert.equal(answer(bound), expected, bound);
      assert.equal(answer(inline), expected, inline);
    });
  });

  it("keeps the answers a number, an error, a reference or a value written plainly gave", () => {
    [
      ["=AGGREGATE(9,4,A1:A2,IF(TRUE,2))", 14],
      ["=AGGREGATE(9,4,A1:A2,IF(TRUE,NA()))", "#N/A"],
      ["=AGGREGATE(9,6,A1:A2,IF(TRUE,NA()))", 12],
      ["=AGGREGATE(9,4,A1:A2,IF(TRUE,A1))", 13],
      ['=AGGREGATE(9,4,A1:A2,ABS(A1)&"")', 13],
      ['=AGGREGATE(9,4,CELL("contents"),1)', "#VALUE!"],
      ['=AGGREGATE(9,4,IFERROR([SPARKLINE({1,2})],"2"))', "#VALUE!"],
      ['=AGGREGATE(9,4,A1:A2,CHOOSE(1,"x"))', "#VALUE!"],
      ["=AGGREGATE(9,4,A1:A2,2)", "#VALUE!"],
      ['=AGGREGATE(9,4,A1:A2,"2")', "#VALUE!"],
      ['=AGGREGATE(9,4,A1:A2,A1&"")', "#VALUE!"],
      ['=AGGREGATE(14,4,A1:A3,IF(TRUE,"2"))', 11],
    ].forEach(([formula, expected]) => assert.equal(answer(String(formula)), expected, String(formula)));
  });
});

describe("AGGREGATE over a bound value beside a drawing argument", () => {
  it("binds both, as LET binding them in written order", () => {
    [
      ['AGGREGATE(9,4,LET(x,"2",x),IF(RAND()<2,"3"))', 'LET(a,LET(x,"2",x),b,IF(RAND()<2,"3"),AGGREGATE(9,4,a,b))'],
      ['AGGREGATE(9,4,LET(x,"2",x),MAP({1;2},LAMBDA(v,RAND())))', 'LET(a,LET(x,"2",x),b,MAP({1;2},LAMBDA(v,RAND())),AGGREGATE(9,4,a,b))'],
      ["AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(v,RAND())),LET(x,1,x))", "LET(a,MAP({1;2},LAMBDA(v,RAND())),b,LET(x,1,x),AGGREGATE(9,4,A1:A2,a,b))"],
      ['AGGREGATE(9,4,IF(TRUE,"2"),RAND())', 'LET(a,IF(TRUE,"2"),b,RAND(),AGGREGATE(9,4,a,b))'],
    ].forEach(([inline, bound]) => assert.deepEqual(measured(String(inline)), measured(String(bound)), inline));
  });
});

describe("AGGREGATE written with a reference-form function number", () => {
  it("binds its planned arguments before reading the options, as LET binding them", () => {
    [
      ["AGGREGATE(9,4+0*RAND(),ABS(),IF(SUM(),1,2))", "LET(a,ABS(),b,IF(SUM(),1,2),AGGREGATE(9,4+0*RAND(),a,b))"],
      ["AGGREGATE(9,4+0*RAND(),A1:A2,RAND())", "LET(a,RAND(),AGGREGATE(9,4+0*RAND(),A1:A2,a))"],
      ["AGGREGATE(9,99,A1:A2,RAND())", "LET(a,RAND(),AGGREGATE(9,99,A1:A2,a))"],
    ].forEach(([inline, bound]) => assert.deepEqual(measured(String(inline)), measured(String(bound)), inline));
  });

  it("reads the options first where the function number is calculated or names the array form, as on main", () => {
    [
      ["AGGREGATE(9+0,4+0*RAND(),A1:A2,RAND())", 12.2, 2],
      ["AGGREGATE(14,4+0*RAND(),A1:A3,RAND()*3)", "#NUM!", 2],
    ].forEach(([formula, expected, draws]) => assert.deepEqual(measured(String(formula)), { answer: expected, draws }, String(formula)));
  });
});

describe("isBoundValue", () => {
  it("takes a call answering alike that can answer only a value", () => {
    ['IF(TRUE,"2")', 'IFERROR(GCD(1,),"2")', 'ABS(-1)&""', "SEQUENCE(2)", 'LET(a,IF(TRUE,"2"),a)', ' UPPER("x") '].forEach((text) =>
      assert.equal(isBoundValue(text), true, text),
    );
  });

  it("turns away a plain value, a cell read, a reference, a draw, a callback, a chart and a choice that writes a reference", () => {
    [
      "",
      "2",
      '"2"',
      'A1&""',
      'ABS(A1)&""',
      "ISERROR(B2)",
      'LET(x,A1,x&"")',
      "SAMPLE({1;2},1,42)",
      'CELL("contents")',
      'IFERROR(1B2,"2")',
      'IFERROR(1.B2,"2")',
      'IFERROR(1$B$2,"2")',
      'IFERROR(""INDIRECT("B2"),"2")',
      'IFERROR(""CELL("contents"),"2")',
      'IFERROR(""SPARKLINE({1,2}),"2")',
      'IFERROR(.1B2,"2")',
      'IFERROR(.B2,"2")',
      'IFERROR($$B2,"2")',
      'IFERROR(TRUE$B2,"2")',
      'IFERROR([B2],"2")',
      'IFERROR([INDIRECT("B2")],"2")',
      'IFERROR([SPARKLINE({1,2})],"2")',
      "LET(x,1,x1+0)",
      'INFO("directory")&""',
      'T("x")',
      'CHOOSE(1,"x")',
      "ISREF(1)",
      "A1",
      "A1:A2",
      "IF(TRUE,A1)",
      'IF(TRUE,"",A1)',
      "INDEX(A1:A3,2)",
      'IF(RAND()<2,"2")',
      "NOW()",
      'MAP({1;2},LAMBDA(v,v&""))',
      "IF(TRUE,SPARKLINE({1,2}))",
      "IF(TRUE,5,LAMBDA(2))",
      'IF(TRUE,Sheet2!A1&"")',
      'DSUM(A1:B4,1,C1:C2)&""',
      `${"(".repeat(MAX_BRACKET_DEPTH + 1)}IF(TRUE,"2")${")".repeat(MAX_BRACKET_DEPTH + 1)}`,
    ].forEach((text) => assert.equal(isBoundValue(text), false, text));
  });
});
