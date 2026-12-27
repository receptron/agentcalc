// Which arguments are a range chain waiting on INDEX calls that pick from written references, and where the first stands.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { indexRangeEnd, picksWrittenReference, soleIndexEnd, standsBesideReadEnds, writesLogical } from "../../src/engine/indexRangeEnds.ts";

const spelled = (text: string): string | null => {
  const span = indexRangeEnd(text);
  return span && text.slice(span.start, span.end);
};

describe("indexRangeEnd", () => {
  it("finds the first INDEX call of a chain waiting on INDEX calls each permitted", () => {
    const cases: readonly (readonly [string, string])[] = [
      ["A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))", "INDEX(A1:A4,IF(RAND()<0.5,1,3))"],
      ["INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)):A4", "INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2))"],
      ["INDEX(A1:A4,1):INDEX(A1:A4,RAND()*4)", "INDEX(A1:A4,1)"],
      ["A1:INDEX(A1:B4,RAND()*4):INDEX(A1:B4,1,1):B2", "INDEX(A1:B4,RAND()*4)"],
      ["Sheet2!A1:INDEX(Sheet2!A1:A4,2)", "INDEX(Sheet2!A1:A4,2)"],
      ["A1:INDEX(A1:C4,2,IF(RAND()<0.5,1,3))", "INDEX(A1:C4,2,IF(RAND()<0.5,1,3))"],
      ['A1:INDEX(A1:A4,IF(B1=":",1,2))', 'INDEX(A1:A4,IF(B1=":",1,2))'],
    ];
    cases.forEach(([text, calls]) => assert.deepEqual(spelled(text), calls, text));
  });

  it("finds none in any other text", () => {
    const others = [
      "",
      "A1:A4",
      "INDEX(A1:A4,2)",
      "A1:INDEX(A1:A4,2)+1",
      "A1:5",
      "A1:(1/0)",
      "A1:IF(RAND()<0.5,A1,A3)",
      "A1:OFFSET(A1,2,0)",
      "A1:(INDEX(A1:A4,2))",
      "A1:INDEX({1;2;3},2)",
      "A1:INDEX(A1:A4,{1;2})",
      "A1:INDEX(A1:A4,B1:B2)",
      "A1:INDEX(A1:A4)",
      "A1:INDEX(A1:A4,1,1,1,1)",
      " A1:INDEX(A1:A4,2)",
      "#REF!:INDEX(A1:A4,2)",
      "A1:INDEX(A1:A4,2):OFFSET(A1,1,0)",
      'SUM("A1:INDEX(A1:A4,2)")',
      "A1:INDEX (A1:A4,2)",
      "A1:INDEX(A:A,2)",
      "A1:INDEX((Missing!A:A,A1:A4),1,1,2)",
      "INDEX(A1:A4,2):INDEX({1;2},1)",
    ];
    others.forEach((text) => assert.equal(indexRangeEnd(text), null, text));
  });
});

describe("picksWrittenReference", () => {
  it("permits INDEX over a written reference or union, each area bounded, with positions answering no table", () => {
    ["INDEX(A1:A4,2)", "INDEX((A1:A2,B1:B2),1,1,2)", "index(A1:A9,RAND())", "INDEX(Sheet2!A1:B4,1,2)"].forEach((text) =>
      assert.equal(picksWrittenReference(text), true, text),
    );
  });
  it("refuses any other text", () => {
    [
      "INDEX({1,2},1)",
      "INDEX(A1:A4,{1;2})",
      "INDEX(A1:A4,A1:A2)",
      "INDEX(A1:A4)",
      "INDEX(X,1)",
      "OFFSET(A1,1,0)",
      "INDEX(A1:A4,1)+1",
      "INDEX(A:A,1)",
      "INDEX(1:1,1,1)",
      "INDEX((Missing!A:A,A1:A4),1)",
      "",
    ].forEach((text) => assert.equal(picksWrittenReference(text), false, text));
  });
});

describe("soleIndexEnd", () => {
  const answersAlike = (text: string): boolean => !/RAND|MYDRAW|NOW/i.test(text);
  const sole = (text: string): string | null => {
    const span = soleIndexEnd(text, answersAlike);
    return span && text.slice(span.start, span.end);
  };

  it("takes a chain naming no sheet that ends at one INDEX call drawing at most once", () => {
    [
      ["A1:INDEX(A1:A4,2)", "INDEX(A1:A4,2)"],
      ["A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))", "INDEX(A1:A4,IF(RAND()<0.5,1,3))"],
      ["INDEX(A1:A4,1+INT(2*RAND())):B4", "INDEX(A1:A4,1+INT(2*RAND()))"],
      ["A1:INDEX(A1:A4,CHOOSE(RANDBETWEEN(1,2),1,3E0),1)", "INDEX(A1:A4,CHOOSE(RANDBETWEEN(1,2),1,3E0),1)"],
      ["A1:INDEX(A1:A4,B1+C1)", "INDEX(A1:A4,B1+C1)"],
      ["A1:INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2))", "INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2))"],
      ["A1:INDEX((A1:A4),INT(RAND()))", "INDEX((A1:A4),INT(RAND()))"],
    ].forEach(([text, end]) => assert.equal(sole(text ?? ""), end, text));
  });

  it("refuses any other chain", () => {
    [
      "S!A1:INDEX(A1:A4,2)",
      "A1:INDEX(S!A1:A4,2)",
      "INDEX(A1:A4,1):INDEX(A1:A4,IF(RAND()<0.5,2,4))",
      "A1:INDEX(A1:A4,RAND()+RAND())",
      "A1:INDEX(A1:A4,SUM(A1:INDEX(A1:A4,1+INT(RAND()*2))))",
      "A1:INDEX(A1:A4,ROWS(OFFSET(A1,0,0,1+INT(RAND()*2))))",
      "A1:INDEX(A1:A4,LET(x,RAND(),IF(x<0.5,1,3)))",
      "A1:INDEX(A1:A4,MYDRAW()+RAND())",
      "A1:INDEX(A1:A4,SUM(IF({TRUE;TRUE},IF(RAND()<0.5,1,2),1)))",
      "A1:INDEX(A1:A4,IFERROR(1/{0;0},IF(RAND()<0.5,1,2)))",
      "A1:INDEX(A1:A4,IF(RAND()<1,3,1)+SUM(MAP({1},{1},RANDBETWEEN)))",
      "A1:INDEX(A1:A4,IF(RAND()<1,3,1)+ROWS(MAKEARRAY(1,1,RANDBETWEEN)))",
      "A1:INDEX(A1:A4,IF(B1:B2>0,IF(RAND()<0.5,1,2),1))",
      "A1:INDEX(A1:A4,IF(RAND()<0.5,1,2)+x)",
      "A1:INDEX(A1:A4,IF(RAND()<0.5,1,2)+NOW())",
      "A1:INDEX(A1:A4,2)+1",
      "A1:INDEX((A1:A2,A3:A4),1,1,2)",
      "A1:INDEX((A1:A4),0)",
      "A1:INDEX(A1:A4,1/0,A1:INDEX(A1:A4,2))",
      "A1:INDEX(A1:A4,ROWS(B1:B2))",
      "A1:INDEX(A1:A4,IF(RAND()<1,3,1),TRUE)",
      "A1:INDEX(A1:A4,IF(RAND()<1,3,1),true)",
    ].forEach((text) => assert.equal(sole(text), null, text));
  });
});

describe("standsBesideReadEnds", () => {
  it("permits references, values, draws and number functions", () => {
    ["A1:A4", "B2*2", "RAND()", "ABS(B2)+NA()", '"TRIMRANGE(A1)"', "{1;2}", "Sheet2!A1:A4"].forEach((arg) =>
      assert.equal(standsBesideReadEnds(arg), true, arg),
    );
  });

  it("refuses every other call, a reference call or choice above all", () => {
    [
      "TRIMRANGE(A1:A4)",
      "(TRIMRANGE(A1:A4))",
      "IF(TRUE,A1:A4)",
      "A1:OFFSET(A1,2,0)",
      "A1:INDEX(A1:A4,3)",
      "SUM(A1:A2)",
      "MyFn(1)",
      "A1:OFFSET (A1,2,0)",
      'A1:INDIRECT ("A3")',
    ].forEach((arg) => assert.equal(standsBesideReadEnds(arg), false, arg));
  });
});

describe("writesLogical", () => {
  it("finds a logical literal in any spelling", () => {
    ["TRUE", "true", "A1:INDEX(A1:A4,3,False)", "IF(x,TRUE(),1)"].forEach((text) => assert.equal(writesLogical(text), true, text));
  });

  it("ignores a logical spelled inside a name or a string", () => {
    ["TRUEX", "XTRUE", "A1.TRUE", '"TRUE"', "A1:A4"].forEach((text) => assert.equal(writesLogical(text), false, text));
  });
});
