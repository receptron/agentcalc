import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { literallyChosenArgument, literallyChosenReference } from "../../src/engine/functions/literalChoice.ts";
import { takesArgumentCount } from "../../src/engine/functionArity.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import "../../src/engine/functions/index.ts";

const takes = (name: string, count: number): boolean => {
  const definition = functionRegistry.get(name);
  return definition !== undefined && takesArgumentCount(definition, count);
};
const chosen = (text: string): string | null => literallyChosenReference(text, takes);

describe("literallyChosenReference", () => {
  it("names the reference brackets, and IF or CHOOSE decided by a written literal, wrap", () => {
    const cases: readonly (readonly [string, string])[] = [
      ["A1", "A1"],
      [" ( $A$1:B3 ) ", "$A$1:B3"],
      ["((S!D1))", "S!D1"],
      ["IF(TRUE,A1)", "A1"],
      ["if(false,A1,'My Sheet'!B2)", "'My Sheet'!B2"],
      ["IF(2.5,A:A,B1)", "A:A"],
      ["IF(0,A1,1:3)", "1:3"],
      ["IF(.0,A1,B1)", "B1"],
      ["CHOOSE(2,A1,(B1:B4),C1)", "B1:B4"],
      ["IF(TRUE,CHOOSE(1,IF(FALSE,0,(D1))),0)", "D1"],
      ["IF(TRUE,A1,Missing!A1:A2)", "A1"],
      ["CHOOSE(01,A1,B1)", "A1"],
      ["IF(1.23456789012345e-7,B1,A1)", "B1"],
      ["IF(1E2,B1)", "B1"],
      ["CHOOSE(002,A1,B1)", "B1"],
      [`IF(0.${"0".repeat(310)}1,A2,A1)`, "A1"],
    ];
    cases.forEach(([text, reference]) => assert.equal(chosen(text), reference, text));
  });

  it("names nothing a calculation would have to tell, or that is not one reference on the grid", () => {
    const refused = [
      "IF(A1,B1,C1)",
      "IF(1=1,B1)",
      "IF(-1,B1)",
      "IF(+1,B1)",
      "IF(1%,B1)",
      'IF("TRUE",B1)',
      `IF(${"9".repeat(310)},B1)`,
      "IF(1E400,B1)",
      "IF(FALSE,B1)",
      "IF(TRUE,,B1)",
      "IF(TRUE,B1,C1,D1)",
      "CHOOSE(1.5,B1,C1)",
      "CHOOSE(0,B1)",
      "CHOOSE(00,B1)",
      "CHOOSE(3,B1,C1)",
      `CHOOSE(1,${Array.from({ length: 255 }, () => "B1").join(",")})`,
      "IFERROR(1/0,B1)",
      "LET(q,B1,q)",
      'INDIRECT("B1")',
      "SWITCH(1,1,B1)",
      "A1#",
      "XFE1",
      "'S:T'!A1",
      "S:T!A1",
      "A0",
      "(A1,B1)",
      "A1:B2 B1:C3",
      "myName",
      "1",
      "",
    ];
    refused.forEach((text) => assert.equal(chosen(text), null, text));
  });
});

describe("literallyChosenArgument", () => {
  const picked = (text: string): string | null => literallyChosenArgument(text, takes);

  it("is the argument IF or CHOOSE picks by a written literal", () => {
    const cases: readonly (readonly [string, string])[] = [
      ["IF(TRUE,X(1),0)", "X(1)"],
      ["if(1, X(1) )", "X(1)"],
      ["IF(FALSE,0,X)", "X"],
      ["IF(0.5,X)", "X"],
      ["(IF(TRUE,X,0))", "X"],
      ["CHOOSE(2,0,X)", "X"],
      ["IF(TRUE,IF(FALSE,0,X),0)", "IF(FALSE,0,X)"],
    ];
    cases.forEach(([text, expected]) => assert.equal(picked(text), expected, text));
  });

  it("is null where a calculation, a missing argument or a spelling would decide", () => {
    ["IF(A1>0,X,0)", "IF(RAND()<2,X,0)", 'IF("TRUE",X,0)', "IF(-1,X,0)", "IF(,0,X)", "IF(FALSE,X)", "CHOOSE(3,X,0)", "CHOOSE(0,X)"]
      .concat(["CHOOSE(1.0,X,0)", "CHOOSE(1E0,X,0)", "IFS(TRUE,X)", "SWITCH(1,1,X)", "IF (TRUE,X,0)", "IF(TRUE,X,0)+0", "IF(TRUE,X,0,1)", "SUM(1,X)", "X", ""])
      .forEach((text) => assert.equal(picked(text), null, text));
  });
});
