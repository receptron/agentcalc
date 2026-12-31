// Where a drawn decision may be left unheld after another draw and still be drawn once, in its place (heldDecisions.ts).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { drawsScalarOnly, othersReadOnce, standsInReaderOnce } from "../../src/engine/decisionDrawnInPlace.ts";

describe("drawsScalarOnly", () => {
  it("permits RAND and RANDBETWEEN calls among cells, numbers, operators and brackets", () => {
    ["RAND()<0.5", "RAND()", "-RAND()", "rand() < 0.5", "RANDBETWEEN(1,100)>50", "RANDBETWEEN(1,$A$3)>1", "(RAND()+A1)*2>=1", "RAND()<>0.5", "RAND()%"].forEach(
      (decider) => assert.equal(drawsScalarOnly(decider), true, decider),
    );
  });

  it("refuses anything that may answer a table or is not listed", () => {
    [
      "",
      "SORT(RAND())>0.5",
      "RANDARRAY(1)<0.5",
      "SEQUENCE(2,1,RAND())>0.5",
      "RAND()<A1:A2",
      "RAND()<{0.5}",
      "RAND()<S!A1",
      "RAND()<'S'!A1",
      "RAND()<x",
      'RAND()<"a"',
      "RAND()<TRUE",
      "LET(x,RAND(),x)<0.5",
      "ABS(RAND())<0.5",
      "RAND()<#N/A",
      "RAND()&1",
      "@RAND()",
    ].forEach((decider) => assert.equal(drawsScalarOnly(decider), false, decider));
  });
});

describe("standsInReaderOnce", () => {
  it("finds a decision a whole argument of a reader calculating each argument once", () => {
    const at = (formula: string, decision: string): boolean => {
      const start = formula.indexOf(decision);
      return standsInReaderOnce(formula, start, start + decision.length);
    };
    const decision = "IF(RAND()<0.5,A1,B1)";
    ["SUM", "COUNT", "COUNTA", "MAX", "MIN", "AVERAGE", "PRODUCT", "sum"].forEach((name) =>
      assert.equal(at(`${name}(SEQUENCE(2,1,RAND()),${decision})`, decision), true, name),
    );
    assert.equal(at(`SUM(SEQUENCE(2,1,RAND()), ${decision} ,1)`, decision), true);
    assert.equal(at(`SUM(${decision},RAND())`, decision), true);
  });

  it("refuses a decision inside another argument, under any other reader, or beyond the call", () => {
    const at = (formula: string, decision: string): boolean => {
      const start = formula.indexOf(decision);
      return standsInReaderOnce(formula, start, start + decision.length);
    };
    const decision = "IF(RAND()<0.5,A1,B1)";
    [
      `AGGREGATE(9,4,RAND(),${decision})`,
      `ERROR.TYPE(SUM(RAND(),${decision}))`,
      `SUM(RAND(),${decision}*2)`,
      `SUM(RAND(),-${decision})`,
      `SUM(RAND(),A1:${decision})`,
      `SUM(RAND(),SUM(${decision}))`,
      `LET(x,RAND(),SUM(x,${decision}))`,
      `=SUM(RAND(),${decision})`,
      `SUM(RAND(),${decision})+1`,
      `IFERROR(SUM(RAND(),${decision}),0)`,
    ].forEach((formula) => assert.equal(at(formula, decision), false, formula));
    assert.equal(standsInReaderOnce("SUM(1,2)", -1, 3), false);
    assert.equal(standsInReaderOnce("", 0, 0), false);
  });
});

describe("othersReadOnce", () => {
  it("finds every other argument read once where each is a plain draw or a choice deciding by one between plain answers", () => {
    const decision = "IF(RAND()<0.5,A1,B1)";
    const readOnce = (formula: string): boolean => othersReadOnce(formula, [formula.indexOf(decision)]);
    [
      "RAND()",
      "-RAND()*2+A1",
      "RANDBETWEEN(1,10+RAND())",
      "SORT(RAND())",
      "SEQUENCE(2,1,RAND())",
      "A1",
      "TRUE",
      "IF(SORT(RAND()>0.5),1,6)",
      "IFERROR(SORT(RAND()),1)",
      "CHOOSE(RANDBETWEEN(1,2),A1,A2)",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),TAKE(A1:A3,1),6)",
      "IF(SEQUENCE(1,3,RAND())>0.5,INDEX(A1:A3,1),OFFSET(A1,1,0))",
      "IFS(SEQUENCE(2)>RAND(),A1)",
    ].forEach((other) => assert.equal(readOnce(`SUM(${other},${decision})`), true, other));
    assert.equal(readOnce(`SUM(${decision},RAND(),SORT(RAND()))`), true);
  });

  it("refuses any other argument that may be read again, or the formula not one call", () => {
    const decision = "IF(RAND()<0.5,A1,B1)";
    const readOnce = (formula: string): boolean => othersReadOnce(formula, [formula.indexOf(decision)]);
    [
      "RANDARRAY(1,1)",
      "IF(RANDARRAY(1,1)>0.5,1,6)",
      "REDUCE(1,{1},RANDBETWEEN)",
      "LET(x,RAND(),x)",
      "NOW()",
      `RAND()&"x"`,
      "(A1,A2)",
      "((A1,A2))",
      "A1:A3",
      "Sheet2!A1",
      "IF(SORT(RAND()>0.5),TAKE(A1:A3,1),6)",
      "IF(SEQUENCE(1,1,RAND())>0.5,TAKE(A1:A3,1),6)",
      "IFERROR(SORT(RAND()),INDEX(A1,1))",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),IF(RAND()>0.5,1,2),6)",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),SUM(A1),6)",
      "IF(LEFT(RAND(),1),1,6)",
      "XLOOKUP(RAND(),A1:A2,B1:B2)",
      "",
    ].forEach((other) => assert.equal(readOnce(`SUM(${other},${decision})`), false, other));
    assert.equal(othersReadOnce(`SUM(RAND(),${decision})+1`, [11]), false);
    assert.equal(othersReadOnce("", []), false);
  });
});
