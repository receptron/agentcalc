// Which cell formulas permit writing the intersections a passed range end makes (endIntersections.ts), and what is
// then written: permitted only for a formula written of letters, digits, `$`, brackets, commas, `:`, spaces and
// comparisons, whose every call is a choosing, logical or plain reader function touching its bracket and every name an
// A1-style cell, a logical or a LET name where its LET makes it visible, with no whole row or column and no grouping
// bracket beside `:`; the write is kept only where it leaves no intersection unwritten.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mayWriteEndIntersections, withEndIntersectionsWritten } from "../../src/engine/endIntersections.ts";

const FUNCTIONS = new Set([
  "SUM",
  "ROWS",
  "IF",
  "IFS",
  "CHOOSE",
  "SWITCH",
  "IFERROR",
  "IFNA",
  "LET",
  "AND",
  "RAND",
  "NOW",
  "LAMBDA",
  "MAP",
  "OFFSET",
  "LOG10",
  "X",
]);
const isFunctionName = (name: string): boolean => FUNCTIONS.has(name.toUpperCase());
const permits = (formula: string): boolean => mayWriteEndIntersections(formula, isFunctionName);

describe("mayWriteEndIntersections", () => {
  it("permits choosing, logical and plain reader calls over cells, logicals and a LET's own names", () => {
    [
      "=ROWS(A1:B2 IF(TRUE,A2):A5)",
      "SUM(A1:B2 LET(v,A2,v):A5)",
      "ROWS(A1:B2 IFERROR($A$2,1):A5)",
      "SUM(A1:B2 (A3:CHOOSE(1,A2,A1)))",
      "SUM(A1:B2 IFS(AND(A1<>1),A2):A5)",
      "ROWS(A1:B2 SWITCH(1,1,A2):A5)",
      "SUM(A1:B2 IFNA(A2,FALSE):A5)",
      "ROWS(A1:B2 LET(v,A2,w,v,w):A5)",
      "ROWS(A1:B2 IF(TRUE,(A2)):A5)",
      "ROWS(A1:B2 IF(TRUE,$A2,A$2):$A$5)",
      "ROWS(A1:B2 IF(1=1,A2,TRUE):A5)",
      "",
    ].forEach((formula) => assert.equal(permits(formula), true, formula));
  });

  it("refuses a draw, the clock, a LAMBDA or helper, a reference call and any call it does not name", () => {
    [
      "ROWS(A1:B2 IF(RAND()<2,A2):A5)",
      "ROWS(A1:B2 IF(NOW()>0,A2):A5)",
      "MAP(1,LAMBDA(v,ROWS(A1:B2 IF(TRUE,A2):A5)))",
      "ROWS(A1:B2 IF(TRUE,OFFSET(A2,0,0)):A5)",
      "ROWS(A1:B2 IF(TRUE,A2):A5)=UNKNOWN(1)",
      "ROWS(A1:B2 A2(A3):A5)",
      "ROWS(IF(TRUE,A2):A5)=SUM(A1 A1:LOG10 (B1))",
      "ROWS(A1:B2 CHOOSE(A1,A2,A3):A5)",
      "ROWS(A1:B2 IF (TRUE,A2):A5)",
      "SUM (A1:B2 IFNA(A2,FALSE):A5)",
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });

  it("refuses any character outside its alphabet: arithmetic, joining, text, a sheet, an array, `@`, `#`, `.` and non-ASCII", () => {
    [
      "ROWS(A1:B2 IF(TRUE,A2):A5)+C1",
      "ROWS(A1:B2 IF(TRUE,A2):A5)-1",
      "ROWS(A1:B2 IF(TRUE,A2):A5)&C1",
      'ROWS(A1:B2 IF("a"="a",A2):A5)',
      "ROWS(A1:B2 IF(TRUE,S!A2):A5)",
      "ROWS(A1:B2 IF(TRUE,A2):A5)=SUM({1})",
      "ROWS(IF(TRUE,A2):A5)=SUM(@A1 A1:A2)",
      "ROWS(A1:B2 IF(TRUE,A1#):A5)",
      "ROWS(A1.:A5 IF(TRUE,A2):A9)",
      "ROWS(A1:B2 LET(é,A2,é):A5)",
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });

  it("refuses a defined name, a LET name spelled as a function's or read outside its scope and an R1C1 cell", () => {
    [
      "ROWS(A1:B2 IF(TRUE,nm):A5)",
      "ROWS(A1:B2 LET(x,A2,y):A5)",
      "ROWS(A1:B2 LET(X,A2,X):A5)",
      "ROWS(A1:B2 X (A2:A5))",
      "SUM(ROWS(A1:B2 IF(TRUE,A2):A5),IF(FALSE,foo,0),LET(foo,1,foo))",
      "ROWS(A1:B2 LET(v,v,v):A5)",
      "ROWS(A1:B2 IF(TRUE,R1C1):A5)",
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });
});

describe("mayWriteEndIntersections over malformed words", () => {
  it("refuses a spaced logical call, a word after a digit, a misplaced anchor and a function-named cell before a spaced bracket", () => {
    [
      "ROWS(A1:B2 IF(TRUE,A2,TRUE ()):A5)",
      "ROWS(A1:B2 IF(TRUE,A2,FALSE ()):A5)",
      "ROWS(A1:B2 IF(TRUE,A2,1foo):A5)",
      "ROWS(A1:B2 IF(TRUE,A2,1RAND()):A5)",
      "ROWS(A1:B2 IF(TRUE,A2,$CHOOSE(A1,A2,A3)):A5)",
      "ROWS(A1:B2 IF(TRUE,A$$2):A5)",
      "ROWS(IF(TRUE,A2):A5)=SUM(A1 A1:LOG10 (B1))",
      "ROWS(A1:B2 IF(TRUE,A2,LET(1foo,1,1foo)):A5)",
      "ROWS(A1:B2 IF(TRUE,A2,LET(A$$2,1,A$$2)):A5)",
      "ROWS(A1:B2 IF(TRUE,A2,LET(R1C1,1,R1C1)):A5)",
      "ROWS(A1:B2 IF(TRUE,A2,LET(A1,1,A1)):A5)",
      "ROWS(A1:B2 IF(TRUE,A2,LET($A$1,1,$A$1)):A5)",
      "ROWS(A1:B2 IF(TRUE,A2,LET(TRUE,1,TRUE)):A5)",
      "ROWS(A1:B2 IF(TRUE,A2,LET(123,1,123)):A5)",
      "ROWS(A1:B2 IF(TRUE,A2,LET(RC1,1,RC1)):A5)",
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });
});

describe("mayWriteEndIntersections over whole lines and grouping", () => {
  it("refuses a whole column or row, whatever its letters name, and a grouped range end", () => {
    [
      "ROWS(A:A IF(TRUE,A2):A9)",
      "ROWS($A:$B IF(TRUE,A2):A9)",
      "COLUMNS(2:2 IF(TRUE,A2):Z2)",
      "COLUMNS($1 : $3 IF(TRUE,A2):Z2)",
      "ROWS(A1:B2 (IF(TRUE,A2):A5 A1:B3):A4)",
      "ROWS(A1:B2 A4: (IF(TRUE,A2):A5 A1:B3))",
      "ROWS(A1:B2 (IF(TRUE,A2)):A4)",
      "ROWS(RC:RC IF(TRUE,A2):RC20)",
      "SUM(ROWS(A:A IF(TRUE,A2):A9),LET(a,1,a))",
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });
});

describe("withEndIntersectionsWritten", () => {
  it("writes the resolved intersections where the cell formula permits it", () => {
    assert.equal(withEndIntersectionsWritten("ROWS(A1:B2 A2:A5)", "=ROWS(A1:B2 IF(TRUE,A2):A5)", "S", isFunctionName), "ROWS(A2)");
    assert.equal(withEndIntersectionsWritten("ROWS(A1:B2 (A3:A2))", "ROWS(A1:B2 (A3:CHOOSE(1,A2,A1)))", "S", isFunctionName), "ROWS(A2)");
    assert.equal(withEndIntersectionsWritten("SUM(C1:D2 A2:A5)", "SUM(C1:D2 IF(TRUE,A2):A5)", "S", isFunctionName), "SUM(#NULL!)");
  });

  it("leaves the resolved text where the formula refuses, an intersection is left unwritten, or the cell or sheet is unknown", () => {
    const resolved = "ROWS(A1:B2 A2:A5)";
    assert.equal(withEndIntersectionsWritten(resolved, "ROWS(A1:B2 IF(RAND()<2,A2):A5)", "S", isFunctionName), resolved);
    const besideCall = "ROWS(IF(TRUE,A1:A2) A2:A5 A3:A4)";
    assert.equal(withEndIntersectionsWritten(besideCall, "ROWS(IF(TRUE,A1:A2) IF(TRUE,A2):A5 A3:A4)", "S", isFunctionName), besideCall);
    const besideRightError = "SUM(ROWS(A1:B2 A2:A5),ROWS(A5:A2 #NULL!))";
    const rightErrorWritten = "SUM(ROWS(A1:B2 IF(TRUE,A2):A5),ROWS(A5:IF(TRUE,A2) A1 B2))";
    assert.equal(withEndIntersectionsWritten(besideRightError, rightErrorWritten, "S", isFunctionName), besideRightError);
    const besideNameError = "SUM(ROWS(A2),ROWS(#NAME? A2:A5))";
    assert.equal(withEndIntersectionsWritten(besideNameError, "SUM(ROWS(A1:B2 IF(TRUE,A2):A5),ROWS(A1:0 A2:A5))", "S", isFunctionName), besideNameError);
    const besideError = "ROWS(#NULL! A2:A5)";
    assert.equal(withEndIntersectionsWritten(besideError, "ROWS(A1:B2 A3:B5 IF(TRUE,A2):A5)", "S", isFunctionName), besideError);
    assert.equal(withEndIntersectionsWritten(resolved, undefined, "S", isFunctionName), resolved);
    assert.equal(withEndIntersectionsWritten(resolved, "ROWS(A1:B2 IF(TRUE,A2):A5)", undefined, isFunctionName), resolved);
  });
});
