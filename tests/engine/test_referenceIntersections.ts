// The intersection operator, a space between two written references: their overlap as a reference, #NULL!
// where they do not overlap, #REF! where they name different sheets, a reference in brackets that only group as
// itself; any other space left as written.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { areaText, intersectedArea, withIntersectionsWritten, writtenArea, type WrittenArea } from "../../src/engine/referenceIntersections.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "../../src/engine/excelGrid.ts";
import { valueBelow } from "./formulaAnswers.ts";

const SHEET = "Sheet1";
const area = (text: string): WrittenArea | null => writtenArea(formulaTokens(text));
const areaOf = (text: string): WrittenArea => {
  const read = area(text);
  assert.ok(read, text);
  return read;
};
const intersected = (left: string, right: string): string => {
  const result = intersectedArea(areaOf(left), areaOf(right), SHEET);
  return typeof result === "string" ? result : areaText(result);
};

describe("writtenArea", () => {
  it("reads cells, ranges, whole columns and rows, with or without a sheet", () => {
    assert.deepEqual(area("B2"), { sheet: null, kind: "cell", top: 2, bottom: 2, left: 1, right: 1 });
    assert.deepEqual(area("$C$3:a1"), { sheet: null, kind: "cell", top: 1, bottom: 3, left: 0, right: 2 });
    assert.deepEqual(area("B:D"), { sheet: null, kind: "column", top: 1, bottom: EXCEL_ROWS, left: 1, right: 3 });
    assert.deepEqual(area("$2:3"), { sheet: null, kind: "row", top: 2, bottom: 3, left: 0, right: EXCEL_COLUMNS - 1 });
    assert.deepEqual(area("Sheet2!A1:B2"), { sheet: "Sheet2", kind: "cell", top: 1, bottom: 2, left: 0, right: 1 });
    assert.equal(area("'My data'!B:B")?.sheet, "'My data'");
    assert.deepEqual(area("A1:B2:C5"), { sheet: null, kind: "cell", top: 1, bottom: 5, left: 0, right: 2 });
    assert.deepEqual(area("XFD1048576"), { sheet: null, kind: "cell", top: EXCEL_ROWS, bottom: EXCEL_ROWS, left: EXCEL_COLUMNS - 1, right: EXCEL_COLUMNS - 1 });
  });

  it("is null for anything that writes no area", () => {
    [
      "",
      "B",
      "2",
      "TRUE",
      "A1:B",
      "A1:2",
      "XFE1",
      "A1:XFE2",
      "A1048577",
      "Jan:Mar!A1",
      "'Jan:Mar'!A1",
      "'Jan:Mar'!A1:B2",
      "#REF!",
      "1.5",
      "A1:",
      ":A1",
      "A1!B2!C3",
      "Sheet2!",
      "x",
    ].forEach((text) => assert.equal(area(text), null, text));
  });
});

describe("intersectedArea", () => {
  it("is the overlap of two areas", () => {
    assert.equal(intersected("A1:C3", "B1:B5"), "B1:B3");
    assert.equal(intersected("A1:C3", "A2:E2"), "A2:C2");
    assert.equal(intersected("A1:C3", "C3:E5"), "C3");
    assert.equal(intersected("B:B", "2:2"), "B2");
    assert.equal(intersected("A:C", "B:D"), "B:C");
    assert.equal(intersected("1:5", "3:9"), "3:5");
    assert.equal(intersected("A1:C3", "B:B"), "B1:B3");
    assert.equal(intersected("A1:A1", "A1"), "A1");
  });

  it("is #NULL! where the areas do not overlap", () => {
    assert.equal(intersected("A1:A3", "C1:C3"), "#NULL!");
    assert.equal(intersected("A1:E1", "A3:E3"), "#NULL!");
    assert.equal(intersected("A1", "B2"), "#NULL!");
    assert.equal(intersected("A:A", "B:B"), "#NULL!");
    assert.equal(intersected("1:1", "2:2"), "#NULL!");
  });

  it("keeps the sheet both name, a bare area being on the formula's sheet", () => {
    assert.equal(intersected("Sheet2!A1:C3", "Sheet2!B2"), "Sheet2!B2");
    assert.equal(intersected("sheet2!A1:C3", "Sheet2!B2"), "sheet2!B2");
    assert.equal(intersected("Sheet1!A1:C3", "B2"), "Sheet1!B2");
    assert.equal(intersected("B2", "'Sheet1'!A1:C3"), "'Sheet1'!B2");
  });

  it("is #REF! where the areas name different sheets, before any overlap is judged", () => {
    assert.equal(intersected("Sheet2!A1:C3", "B2"), "#REF!");
    assert.equal(intersected("Sheet2!A1:C3", "Sheet3!B2"), "#REF!");
    assert.equal(intersected("Sheet2!A1", "Sheet3!Z9"), "#REF!");
  });
});

const DEEP_BRACKETS = 20_000;
const CALLED = new Set(["SUM", "LOG10", "ABS", "INDEX", "LAMBDA"]);
const written = (body: string): string => withIntersectionsWritten(body, SHEET, undefined, (name) => CALLED.has(name.toUpperCase()));

describe("withIntersectionsWritten", () => {
  it("writes an intersection of written references as their overlap", () => {
    assert.equal(written("SUM(A1:C3 B1:B5)"), "SUM(B1:B3)");
    assert.equal(written("A1:C3   B2:B2"), "B2");
    assert.equal(written("A1:C3 B1:B5 2:2"), "B2");
    assert.equal(written("SUM(A1:A3 C1:C3)"), "SUM(#NULL!)");
    assert.equal(written("INDEX(A1:C3 B1:B3, 1) + A1:B2 B2"), "INDEX(B1:B3, 1) + B2");
    assert.equal(written("-A1:C3 B2*2"), "-B2*2");
    assert.equal(written("Sheet2!A1:C3 Sheet2!B:B"), "Sheet2!B1:B3");
    assert.equal(written("Sheet2!A1:C3 B2"), "#REF!");
    assert.equal(written("A1:A3 C1:C3 A1"), "#NULL!");
  });

  it("leaves every other space as written", () => {
    [
      "SUM( A1 , B1 )",
      "A1 + B1",
      "A1 +B1",
      "SUM (A1)",
      "A1 SUM(B1)",
      'CONCAT("A1 B1")',
      "A1# B1",
      "A1:B2 B1#",
      "@A1:B2 B1",
      "x y",
      "A1 x",
      "A1\tB1",
      "A1\nB1",
      "1 2",
      "TRUE FALSE",
      "A1 #REF!",
      "{1 2}",
      "LET(a, 1, a + 1)",
      "IF(A1 > 0, B1 , C1)",
      "A3 :C1 B2 : B2",
      "A1:B2 B3 :C4",
      "A1: B1 C1",
      "Sheet2! A1 B1",
      "A1 B1 !C1",
      "@ A1 B1",
      "A1 B1 #",
      "SUM(@  A1:B2 B1)",
    ].forEach((body) => assert.equal(written(body), body, body));
  });
});

describe("withIntersectionsWritten over brackets", () => {
  it("reads a reference in brackets that only group as the reference", () => {
    assert.equal(written("(A2) A1:A3"), "A2");
    assert.equal(written("SUM((A1:B2) (B1:B3))"), "SUM(B1:B2)");
    assert.equal(written("((A1:C3))  ( B2 )"), "B2");
    assert.equal(written("A2 (A1:A3)"), "A2");
    assert.equal(written("A1 (B1)"), "#NULL!");
    assert.equal(written("-(A1:C3) B2*2"), "-B2*2");
    assert.equal(written("(Sheet2!A1:C3) (Sheet2!B:B)"), "Sheet2!B1:B3");
    assert.equal(written("(Sheet2!A1:C3) B2"), "#REF!");
  });

  it("leaves brackets that call, invoke or stand beside @, # or another operator, and a chain with an operand that writes no area as on main", () => {
    [
      "SUM (A1) B1",
      "LOG10 (A3) A1:A3",
      "( A1 )A1",
      "(A1)B1",
      "A1(B1) C1",
      "SUM\t(A1) B1",
      "T[(A1) B1]",
      "[(A1) B1]",
      "[Book]S!A1 (B1)",
      "(A1) B1[abc]",
    ].forEach((body) => assert.equal(written(body), body, body));
    ["A2 (A1:A3)", "x (A1)"].forEach((body) => assert.equal(withIntersectionsWritten(body, SHEET), body, `${body} without the registry`));
    [
      ["ROWS((1) $A$1:B2 B1)", "ROWS((1) B1)"],
      ["(x) A1", "(x) A1"],
      ["((B2)) A:A  (#REF!)", "((B2)) A:A  (#REF!)"],
      ["T[(A1) B1]+(A1:B2) B2", "T[(A1) B1]+B2"],
      ["A1:B2 B2 (A1:B3)", "B2"],
      ["(A1:C3) A1:B2 B2", "B2"],
    ].forEach(([body = "", asOnMain = ""]) => assert.equal(written(body), asOnMain, body));
    ["SUM(A1) B1", "LAMBDA(x,x)(A1) B1", "A1 (A1)(B1)", "@(A1:B2) B1", "(A1:B2)# B1", "(A1)% B1", "(A1)+(B1)", "(A1 + B1) C1"].forEach((body) =>
      assert.equal(written(body), body, body),
    );
  });

  it("reads a bracketed chain written as its overlap as an operand in turn", () => {
    assert.equal(written("SUM((A1 A1:B2) A1)"), "SUM(A1)");
    assert.equal(written("SUM(A1 (A1:B2 A1))"), "SUM(A1)");
    assert.equal(written("(A1:B2 B1:B3) B2:C3"), "B2");
    assert.equal(written("SUM(((A1:C3 B1:C3) (A2:C3 A1:B3)) B2)"), "SUM(B2)");
    assert.equal(written("SUM((A1 B1) C1)"), "SUM(#NULL!)");
    assert.equal(written("SUM((A1 B1))"), "SUM((#NULL!))");
  });

  it("writes a reference under brackets deeper than the call stack goes", () => {
    const depth = DEEP_BRACKETS;
    assert.equal(written(`SUM(${"(".repeat(depth)}A1:B2${")".repeat(depth)} B2)`), "SUM(B2)");
  });
});

describe("withIntersectionsWritten over a chain with a bracketed chain in it", () => {
  it("intersects a chain with a bracketed chain in it left to right, its first error answering", () => {
    assert.equal(written("SUM((A1 A1) B1 Sheet2!A1)"), "SUM(#NULL!)");
    assert.equal(written("SUM((A1 A1) Sheet2!A1 Sheet2!B1)"), "SUM(#REF!)");
    assert.equal(written("SUM(A1 (Sheet2!A1 Sheet2!A1) B1)"), "SUM(#REF!)");
  });

  it("keeps a spaced call's brackets a call after the chain before it is written", () => {
    assert.equal(written("SUM(A1 A1:LOG10 (A1))"), "SUM(A1 (A1))");
    assert.equal(written("SUM(A1 A1:LOG10 (B1))"), "SUM(A1 (B1))");
    // A registered name before a spaced bracket is still a cell to a chain on its left, as without the brackets.
    assert.equal(written("SUM((A1 A1) LOG10 (100))"), written("SUM(A1 A1 LOG10 (100))"));
  });

  it("writes a chain nested in brackets deeper than the call stack goes, in time close to its length", () => {
    const depth = DEEP_BRACKETS;
    assert.equal(written(`SUM(${"(".repeat(depth)}A1${" A1:B2)".repeat(depth)})`), "SUM((A1))");
  });
});

describe("the intersection operator in a sheet", () => {
  const rows = [
    [1, 4, 7, 10],
    [2, 5, 8, 11],
    [3, 6, 9, 12],
  ];

  it("reads the overlap where a reference is read", () => {
    assert.equal(valueBelow(rows, "=SUM(A1:C3 B1:B5)"), 15);
    assert.equal(valueBelow(rows, "=A1:C3 B2"), 5);
    assert.equal(valueBelow(rows, "=ROWS(A1:C3 B2:D2)"), 1);
    assert.equal(valueBelow(rows, "=COLUMNS(A1:C3 B2:D2)"), 2);
    assert.equal(valueBelow(rows, "=AREAS(A1:C3 B2:D4)"), 1);
    assert.equal(valueBelow(rows, "=B:B 2:2"), 5);
  });

  it("answers alike with a reference in brackets that only group", () => {
    [
      ["=(B2) A1:C3", "=B2 A1:C3"],
      ["=SUM((A1:C3) (B1:B5))", "=SUM(A1:C3 B1:B5)"],
      ["=SUM(((A1:C3)) ( B:B ) (2:2))", "=SUM(A1:C3 B:B 2:2)"],
      ["=B2 (A1:C3)", "=B2 A1:C3"],
      ["=(A1) (B1)", "=A1 B1"],
      ["=SUM((A1 A1:B2) A1)", "=SUM(A1 A1:B2 A1)"],
      ["=SUM((A1:B2 B1:B3) B2:C3)", "=SUM(A1:B2 B1:B3 B2:C3)"],
      ["=(A1:B2 B1:B3) B2:C3", "=A1:B2 B1:B3 B2:C3"],
      ["=SUM((A1 B1) C1)", "=SUM(A1 B1 C1)"],
    ].forEach(([bracketed = "", plain = ""]) => assert.equal(valueBelow(rows, bracketed), valueBelow(rows, plain), bracketed));
    assert.equal(valueBelow(rows, "=(B2) A1:C3"), 5);
  });

  it("leaves a function's name before a spaced bracket to the call check, not intersected as a reference", () => {
    assert.equal(valueBelow([[2]], "=LOG10 (A1)"), "#ERROR!");
  });

  it("is #NULL! where the references do not overlap, caught as any error is", () => {
    assert.equal(valueBelow(rows, "=A1 B1"), "#NULL!");
    assert.equal(valueBelow(rows, "=ISERROR(A1:A3 C1:C3)"), true);
    assert.equal(valueBelow(rows, "=IFERROR(A1 B1,99)"), 99);
    assert.equal(valueBelow(rows, "=ERROR.TYPE(A1 B1)"), 1);
  });
});
