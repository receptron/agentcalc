// Which cell formulas permit reading a grouped intersection beside `:` once more (groupedRangeEnds.ts): written only of
// letters, digits, `$`, brackets, commas, `:` and spaces, every word a function's name touching its bracket, a number
// or an A1-style cell, holding a grouping bracket beside `:` around an intersection with no union or call; the second
// read is skipped where the first wrote an error.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { groupsBesideRange, mayReadGroupedRangeEndsAgain, withGroupedRangeEndsRead } from "../../src/engine/groupedRangeEnds.ts";

const FUNCTIONS = new Set(["SUM", "ROWS", "INDEX", "LET", "LOG10", "IF"]);
const isFunctionName = (name: string): boolean => FUNCTIONS.has(name.toUpperCase());
const permits = (formula: string): boolean => mayReadGroupedRangeEndsAgain(formula, isFunctionName);

describe("mayReadGroupedRangeEndsAgain", () => {
  it("permits a grouped intersection beside `:` among cells, numbers and calls touching their brackets", () => {
    [
      "=ROWS((A2:A5 A1:B3):A4)",
      "ROWS(A1:B2 (A2:A5 A1:B3):A4)",
      "=ROWS(A1:B2 ((A2:A5 A1:B3)):A4)",
      "=SUM(A4:(A2:A5 A1:B3))",
      "=SUM(A4: (A2:A5 A1:B3))",
      "=SUM((A2:A5 A1:B3) :A4)",
      "=SUM(($A$2:$A$5 A1:B3):A4)",
      "=sum((a2:a5 a1:b3):a4)",
      "=SUM((A1:B3 (A2:A5)):A4)",
      "=INDEX((A2:A5 A1:B3):A4,2)",
      "=SUM((A2:A5 A1:B3):A4,(A1,A2),LOG10(A1))",
      "=(A2:A5 A1:B3):A4",
    ].forEach((formula) => assert.equal(permits(formula), true, formula));
  });

  it("refuses a formula with no grouped intersection beside `:`", () => {
    [
      "",
      "=",
      "=ROWS(A2:A4)",
      "=ROWS((A2:A3):A4)",
      "=ROWS(( A2:A3 ):A4)",
      "=ROWS((A2:A5 A1:B3))",
      "=ROWS(A1:B2 (A2:A5 A1:B3))",
      "=SUM(A1:A4 (A2:A5 A1:B3))",
      "=SUM(LOG10 (A2:A5 A1:B3):A4)",
      "=SUM(INDEX(A2:A5 A1:B3):A4)",
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });

  it("refuses a union or call inside the group", () => {
    ["=SUM((A1,A2 A1:B3):A4)", "=SUM((INDEX(A1:A3,2) A1:B3):A4)", "=SUM((A2:A5 SUM(A1)):A4)", "=SUM((A2:A5 $A(1)):A4)"].forEach((formula) =>
      assert.equal(permits(formula), false, formula),
    );
  });

  it("refuses an operator, text, sheet, array, `@`, `#`, `!` or a line break anywhere", () => {
    [
      "=ROWS((A2:A5 A1:B3):A4)+0",
      "=ROWS((A2:A5 A1:B3):A4)*1",
      '=ROWS((A2:A5 A1:B3):A4,"a")',
      "=ROWS((S!A2:A5 A1:B3):A4)",
      "=ROWS((A2:A5 A1:B3):A4,{1})",
      "=ROWS((@A2:A5 A1:B3):A4)",
      "=ROWS((A2:A5 A1:B3):A4,#N/A)",
      "=ROWS((A2:A5 A1:B3):A4)>0",
      "=ROWS((A2:A5\nA1:B3):A4)",
      "=ROWS((A2:A5 A1:B3):A4.)",
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });

  it("refuses a word that is no cell, number or function touching its bracket", () => {
    [
      "=ROWS((A:A 2:2):A4)",
      "=ROWS((A2:A5 A1:B3):A4,TRUE)",
      "=LET(x,A1,ROWS((A2:A5 A1:B3):A4))",
      "=ROWS((A2:A5 A1:B3):A4,nm)",
      "=ROWS((A2:A5 A1:B3):A4,R1C1)",
      "=ROWS((A2:A5 A1:B3):A4,XFE1)",
      "=ROWS((A2:A5 A1:B3):A4,A0)",
      "=ROWS((A2:A5 A1:B3):A4,A$$1)",
      "=ROWS((A2:A5 A1:B3):A4,1foo)",
      "=ROWS((A2:A5 A1:B3):A4,LOG10)",
      "=ROWS((A2:A5 A1:B3):A4,SUM (A1))",
      "=ROWS((A2:A5 A1:B3):A4,FOO(A1))",
      "=ROWS((A2:A5 A1:B3):A4,$SUM(A1))",
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });
});

describe("groupsBesideRange", () => {
  it("finds each grouping pair standing beside `:` itself, inner pairs first", () => {
    assert.deepEqual(groupsBesideRange("(A1 B1):A4"), [[0, 6]]);
    assert.deepEqual(groupsBesideRange("A4:((A1 B1))"), [[3, 11]]);
    assert.deepEqual(groupsBesideRange("SUM((A1):(B1))"), [
      [4, 7],
      [9, 12],
    ]);
    assert.deepEqual(groupsBesideRange("A1 (B1) : C1"), [[3, 6]]);
  });

  it("finds no call's brackets, no pair away from `:`, and nothing in unbalanced text", () => {
    assert.deepEqual(groupsBesideRange("SUM(A1):A4"), []);
    assert.deepEqual(groupsBesideRange("$A(1):A4"), []);
    assert.deepEqual(groupsBesideRange("(A1 B1)"), []);
    assert.deepEqual(groupsBesideRange("(A1) B1:A4"), []);
    assert.deepEqual(groupsBesideRange(""), []);
    assert.deepEqual(groupsBesideRange("(("), []);
  });
});

describe("withGroupedRangeEndsRead", () => {
  const marked = (body: string): string => `again(${body})`;

  it("reads the first read again where it holds no error", () => {
    assert.equal(withGroupedRangeEndsRead("ROWS((A2:A3):A4)", marked), "again(ROWS((A2:A3):A4))");
    assert.equal(withGroupedRangeEndsRead("", marked), "again()");
  });

  it("keeps the first read where it wrote an error", () => {
    ["SUM((#NULL!):A4)", "SUM((A2):A4,#REF!)", "SUM(#NAME?)"].forEach((first) => assert.equal(withGroupedRangeEndsRead(first, marked), first));
  });
});
