import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { drawnChoiceParts, drawsOnlyNumbers } from "../../src/engine/drawnChoiceDecider.ts";

describe("drawsOnlyNumbers", () => {
  it("permits a decider of draws, numbers and operators", () => {
    ["RAND()", "RAND()<0.5", "1+RAND()", "RAND()*RAND()", "1-RAND()", "RANDBETWEEN(1,2)>1", "(rand()<0.5)", "RAND() >= 0.5"].forEach((decider) =>
      assert.equal(drawsOnlyNumbers(decider), true, decider),
    );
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
