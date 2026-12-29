// Which drawing operands are written so they cannot fail (succeedingOperand.ts). The rule lists what is permitted and
// rejects some operands that would never fail, on purpose.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isSucceedingOperand } from "../../src/engine/succeedingOperand.ts";

const PERMITTED: readonly string[] = [
  "SORT(1+0*RAND())",
  "SORT(0*RAND())",
  "sort( 2 + 0 * rand( ) )",
  "SORT(-(0*RAND())*(1))",
  "SORT(+RAND())",
  "SORT(((RAND())))",
  "SORT(1E15*RAND()-.5)",
  "INDEX(1+0*RAND()+{0},1)",
  "INDEX({1;2}+0*RAND(),0)",
  "INDEX(0*RAND()+{0}, 1 )",
  `SORT(${Array.from({ length: 16 }, () => "1").join("*")})`,
];

const REJECTED: readonly string[] = [
  "",
  "RAND()",
  "SORT()",
  "SORT(RAND()/0)",
  "SORT(1/(RAND()<0.5))",
  "SORT(INT(2-2*RAND()))",
  "SORT(RAND()^2)",
  "SORT(RAND()&1)",
  "SORT(1E16*RAND())",
  "SORT(1E999)",
  "SORT(A1+RAND())",
  "SORT(1 2)",
  "SORT(*RAND())",
  "SORT(RAND()*)",
  "SORT(RAND()+)",
  "SORT((RAND())",
  "SORT(RAND()))",
  "SORT(1(2))",
  "SORT(RAND(),1)",
  "SORT({1;2}+{3,4})",
  'SORT({1;"a"}+RAND())',
  "SORT({1;2,3}+RAND())",
  "SORT({1E16}+RAND())",
  "SORT({1;2,RAND()})",
  "SORT({1,2;3,4}+RAND()+{5,6;7,8})",
  `SORT(${"0+".repeat(6500)}1+0*RAND())`,
  "INDEX(1+0*RAND()+{0},2)",
  "INDEX(1+0*RAND()+{0})",
  "INDEX(1+0*RAND()+{0},1,1)",
  "SORTBY(RAND(),1)",
  "ABS(RAND())",
  "SORT(RAND())+1",
  `SORT(${Array.from({ length: 17 }, () => "1").join("*")})`,
];

describe("isSucceedingOperand", () => {
  it("permits SORT and whole-row INDEX over sums of RAND(), bounded literals and one numeric array constant", () => {
    PERMITTED.forEach((operand) => assert.equal(isSucceedingOperand(operand), true, operand));
  });

  it("rejects every other operand", () => {
    REJECTED.forEach((operand) => assert.equal(isSucceedingOperand(operand), false, operand));
  });
});
