import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answersAsWritten, drawnChoiceParts, drawsOnlyNumbers } from "../../src/engine/drawnChoiceDecider.ts";

describe("drawsOnlyNumbers", () => {
  it("permits a decider of draws, numbers and operators", () => {
    [
      "RAND()",
      "RAND()<0.5",
      "1+RAND()",
      "RAND()*RAND()",
      "1-RAND()",
      "RANDBETWEEN(1,2)>1",
      "RANDBETWEEN( -1 , 2.5 )",
      "rand()<0.5",
      "RAND()<=0.25",
      "RAND()<>1",
      "RAND() >= 0.5",
    ].forEach((decider) => assert.equal(drawsOnlyNumbers(decider), true, decider));
  });

  it("refuses a decider that draws nothing, reads a cell or name, or calls anything else", () => {
    [
      "",
      "0.5",
      "A1<0.5",
      "RAND()<A1",
      "MYFN()",
      "MAP({1},{2},RANDBETWEEN)",
      "RANDARRAY(2)<0.5",
      "XRAND()<0.5",
      "LET(t,RAND(),t)",
      "IF(RAND()<0.5,A11:A11,A2)",
      'RAND()&"x"',
      "TRUE",
      "RAND()<1E-3",
      "RAND(1)",
      "RAND(1)<0.5",
      "RANDBETWEEN(1)",
      "RANDBETWEEN(1,2,3)",
      "RANDBETWEEN(1,A1)",
      "RANDBETWEEN(1,1+1)",
      "RAND(),1",
      "RAND()+.",
      "RAND()+()",
      "RAND() (1)",
      "RANDBETWEEN(.,2)",
      "RANDBETWEEN(1.,2)",
      "(RAND()<0.5)",
      "-RAND()",
      "RAND()<",
      "RAND()<<1",
      "1..2+RAND()",
      "RAND()RAND()",
      "RAND()<.5",
    ].forEach((decider) => assert.equal(drawsOnlyNumbers(decider), false, decider));
  });
});

describe("drawnChoiceParts", () => {
  it("splits an IF or CHOOSE written against its bracket whose first argument only draws", () => {
    assert.deepEqual(drawnChoiceParts("IF(RAND()<0.5,1,(A1,B1))"), { name: "IF", decider: "RAND()<0.5", rest: ["1", "(A1,B1)"] });
    assert.deepEqual(drawnChoiceParts(" CHOOSE(1+RAND(),ABS,A1) "), { name: "CHOOSE", decider: "1+RAND()", rest: ["ABS", "A1"] });
  });

  it("refuses any other text", () => {
    [
      "IF (RAND()<0.5,1,(A1,B1))",
      "(IF(RAND()<0.5,ABS,(A1,B1)))",
      " (CHOOSE(1+RAND(),ABS,A1)) ",
      "SWITCH(RAND()<0.5,TRUE,A1,0)",
      "IFS(RAND()<0.5,A1,TRUE,(A1,B1))",
      "IF(A1,1,(A1,B1))",
      "IF(MAP({1},{2},RANDBETWEEN),1,(A1,B1))",
      "IF(RAND()<0.5,1,(A1,B1))+1",
      "SUM(RAND())",
      "",
    ].forEach((text) => assert.equal(drawnChoiceParts(text), null, text));
  });
});

describe("answersAsWritten", () => {
  const isFunctionName = (name: string): boolean => ["ABS", "SUM"].includes(name.toUpperCase());

  it("permits literals, references, unions of references and function names", () => {
    ["1", " 2.5 ", ".5", "1E3", '"text"', '"a""b"', "TRUE", "false", "A1", "A1:B3", "(A1,B1)", "((A1,B1),C1)", "Sheet1!A1", "ABS", "sum"].forEach((arg) =>
      assert.equal(answersAsWritten(arg, isFunctionName), true, arg),
    );
  });

  it("refuses every other answer: a call, a draw, a helper, an operator, a name, an error or nothing", () => {
    [
      "",
      "RAND()",
      "SUM(MAP({1},{2},(RANDBETWEEN)))",
      "MAP({1},{2},RANDBETWEEN)",
      "GROUPBY(A1:A2,B1:B2,SUM)",
      "1+1",
      "-1",
      "(1)",
      "{1,2}",
      "x",
      "#REF!",
      "LAMBDA(t,t)",
      "MYFN",
      '"open',
    ].forEach((arg) => assert.equal(answersAsWritten(arg, isFunctionName), false, arg));
  });
});
