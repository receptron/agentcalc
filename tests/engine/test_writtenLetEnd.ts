import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mayWriteLetBeside, mayWriteLetInPlace } from "../../src/engine/writtenLetEnd.ts";

const FUNCTION_NAMES = new Set(["RAND", "LHS", "N", "INDEX", "SUM", "IF", "LET", "CHOOSE", "SPARKLINE", "DATEPARSE", "REDUCE", "LAMBDA", "TRUE", "FALSE"]);
const isFunctionName = (name: string): boolean => FUNCTION_NAMES.has(name.toUpperCase());

describe("mayWriteLetInPlace", () => {
  it("permits choosing and logical calls over cells, logicals, numbers and bound names", () => {
    [
      "LET(x,IF(TRUE,C1,A1),x)",
      "LET(x,IFERROR(C1,5),x)",
      "LET(x,CHOOSE(2,A1,A2),y,x,y)",
      "LET(x,IF(TRUE,A$2,$A2),x)",
      "LET(x,IFS(AND(A1>0,NOT(FALSE)),$A$2),x)",
      "LET(x,B2,LET(y,x,y))",
      "let(x, if(true, a2, a1), x)",
    ].forEach((text) => assert.equal(mayWriteLetInPlace(text, isFunctionName), true, text));
  });

  it("refuses any other call, a name it does not bind, a function's name, text, arithmetic, a range and a sheet", () => {
    [
      "LET(x,IF(RAND()>0,A2,A1),x)",
      "LET(x,IF(REDUCE(1,{1},LHS)>0,A2,A3),x)",
      "LET(LHS,1,x,IF(LHS,A2,A3),x)",
      "LET(n,2,x,CHOOSE(n,A1,A2),x)",
      "LET(k,2,x,CHOOSE(k,A1,A2),x)",
      "LET(x,CHOOSE(B1,A2,A3),x)",
      "LET(x,IF(TRUE,A2,税率),x)",
      "LET(x,IF(TRUE(),A2,A1),x)",
      "LET(x,IF(TRUE,A2,unknown),x)",
      "LET(x,INDEX(A1:A5,2),x)",
      "LET(x,B2,y,INDEX(x:x,1),y)",
      "LET(x,IFERROR(Missing!C1,A2),x)",
      "LET(x,SPARKLINE({1,2}),A2)",
      'LET(x,IF(--"1/2">46200,A2,A3),x)',
      'LET(x,IF(A1="a",A2,A3),x)',
      "LET(x,IF(A1+0>1,A2,A3),x)",
      "LET(x,IF(1/0,C1,A1),x)",
      "LET(f,LAMBDA(x,x),f(A2))",
    ].forEach((text) => assert.equal(mayWriteLetInPlace(text, isFunctionName), false, text));
  });
});

describe("mayWriteLetBeside", () => {
  const answersAlike = (text: string): boolean => !text.includes("RAND");

  it("permits a formula that answers alike and writes no array", () => {
    ["=SUM(A1:\u0000)", "=SUM(A1:\u0000)+ROWS(A1:A3)", '=SUM(A1:\u0000)&"{"'].forEach((text) =>
      assert.equal(mayWriteLetBeside(text, answersAlike), true, text),
    );
  });

  it("refuses a draw elsewhere, an array, or both", () => {
    ["=SUM(A1:\u0000)+SUM(IF(RAND()>0.5,1,A1):A3)", "=SUM({1,\u0000:A5,2})", "=COUNTA({RAND(),\u0000:A5})", "=SUM(A1:\u0000)+SUM({1;2})"].forEach((text) =>
      assert.equal(mayWriteLetBeside(text, answersAlike), false, text),
    );
  });
});
