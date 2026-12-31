// Where a reference holding an error may be passed beside `:` (src/engine/errorPassingPermit.ts).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { passesErrorsAround } from "../../src/engine/errorPassingPermit.ts";

const permitted = (around: string): boolean => passesErrorsAround(around, `=${around}`);

describe("passesErrorsAround", () => {
  it("permits a formula of plain readers, cells, numbers and logicals", () => {
    ["A1:A5", "ROWS(A1:A5)", "COUNT(A1:A5,1)", "COUNT(A1:A5,TRUE)", "SUM(A1:A5,B1)"].forEach((around) => assert.equal(permitted(around), true, around));
  });

  it("refuses no range in place, another range end beside a call, a draw, a clock read, a callback, a database function, an unknown name or a `$`", () => {
    assert.equal(passesErrorsAround(null, "=A1"), false);
    [
      "COUNT(A1:A5,RAND())",
      "COUNT(A1:A5,NOW())",
      "COUNT(A1:A5,REDUCE(1,{1},RANDBETWEEN))",
      "COUNT(A1:A5,LAMBDA(x,x)(1))",
      "COUNT(A1:A5,MAP({1},LAMBDA(x,x)))",
      "COUNT(A1:A5,DSUM(B1:B2,1,C1:C2))",
      "COUNT(A1:A5,D)",
      "COUNT(A1:A5,$B$1)",
      "COUNT(A1:A5,A1:LET(x,A3,x))",
      "ROWS(A1:A2)+ROWS(A1:IFERROR(A4,A4))",
    ].forEach((around) => assert.equal(permitted(around), false, around));
  });

  it("refuses an unknown cell formula or one writing a whole row or column, outside its string literals", () => {
    ["=COLUMNS(LET(x,2:2,x):B2)", "=ROWS(LET(x,A:A,y,B2,y):B2)", "=ROWS(A1:IFNA(B3,A1))+0*SUM(C:C)"].forEach((formula) =>
      assert.equal(passesErrorsAround("COLUMNS(A1)", formula), false, formula),
    );
    assert.equal(passesErrorsAround("COLUMNS(A1)", ""), false);
    assert.equal(passesErrorsAround('COUNT(A1,"A:A")', '=COUNT(IFNA(B3,A1):A5,"A:A")'), true);
  });
});
