import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { writesAnArgumentTwice } from "../../src/engine/repeatedArguments";

describe("writesAnArgumentTwice", () => {
  it("finds an argument that may lift written twice, at any depth and in any case", () => {
    [
      "SUM(SEQUENCE({2}),SEQUENCE({2}))",
      "IF(SEQUENCE({2})=1,SEQUENCE(SORT(2),1,7),sequence(sort(2),1,8))",
      "INDEX(A1:A3,{2})+ABS({2})",
      "SUM(SORT(2)+0,(SORT(2)+0))",
    ].forEach((formula) => assert.equal(writesAnArgumentTwice(formula), true, formula));
  });

  it("passes numbers, strings, names, references and LET held values written twice", () => {
    [
      "SEQUENCE({2},1,1)+SEQUENCE(3,1,1)",
      'IF(A1="x",SEQUENCE({2}),"x")',
      "LET(h,{2},IF(SEQUENCE(h)=1,SEQUENCE(h,1,7),0))",
      "SUM(A1:A3,A1:A3,$B$1,$B$1,TRUE,TRUE,-1.5E+2,-1.5E+2,50%,50%)",
      "SUM(LET.VALUE(1),LET.VALUE(1))",
      "MAX(SEQUENCE(TAKE(SEQUENCE({2},1,2),2)))",
    ].forEach((formula) => assert.equal(writesAnArgumentTwice(formula), false, formula));
  });

  it("ignores an operand spelled inside a string literal", () => {
    assert.equal(writesAnArgumentTwice('SEQUENCE(SORT(2))&LEN("SORT(2)")'), false);
    assert.equal(writesAnArgumentTwice('CONCAT("SORT(2)","SORT(2)")'), false);
  });

  it("reads empty, unpaired and bracket-free formulas without a repeat", () => {
    ["", "1+2", "SUM(", "SUM(1,", ")(", "{1,2}"].forEach((formula) => assert.equal(writesAnArgumentTwice(formula), false, JSON.stringify(formula)));
    assert.equal(writesAnArgumentTwice("SUM(,)"), false);
  });
});
