// Where a reference holding an error may be passed beside `:` (src/engine/errorPassingPermit.ts).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { passesErrorsAround, writesCallsAsTaken } from "../../src/engine/errorPassingPermit.ts";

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

// The counts each call takes, as the registry and IFS's pairs give them, for the calls these cases write.
const COUNTS: Readonly<Record<string, (count: number) => boolean>> = {
  // As registered: the handler, not the bounds, refuses an even count.
  LET: (count) => count >= 3,
  IF: (count) => count >= 2 && count <= 3,
  IFS: (count) => count >= 2 && count % 2 === 0,
  CHOOSE: (count) => count >= 2,
  SWITCH: (count) => count >= 3,
  IFNA: (count) => count === 2,
  NOT: (count) => count === 1,
};
const takesArguments = (name: string, count: number): boolean => COUNTS[name]?.(count) ?? false;

describe("writesCallsAsTaken", () => {
  it("permits a LET whose every call touches its bracket and is given a count it takes", () => {
    [
      "LET(x,IF(TRUE,B3,A1),x)",
      "LET(x,IFNA(B3,A1),y,x,y)",
      "LET(x,IFS(FALSE,A1,TRUE,B3),x)",
      "LET(x,IF(NOT(FALSE),CHOOSE(2,A1,B3)),x)",
      "LET(x,\tIF(TRUE,\nB3),x)",
    ].forEach((call) => assert.equal(writesCallsAsTaken(call, takesArguments), true, JSON.stringify(call)));
  });

  it("refuses a name spaced from its bracket, a miscounted call, an unknown call or no call", () => {
    [
      "LET(x,IF (TRUE,B3,A1),x)",
      "LET (x,IF(TRUE,B3),x)",
      "LET(x,A2,LET\t(y,A1,A3))",
      "LET(x,IF(TRUE,B3,A1,A2),x)",
      "LET(x,IFS(TRUE,B3,FALSE),x)",
      "LET(x,IFNA(B3),x)",
      "LET(x,IF(TRUE,B3),x,1)",
      "LET(x,IF(TRUE,A3,LET(y,A1,y,1)),x)",
      "LET(x,FOO(B3),x)",
      "",
    ].forEach((call) => assert.equal(writesCallsAsTaken(call, takesArguments), false, JSON.stringify(call)));
  });

  it("reads a spaced bracket inside text as text", () => {
    assert.equal(writesCallsAsTaken('LET(x,IF(TRUE,B3,"a (b"),x)', takesArguments), true);
  });
});
