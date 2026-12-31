// Where a reference holding an error may be passed beside `:` (src/engine/errorPassingPermit.ts).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { takesArgumentCount } from "../../src/engine/functionArity.ts";
import { takesOwnCount } from "../../src/engine/heldDecisions.ts";
import { MAX_BRACKET_DEPTH } from "../../src/engine/drawingFallback.ts";
import { isPermittedDecidedLet, isPermittedPick, passesErrorsAround } from "../../src/engine/errorPassingPermit.ts";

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

const LET_MOST_ARGUMENTS = 253;
// Deeper than any bracket depth the permit walks, and than the stack would take.
const DEEP = 3000;
// The counts each call takes, as the registry gives them and IFS's pairs, so only the permit's own list refuses a call.
const COUNTS: Readonly<Record<string, (count: number) => boolean>> = {
  LET: (count) => count >= 3 && count <= LET_MOST_ARGUMENTS,
  IF: (count) => count >= 2 && count <= 3,
  IFS: (count) => count >= 2 && count % 2 === 0,
  CHOOSE: (count) => count >= 2,
  SWITCH: (count) => count >= 3,
  IFNA: (count) => count === 2,
  IFERROR: (count) => count === 2,
  AND: (count) => count >= 1,
  OR: (count) => count >= 1,
  NOT: (count) => count === 1,
};
const takesArguments = (name: string, count: number): boolean => COUNTS[name]?.(count) ?? false;
const permits = (call: string): boolean => isPermittedDecidedLet(call, takesArguments);

describe("isPermittedDecidedLet", () => {
  it("permits a LET binding cells, constants, bound names and picks of them, each pick given a count it takes", () => {
    [
      "LET(x,IF(TRUE,B3,A1),x)",
      "LET(x,IFNA(B3,A1),y,x,y)",
      "LET(x,IFS(FALSE,A1,TRUE,B3),x)",
      "LET(x,B1,y,IF(x,CHOOSE(2,A1,$B$3),A2),y)",
      "LET(x,SWITCH(2,1,A1,B3),x)",
      "LET(x,IF(TRUE,IFERROR(C2,B3),1),x)",
      "LET(x, \tIF(TRUE,\nB3) ,x)",
    ].forEach((call) => assert.equal(permits(call), true, JSON.stringify(call)));
  });

  it("refuses a spaced bracket, a miscount, an empty slot, a group, an operator, a nested LET or another call", () => {
    [
      "LET(x,IF (TRUE,B3,A1),x)",
      "LET (x,IF(TRUE,B3),x)",
      "LET(x,IF(TRUE,B3,A1,A2),x)",
      "LET(x,IFS(TRUE,B3,FALSE),x)",
      "LET(x,IFNA(B3),x)",
      "LET(x,IF(TRUE,B3),x,1)",
      `LET(${"x,1,".repeat(126)}y,IF(TRUE,B3,A1),y)`,
      "LET(x,,y,IF(x,B3,A1),y)",
      "LET(x,IF(TRUE,B3,A1),)",
      "LET(x,(B1),y,IF(x,B3,A1),y)",
      "LET(x,IF(A1=0,B3,A1),x)",
      "LET(x,IF(AND(TRUE,TRUE),B3,A1),x)",
      "LET(y,A1,x,IF(TRUE,B3,LET(y,A1,y)),x)",
      "LET(x,IF(NOT(FALSE),B3,A1),x)",
      "LET(x,IF(OR(TRUE,FALSE),B3,A1),x)",
      `LET(x,IF(TRUE,B3,${"IF(TRUE,".repeat(DEEP)}1${")".repeat(DEEP)}),x)`,
      "LET(x,x,x)",
      "LET(x,IF(TRUE,B3,A1),y)",
      "LET(A2,B3,A2)",
      "(LET(x,B3,x))",
      "IF(TRUE,B3,A1)",
      "",
    ].forEach((call) => assert.equal(permits(call), false, JSON.stringify(call)));
  });
});

describe("isPermittedPick", () => {
  const takes = (name: string, count: number): boolean => {
    const definition = functionRegistry.get(name);
    return definition !== undefined && takesArgumentCount(definition, count) && takesOwnCount(name, count);
  };

  it("permits a pick of cells on the grid, logicals and whole numbers, nested picks included", () => {
    [
      "IF(TRUE,A3)",
      "if(A1,A3,B3)",
      "IFS(TRUE,A3)",
      "CHOOSE(2,B1,A3)",
      "SWITCH(1,1,A3)",
      "IFERROR(A3,B1)",
      "IFNA(A3,B2)",
      "IF(TRUE,IF(FALSE,B1,A3))",
      "IF(1,$A$3)",
      "CHOOSE(1,XFD1)",
    ].forEach((call) => assert.equal(isPermittedPick(call, takes), true, call));
  });

  it("permits nesting up to the bracket bound and refuses it past the bound", () => {
    const nested = (depth: number): string => `${"IF(TRUE,".repeat(depth)}A3${")".repeat(depth)}`;
    assert.equal(isPermittedPick(nested(MAX_BRACKET_DEPTH), takes), true);
    assert.equal(isPermittedPick(nested(MAX_BRACKET_DEPTH + 1), takes), false);
  });

  it("refuses any other call, operator, bracket, sheet, name, spacing or argument count", () => {
    [
      "IF(A1=1,A3)",
      "IF(TRUE,(A3))",
      "IF(TRUE,S!A3)",
      "IF (TRUE,A3)",
      "IF(TRUE,A3)+0",
      "IF(TRUE,A3,B1,B2)",
      "IFS(TRUE,A3,FALSE)",
      "CHOOSE(1.5,A3)",
      "IF(TRUE,XFE1)",
      "IF(TRUE,x)",
      "IF(TRUE,A1:A3)",
      "IF(RAND(),A3)",
      "IF(TRUE,INDEX(A1:A3,3))",
      'IF(TRUE,"A3")',
      "INDEX(A1:A3,3)",
      "LET(x,A3,x)",
      "",
    ].forEach((call) => assert.equal(isPermittedPick(call, takes), false, call));
  });
});
