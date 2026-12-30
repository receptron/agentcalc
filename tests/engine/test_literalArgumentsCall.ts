import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasLiteralArgumentsOnly, isLiftedOverNothing, type ScalarCalls } from "../../src/engine/literalArgumentsCall.ts";
import { CALL_NAMES, isPublicBuiltIn } from "../../src/engine/registry.ts";
import { MAX_BRACKET_DEPTH } from "../../src/engine/drawingFallback.ts";
import "../../src/engine/functions/index.ts";
import { internalLiterals } from "../../src/engine/stringLiterals.ts";

describe("hasLiteralArgumentsOnly", () => {
  it("is a call whose every argument is a number or logical literal, or left out", () => {
    ["RANDARRAY(1,1)", "RANDARRAY()", " SEQUENCE(1) ", "SEQUENCE(1,1,-2.5,1E3)", "SEQUENCE(2.,.5)", "RANDARRAY(1,1,0,1,TRUE)", "RANDARRAY(1,,1)"].forEach(
      (call) => assert.equal(hasLiteralArgumentsOnly(call), true, call),
    );
  });
  it("refuses text, well formed or not, whatever its quotes", () => {
    ['TEXTSPLIT("a""b",";")', 'TEXTSPLIT("a,b",",")', 'F(")', 'F("a"")', 'TEXTSPLIT("a""b"&A1,";")'].forEach((call) =>
      assert.equal(hasLiteralArgumentsOnly(internalLiterals(call)), false, call),
    );
  });
  it("is no call with a reference, array, name, call or operator in an argument, and no other text", () => {
    [
      "SEQUENCE({2})",
      "SEQUENCE(A2)",
      "SEQUENCE(A1:A2)",
      "SEQUENCE(ROWS(A1))",
      "SEQUENCE(1+1)",
      "SEQUENCE(x)",
      "SEQUENCE(1)+0",
      "1",
      "",
      "SEQUENCE(",
      "(SEQUENCE(1))",
      "SEQUENCE(1.2.3)",
      `SEQUENCE(${"9".repeat(5000)}x)`,
    ].forEach((text) => assert.equal(hasLiteralArgumentsOnly(text), false, text));
  });
});

const SCALAR_CALLS: ScalarCalls = { permits: isPublicBuiltIn, answersTable: CALL_NAMES.answersTable };

const ADMITTED = [
  "SORT(RAND())",
  "SORT(RAND()*2)",
  "SEQUENCE(1,1,RAND())",
  "RANDARRAY(1,1,0,RANDBETWEEN(1,9))",
  "SORT(ABS(-2))",
  "SORT(-(RAND()+1)%)",
  "SORT(RAND()>0.5)",
  "SORT(RAND()^2)",
  "SORT(RAND()-1)",
  "SORT(RAND()/2)",
  "SORT(RAND()&1)",
  "SORT(RAND()=1)",
  "SORT(RAND()<1)",
  "SORT(RAND()<>1)",
  "SORT(RAND()>=1)",
  "SEQUENCE(1)",
  "RANDARRAY()",
  " SORT(TRUE) ",
  "SORT(IF(TRUE,2))",
  "TRANSPOSE(SUM(1,2))",
];

const REFUSED = [
  "SORT(RAND()+A1)",
  "SORT(x)",
  "SORT({1})",
  'SORT(RAND()&"")',
  "SORT(#N/A)",
  "SORT(RAND() *2)",
  "SORT((1,2))",
  "SORT(SORT(RAND()))",
  "SORT(SEQUENCE(1))",
  "SORT(A1:A2)",
  "SORT(Sheet1!A1)",
  "SORT(@RAND())",
  "SORT(RAND()#)",
  "SORT(MYFN(1))",
  "SORT(RAND ())",
  "SORT(RAND())+0",
  "(SORT(RAND()))",
  "SORT(RAND()",
  "SORT(1))",
  "SORT(1;2)",
  "1",
  "",
];

describe("isLiftedOverNothing", () => {
  it("is a call of literals, operators, brackets and built-in calls answering no table", () => {
    ADMITTED.forEach((call) => assert.equal(isLiftedOverNothing(call, SCALAR_CALLS), true, call));
  });
  it("is no call with a reference, name, array, text, error, space, union or call that may answer a table", () => {
    REFUSED.forEach((text) => assert.equal(isLiftedOverNothing(text, SCALAR_CALLS), false, text));
  });
  it("asks the injected permission and table test of every call, the whole call's table test aside", () => {
    const asked: string[] = [];
    const calls: ScalarCalls = { permits: (name) => name !== "NO", answersTable: (name, call) => asked.push(call) > 0 && name === "T" };
    assert.equal(isLiftedOverNothing("T(F(1),G(H(2)))", calls), true);
    assert.deepEqual(asked, ["F(1)", "G(H(2))", "H(2)"]);
    assert.equal(isLiftedOverNothing("F(T(1))", calls), false);
    assert.equal(isLiftedOverNothing("F(NO(1))", calls), false);
    assert.equal(isLiftedOverNothing("NO(1)", calls), false);
  });
  it("walks a long expression, and nests within Excel's limit only, asking nothing deeper", () => {
    const nested = (depth: number): string => `SORT(${"ABS(".repeat(depth)}1${")".repeat(depth)})`;
    assert.equal(isLiftedOverNothing(`SORT(${Array.from({ length: 4000 }, () => "RAND()").join("+")})`, SCALAR_CALLS), true);
    assert.equal(isLiftedOverNothing(nested(MAX_BRACKET_DEPTH - 1), SCALAR_CALLS), true);
    assert.equal(isLiftedOverNothing(nested(MAX_BRACKET_DEPTH), SCALAR_CALLS), false);
    assert.equal(isLiftedOverNothing(`SORT(${"(".repeat(MAX_BRACKET_DEPTH)}1${")".repeat(MAX_BRACKET_DEPTH)})`, SCALAR_CALLS), false);
    const asked: string[] = [];
    const counting: ScalarCalls = { permits: (name) => asked.push(name) > 0, answersTable: (_name, call) => asked.push(call) < 0 };
    assert.equal(isLiftedOverNothing(nested(3000), counting), false);
    assert.deepEqual(asked, []);
  });
});
