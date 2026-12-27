import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mayIntersect, mayWriteLetInPlace } from "../../src/engine/writtenLetEnd.ts";

const FUNCTION_NAMES = new Set(["RAND", "LHS", "N", "INDEX", "SUM", "IF", "LET", "CHOOSE", "SPARKLINE", "DATEPARSE", "REDUCE", "LAMBDA"]);
const isFunctionName = (name: string): boolean => FUNCTION_NAMES.has(name.toUpperCase());

describe("mayWriteLetInPlace", () => {
  it("permits choosing and logical calls over cells, literals and bound names", () => {
    [
      "LET(x,IF(TRUE,C1,A1),x)",
      "LET(x,IFERROR(C1,5),x)",
      "LET(k,2,x,CHOOSE(k,A1,A2),y,x,y)",
      "LET(x,IFS(AND(A1>0,NOT(FALSE)),$A$2),x)",
      'LET(x,IF(A1="a:b!",A2,A3),x)',
      "let(x, if(true, a2, a1), x)",
    ].forEach((text) => assert.equal(mayWriteLetInPlace(text, isFunctionName), true, text));
  });

  it("refuses any other call, a function handed or bound by name, a range and a sheet", () => {
    [
      "LET(x,IF(RAND()>0,A2,A1),x)",
      "LET(x,IF(REDUCE(1,{1},LHS)>0,A2,A3),x)",
      "LET(LHS,1,x,IF(LHS,A2,A3),x)",
      "LET(n,2,x,CHOOSE(n,A1,A2),x)",
      "LET(x,INDEX(A1:A5,2),x)",
      "LET(x,B2,y,INDEX(x:x,1),y)",
      "LET(x,IFERROR(Missing!C1,A2),x)",
      "LET(x,SPARKLINE({1,2}),A2)",
      'LET(x,IF(YEAR(DATEPARSE("5.3","d.m"))>2000,A2,A3),x)',
      "LET(f,LAMBDA(x,x),f(A2))",
      "LET(x,#REF!,A2)",
    ].forEach((text) => assert.equal(mayWriteLetInPlace(text, isFunctionName), false, text));
  });
});

describe("mayIntersect", () => {
  it("finds two operands with only whitespace between them", () => {
    ["ROWS(A1:B2 LET(x,A2,x):A5)", "ROWS(LET(x,A2,x):A5 B1:B2)", "SUM(A1  B1)", "ROWS((A1:B2) (A1))"].forEach((text) =>
      assert.equal(mayIntersect(text), true, text),
    );
  });

  it("finds none beside a bracket, a comma or an operator, or inside a literal", () => {
    ["ROWS( LET(x, IF(TRUE,A2,A1), x):A5)", "A1 + B1", 'SUM(A1,"a b")', "SUM(A1:A5)", ""].forEach((text) => assert.equal(mayIntersect(text), false, text));
  });
});
