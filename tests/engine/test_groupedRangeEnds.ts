// Which cell formulas permit reading a grouped intersection beside `:` again (groupedRangeEnds.ts): one reference
// expression, or one plain reader whose every argument is one (A1-style cells, `$`, `:`, spaces and grouping brackets;
// no number, call, union, whole row or column, or bracket touching a `)` before it), holding a grouping bracket
// beside `:` around an intersection and no such bracket inside another; the first read is kept where a read writes an
// error or a third read would change it again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { groupsBesideRange, mayReadGroupedRangeEndsAgain, withGroupedRangeEndsRead, writesFunctionNamedCell } from "../../src/engine/groupedRangeEnds.ts";

const FUNCTIONS = new Set(["SUM", "ROWS", "INDEX", "LET", "LOG10", "IF"]);
const READERS = new Set(["SUM", "ROWS", "COLUMNS", "COUNT", "COUNTA", "AVERAGE", "MIN", "MAX", "PRODUCT"]);
const isFunctionName = (name: string): boolean => FUNCTIONS.has(name.toUpperCase()) || READERS.has(name.toUpperCase());
// The permit's longest body, and an intersection far past it that would overflow the stack were it read.
const LONGEST_PERMITTED_BODY = 1024;
const LONG_OPERANDS = 25_000;
// The most `:` a permitted formula holds.
const MOST_RANGE_COLONS = 12;
const groupedChain = (colons: number): string => `=ROWS(${Array.from({ length: colons + 1 }, () => "(B1 B1)").join(":")})`;
const permits = (formula: string): boolean => mayReadGroupedRangeEndsAgain(formula, { isFunctionName, readers: READERS });

describe("mayReadGroupedRangeEndsAgain: what it permits", () => {
  it("permits a grouped intersection beside `:` in a reference expression, alone or as each argument of a plain reader", () => {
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
      "=SUM((A2:A5 A1:B3):A4,A1,A1 A1:B2,(A1:A2):A3)",
      "=AVERAGE( (A2:A5 A1:B3):A4 , B1 )",
      "=SUM((A1:B2) (A2:A5 A1:B3):A4)",
      "=(A2:A5 A1:B3):A4",
      "=ROWS((A2 : A5 A1:B3):A4)",
      "=ROWS(( A2:A5  A1:B3 ):A4)",
    ].forEach((formula) => assert.equal(permits(formula), true, formula));
  });

  it("permits grouped range ends side by side, and a grouped intersection holding no range end inside it", () => {
    [
      "=SUM(A1,(A2:A5 A1:B3):A4)",
      "=SUM((A1):A2,(A2:A5 A1:B3):A4)",
      "=SUM((A2:A5 A1:B3):(B4 B1:B5),(A1):A2)",
      "=SUM((A1:B3 (A2:A5 A1:A4)):A4)",
      "=SUM((A1:B3 A2:A5):A4,(A1 A1:B2):A2)",
    ].forEach((formula) => assert.equal(permits(formula), true, formula));
  });
});

describe("mayReadGroupedRangeEndsAgain: the shapes it refuses", () => {
  it("refuses a call other than a plain reader, and any call beside `:`", () => {
    [
      "=INDEX((A2:A5 A1:B3):A4,2)",
      "=SUM((A2:A5 A1:B3):A4,LOG10(A1))",
      "=CHOOSE(ROWS((A2:A5 A1:B3):A4),1,2,3)",
      "=IF(1,ROWS((A2:A5 A1:B3):A4))",
      "=SUM(A1:INDEX(A1:A6,ROWS((A2:A5 A1:B3):A4)))",
      "=SUM(A1:A3 (A2:A5 A1:B3):A4:SUM(A5))",
      "=SUM(SUM(A1):(A2:A5 A1:B3))",
      "=SUM(SUM(A1) :(A2:A5 A1:B3))",
      "=SUM((A2:A5 A1:B3):A4,A1: SUM(A2))",
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });

  it("refuses a union, a number, a call in an argument, a bracket touching a `)` before it, and a `,` outside a reader", () => {
    [
      "=SUM((A2:A5 A1:B3):A4 (A2:A3,A5))",
      "=SUM((A2:A3,A5) (A2:A5 A1:B3):A4)",
      "=SUM((A2:A5 A1:B3):A4,(A1,A2))",
      "=SUM(SUM(A1)(A2:A5 A1:B3):A4)",
      "=ROWS(SUM(A1)(A2):(A2:A5 A1:B3):A4)",
      "=SUM(SUM(A1) (A2:A5 A1:B3):A4)",
      "=SUM((A1:B2)(A2:A5 A1:B3):A4)",
      "=(A2:A5 A1:B3):A4,A1",
      "=ROWS((A2:A5 A1:B3):A4 SUM(A1))",
      "=ROWS((A2:A5 A1:B3):A4 (1))",
      "=SUM((A2:A5 A1:B3):A4,COUNT(A1:(SUM(A1))))",
      "=SUM((A2:A5 A1:B3):A4,1)",
      "=SUM((A2:A5 A1:B3):A4,A1,1)",
      "=SUM((A2:A5 A1:B3):A4,MAX(A1))",
      "=SUM((A2:A5 A1:B3):A4,)",
      "=SUM(,(A2:A5 A1:B3):A4)",
      "=SUM((A2:A5 A1:B3):A4))",
      "=SUM(((A2:A5 A1:B3):A4)",
      "=SUM((A2:A5 A1:B3):A4) SUM(A1)",
      "=ROWS((A2:A5 A1:B3):A4 ())",
      "=SUM((A2:A5 A1:B3):A4,A1:)",
      "=SUM(:(A2:A5 A1:B3):A4)",
      "=SUM((A2:A5 A1:B3):A4 :)",
      "=SUM((A2:A5 A1:B3)::A4)",
      "=SUM((A2:A5 A1:B3):A4 ( ))",
      "=SUM((A2:A5 A1:B3):A4 A1A2)",
      "=SUM((A2:A5 A1:B3):A4,(A1)A1)",
      "=((A2:A5 A1:B3):A4",
      "=(A2:A5 A1:B3):A4) (A1",
      "=(A2:A5 A1:B3,:(A2:A5 A1:B3)",
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });

  it("refuses a grouped range end standing inside another group beside `:`", () => {
    [
      "=ROWS(((A2:A5 A1:B3):A4 A1:A5):A6)",
      "=SUM(A6:(A1:A5 (A3 A1:B4):B4))",
      "=SUM(A6:(A1:A5 (A3):B4))",
      "=SUM(((A2):A4 A1:B5):A5)",
      "=SUM((A2:A5 A1:B3):A4,((A2):A4 A1:B5):A5)",
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });
});

describe("mayReadGroupedRangeEndsAgain: what it refuses", () => {
  it("refuses a formula with no grouped intersection beside `:`", () => {
    [
      "",
      "=",
      "=ROWS(A2:A4)",
      "=ROWS((A2:A3):A4)",
      "=ROWS(( A2:A3 ):A4)",
      "=ROWS((A2 : A3):A4)",
      "=ROWS(( A2 :A3 ):A4)",
      "=ROWS(( (A2:A3) ):A4)",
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
});

describe("mayReadGroupedRangeEndsAgain: the words it refuses", () => {
  it("refuses a word that is no cell, or a function other than a plain reader around the whole formula", () => {
    [
      "=ROWS((A:A 2:2):A4)",
      "=ROWS((2:5 1:3):A4)",
      "=SUM((A2:A5 A1:B3):A4,1:2)",
      "=SUM((A2:A5 A1:B3):A4,$1:$2)",
      "=SUM((A2:A5 A1:B3):A4,A:B)",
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
      "=INDEX((A2:A5 A1:B3):A4)",
      "=SUM ((A2:A5 A1:B3):A4)",
      "=FOO((A2:A5 A1:B3):A4,A1)",
      "=IF((A2:A5 A1:B3):A4)",
    ].forEach((formula) => assert.equal(permits(formula), false, formula));
  });
});

describe("mayReadGroupedRangeEndsAgain: how long a formula, and how many `:`, it reads", () => {
  const padded = (length: number): string => `=ROWS((A2:A5 A1:B3):A4${" ".repeat(length - PERMITTED.length)})`;
  const PERMITTED = "ROWS((A2:A5 A1:B3):A4)";

  it("permits up to its longest body and refuses one character more", () => {
    assert.equal(permits(padded(LONGEST_PERMITTED_BODY)), true);
    assert.equal(permits(padded(LONGEST_PERMITTED_BODY + 1)), false);
  });

  it("permits up to its most `:` and refuses one more", () => {
    assert.equal(permits(groupedChain(MOST_RANGE_COLONS)), true);
    assert.equal(permits(groupedChain(MOST_RANGE_COLONS + 1)), false);
  });

  it("refuses a long formula without reading it, a grouped range end or not", () => {
    assert.equal(permits(`=SUM(${"A1 ".repeat(LONG_OPERANDS)}A1)`), false);
    assert.equal(permits(`=SUM((A2:A5 A1:B3):A4 ${"A1 ".repeat(LONG_OPERANDS)}A1)`), false);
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
  // Each read takes one leading `x` off, so `xa` settles at `a` after one read and `xxa` after two.
  const peeled = (body: string): string => body.replace(/^x/, "");

  it("answers the second read where a third read changes nothing", () => {
    assert.equal(withGroupedRangeEndsRead("xa", peeled, isFunctionName), "a");
    assert.equal(withGroupedRangeEndsRead("a", peeled, isFunctionName), "a");
    assert.equal(withGroupedRangeEndsRead("", peeled, isFunctionName), "");
  });

  it("keeps the first read where a third read would change the second", () => {
    assert.equal(withGroupedRangeEndsRead("xxa", peeled, isFunctionName), "xxa");
  });

  it("keeps the first read where it or the second read wrote an error, reading no further after the first", () => {
    const unread = (body: string): string => {
      throw new Error(`read again: ${body}`);
    };
    ["SUM((#NULL!):A4)", "SUM((A2):A4,#REF!)", "SUM(#NAME?)"].forEach((first) => assert.equal(withGroupedRangeEndsRead(first, unread, isFunctionName), first));
    const missed = (body: string): string => (body === "x" ? "#NULL!" : body.replace(/^x/, ""));
    assert.equal(withGroupedRangeEndsRead("x", missed, isFunctionName), "x");
  });

  it("keeps the first read where the second writes a cell a function is named as", () => {
    const bounded = (body: string): string => body.replace("(LOF10):LOG9:LOF9", "LOF9:LOG10");
    assert.equal(withGroupedRangeEndsRead("ROWS((LOF10):LOG9:LOF9 (LOG9))", bounded, isFunctionName), "ROWS((LOF10):LOG9:LOF9 (LOG9))");
  });
});

describe("writesFunctionNamedCell", () => {
  it("finds a cell a function is named as, anchored or not, in either case", () => {
    ["ROWS(LOF9:LOG10)", "SUM(log10)", "SUM($LOG$10:A1)", "LOG10"].forEach((text) => assert.equal(writesFunctionNamedCell(text, isFunctionName), true, text));
  });

  it("passes a call of that function, other cells, names and numbers", () => {
    ["LOG10(A1)", "SUM(LOG10(A1),A2:B3)", "ROWS(LOF9:LOG9)", "SUM(10,X)", "SUM(A1:A2,ROWS)", ""].forEach((text) =>
      assert.equal(writesFunctionNamedCell(text, isFunctionName), false, text),
    );
  });
});
