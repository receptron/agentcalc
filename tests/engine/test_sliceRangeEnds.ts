import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withSliceRangeEndsWritten } from "../../src/engine/sliceRangeEnds.ts";
import type { MemberReading } from "../../src/engine/unionSliceMembers.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

const READING: MemberReading = {
  referenceOf: (call) =>
    ({ "TAKE(A1:A2,1)": "A1", "DROP(A1:A2,1)": "A2", "TAKE(S!A1:A2,2)": "S!A1:A2", "TAKE(A1:A2,2)": "T!A1:A2", "TAKE(A1:A2,0)": null })[call] ?? null,
  reachesOwnCell: (reference) => reference === "A1:A4",
};

describe("withSliceRangeEndsWritten", () => {
  it("writes a range end that is a literal TAKE or DROP call as its reference", () => {
    [
      ["=SUM(TAKE(A1:A2,1):A3)", "=SUM(A1:A3)"],
      ["=SUM(A3:DROP(A1:A2,1))", "=SUM(A3:A2)"],
      ["=SUM(TAKE(A1:A2,1):DROP(A1:A2,1))", "=SUM(A1:A2)"],
      ["=SUM(TAKE(A1:A2,1):A3:DROP(A1:A2,1))", "=SUM(A1:A3:A2)"],
      ["=SUM(A1:A2+TAKE(A1:A2,1):A3)", "=SUM(A1:A2+A1:A3)"],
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
      "=SUM(TAKE(S!A1:A2,2):A3)",
      "=SUM(TAKE(A1:A2,2):A3)",
      "=SUM(T!A1:TAKE(A1:A2,1))",
      "=SUM(TAKE(A1:A2,1):T!A3)",
      "=SUM(TAKE(A1:A2,1):A3 A1:A2)",
      "=SUM(A1:A2 TAKE(A1:A2,1):A3)",
      "=SUM (TAKE(A1:A2,1)):A3",
      "=SUM TAKE(A1:A2,1):A3",
      "=SUM(T!TAKE(A1:A2,1):A3)",
      "=SUM('T x'!DROP(A1:A2,1):A3)",
      "=ROWS((TAKE(A1:A2,1):A3) A1:A2)",
      "=SUM(LET(f,LAMBDA(x,A2),f)(TAKE(A1:A2,1)):A3)",
      "=SUM(LET(f,LAMBDA(x,A2),f)TAKE(A1:A2,1):A3)",
      "=COUNT(1:2:TAKE(A1:A2,1))",
      "=COUNT(TAKE(A1:A2,1):B:B)",
      "",
    ].forEach((formula) => assert.equal(withSliceRangeEndsWritten(formula, READING), formula, formula));
  });

  it("asks for no reference of a call it does not write", () => {
    const asked: string[] = [];
    const recording: MemberReading = { ...READING, referenceOf: (call) => (asked.push(call), READING.referenceOf(call)) };
    ["=SUM(TAKE(A1:A2,1+0):A3)", "=SUM(INDEX(A1:A2,1):A3)", "=SUM(TAKE(A1:A4,1):A3)", "=SUM(TAKE(A1:A2,1))"].forEach((formula) =>
      withSliceRangeEndsWritten(formula, recording),
    );
    assert.deepEqual(asked, []);
  });
});

const ROWS = [[2], [5], [7]];
const answer = (formula: string): unknown => valueBelow(ROWS, `=${formula}`);
/** The column `formula` spills down from below the rows. */
const spilledBelow = (formula: string): unknown[] =>
  new SpreadsheetEngine()
    .calculateWorkbook([{ name: "S", data: [...ROWS, [`=${formula}`]].map((row) => row.map((v) => ({ v }))) }])[0]
    ?.data.slice(ROWS.length)
    .map((row) => row[0]) ?? [];

const OTHER_SHEET = [[20], [50], [70]];

/** What `formula` answers on sheet S beside sheet T, each holding its rows. */
function answerBesideT(formula: string): unknown {
  const sheets = [
    { name: "S", data: [...ROWS, [`=${formula}`]].map((row) => row.map((v) => ({ v }))) },
    { name: "T", data: OTHER_SHEET.map((row) => row.map((v) => ({ v }))) },
  ];
  return new SpreadsheetEngine().calculateWorkbook(sheets)[0]?.data[ROWS.length]?.[0] ?? null;
}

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

  it("leaves a chain with an end on another sheet, or a space beside it, to its own reading, as on main", () => {
    [
      ["SUM(T!A1:TAKE(A2:A3,1))", "#VALUE!"],
      ["SUM(TAKE(T!A1:A2,1):DROP(A2:A3,1))", "#VALUE!"],
      ["SUM(TAKE(T!A1:A2,1):T!A3)", "#VALUE!"],
      ["SUM(TAKE(OFFSET(T!A1,0,0),1):T!A3)", "#VALUE!"],
      ['SUM(T!A1:TAKE(A2,1):INDIRECT("T!A3"))', "#VALUE!"],
      ["SUM(T!TAKE(A1:A2,1):A3)", "#VALUE!"],
    ].forEach(([formula = "", expected]) => assert.equal(answerBesideT(formula), expected, formula));
    [
      ["SUM(TAKE(A1:A2,1):A3 A1:A2)", "#VALUE!"],
      ["SUM(A1:A2 TAKE(A1,1):A3)", "#VALUE!"],
      ["SUM (TAKE(A1:A2,1)):A3", "#VALUE!"],
      ["ROWS((TAKE(A1:A2,1):A3) A1:A2)", "#VALUE!"],
      ["SUM(1:2:TAKE(A1:A2,1))", "#VALUE!"],
    ].forEach(([formula = "", expected]) => assert.equal(answer(formula), expected, formula));
    assert.equal(answer('IF(TRUE,"z""A1:A3 A1:A2",SUM(TAKE(A1,1):A3))'), 'z"A1:A3 A1:A2');
  });

  it("reads a slice a reference call exposes as the range written out, bounded", () => {
    [
      ["ISREF(TAKE(OFFSET(A1,0,0,2,1),2):A3)", "ISREF(A1:A3)"],
      ['AREAS(TAKE(INDIRECT("A1:A2"),2):A3)', "AREAS(A1:A3)"],
      ["SUM(TAKE(A1:A2,2):A3:A1)", "SUM(A1:A3)"],
      ["SUM((TAKE(A1:A2,1)):A3)", "SUM(A1:A3)"],
    ].forEach(([sliced = "", written = ""]) => assert.deepEqual(answer(sliced), answer(written), sliced));
    assert.deepEqual(spilledBelow("TAKE(OFFSET(A1,0,0,2,1),2):A3"), [2, 5, 7]);
  });

  // Main's answer: a slice ending a range inside the right-hand end of another range is not read as a range end.
  it("leaves a slice ending a range nested in another range's right-hand end as written", () => {
    assert.equal(answer("SUM(A1:INDEX(TAKE(A1,1):A3,2))"), "#VALUE!");
  });
});

/** What `formula` answers below the rows and how many draws it takes, RAND answering a script. */
const drawn = (formula: string): unknown => withScriptedDraws([0.3, 0.8], () => valueBelow(ROWS, `=${formula}`));

describe("draws in a range ending at a slice", () => {
  it("draws a calculated position once, and a drawing choice beside a slice as often as written out", () => {
    assert.deepEqual(drawn("SUM(TAKE(A1:A2,1+0*RAND()):A3)"), { answer: "#VALUE!", draws: 1 });
    assert.deepEqual(drawn("SUM(TAKE(A1:A2,1):IF(RAND()<2,A3,A2))"), drawn("SUM(A1:IF(RAND()<2,A3,A2))"));
  });
});
