import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withSliceRangeEndsWritten } from "../../src/engine/sliceRangeEnds.ts";
import type { MemberReading } from "../../src/engine/unionSliceMembers.ts";
import { valueBelow } from "./formulaAnswers.ts";

const READING: MemberReading = {
  referenceOf: (call) => ({ "TAKE(A1:A2,1)": "A1", "DROP(A1:A2,1)": "A2", "TAKE(S!A1:A2,2)": "S!A1:A2", "TAKE(A1:A2,0)": null })[call] ?? null,
  reachesOwnCell: (reference) => reference === "A1:A4",
};

describe("withSliceRangeEndsWritten", () => {
  it("writes a range end that is a literal TAKE or DROP call as its reference", () => {
    [
      ["=SUM(TAKE(A1:A2,1):A3)", "=SUM(A1:A3)"],
      ["=SUM(A3:DROP(A1:A2,1))", "=SUM(A3:A2)"],
      ["=SUM(TAKE(A1:A2,1):DROP(A1:A2,1))", "=SUM(A1:A2)"],
      ["=SUM(TAKE(S!A1:A2,2):A3)", "=SUM(S!A1:A2:A3)"],
      ["=SUM( TAKE(A1:A2,1) :A3)", "=SUM( A1 :A3)"],
      ['=SUM(TAKE(A1:A2,1):A3)&"TAKE(A1:A2,1):A3"', '=SUM(A1:A3)&"TAKE(A1:A2,1):A3"'],
    ].forEach(([formula = "", written]) => assert.equal(withSliceRangeEndsWritten(formula, READING), written, formula));
  });

  it("leaves any other range end, a slice not beside ':' and a formula binding the name as written", () => {
    [
      "=SUM(TAKE(A1:A2,0):A3)",
      "=SUM(TAKE(A1:A4,1):A3)",
      "=SUM(TAKE(A1:A2,1+0):A3)",
      "=SUM(INDEX(A1:A2,1):A3)",
      "=SUM(TAKE(A1:A2,1))",
      "=SUM(TAKE(A1:A2,1),A3)",
      "=LET(TAKE,LAMBDA(x,y,A1),SUM(TAKE(A1:A2,1):A3))",
      "=SUM(A1:A3)",
      "",
    ].forEach((formula) => assert.equal(withSliceRangeEndsWritten(formula, READING), formula, formula));
  });
});

const ROWS = [[2], [5], [7]];
const answer = (formula: string): unknown => valueBelow(ROWS, `=${formula}`);

describe("a range ending at a slice in a sheet", () => {
  it("answers as the range written with the slice's reference (#574)", () => {
    [
      ["TAKE(A1:A2,1)", "A1"],
      ["TAKE(A1:A2,-1)", "A2"],
      ["DROP(A1:A2,1)", "A2"],
      ["TAKE(A1:A2,2)", "A1:A2"],
      ["(TAKE(A1:A2,1))", "A1"],
    ].forEach(([slice = "", written = ""]) =>
      ["SUM(X:A3)", "COUNT(X:A3)", "ROWS(X:A3)", "SUM(A3:X)", "ISREF(X:A3)", "SUM((X:A3,A1))"].forEach((form) =>
        assert.deepEqual(answer(form.replace("X", slice)), answer(form.replace("X", written)), form.replace("X", slice)),
      ),
    );
  });

  it("reads both ends as slices, and leaves a calculated position or a source holding the own cell to the call", () => {
    assert.equal(answer("SUM(TAKE(A1:A2,1):DROP(A2:A3,1))"), answer("SUM(A1:A3)"));
    // Main's answers: a calculated position or a source holding the formula's own cell is left to the call.
    [
      ["SUM(TAKE(A1:A2,1+0):A3)", "#VALUE!"],
      ["SUM(TAKE(A1:A4,1):A3)", "#REF!"],
    ].forEach(([formula = "", expected]) => assert.equal(answer(formula), expected, formula));
  });
});
