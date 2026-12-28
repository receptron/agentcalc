// An XLOOKUP that surely finds its value leaves a drawing one-cell OFFSET written as its if_not_found undrawn, in a
// cell's formula or in any part of it read on its own; so does a whole formula holding its fallback unread
// (heldOccurrences.ts). Every other formula draws as on main (6f6a9b91), whose answers and draw counts the rows record.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answer, expectAnswers } from "./passedReferenceSheet.ts";
import { withUnreadFallbacksAsBase } from "../../src/engine/drawingFallback.ts";
import { writtenLookupOf } from "../../src/engine/writtenLookup.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";

const DRAWS = 4;
const SEPARATOR = "|";
const BLANK_FALLBACK = "OFFSET(A11,RAND()*0,0)";

/** The first draws of a cell's calculation, in order. */
const draws = (): number[] =>
  String(answer(`=${Array.from({ length: DRAWS }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`))
    .split(SEPARATOR)
    .map(Number);

/** How many draws `formula` takes before a RAND() written after it. */
function drawsBefore(formula: string): number {
  const last = String(answer(`=${formula}&"${SEPARATOR}"&RAND()`))
    .split(SEPARATOR)
    .at(-1);
  return draws().indexOf(Number(last));
}

const xlookup = (value: string, fallback: string): string => `XLOOKUP(${value},A1:A2,A1:A2,${fallback})`;

describe("draws taken before a later draw", () => {
  const cases: readonly (readonly [string, number])[] = [
    [xlookup("1", "OFFSET(A1,RAND(),0)"), 0],
    [xlookup("A1", BLANK_FALLBACK), 0],
    [xlookup('"a"', "OFFSET(A1,RANDBETWEEN(0,1),0)"), 1],
    ["XLOOKUP(11,A1:A2,B1:B2,OFFSET(A1,RAND(),0))", 0],
    [`-${xlookup("1", "OFFSET(A1,RAND(),0)")}`, 0],
    [`${xlookup("1", "OFFSET(A1,RAND(),0)")}+${xlookup("2", "OFFSET(A1,RAND(),0)")}`, 1],
    ["(XLOOKUP(1,A1:A2,B1:B2,OFFSET(A1,RAND()*0+1,0))+1)*2", 0],
    [`IF(TRUE,${xlookup("1", BLANK_FALLBACK)})`, 0],
    [`ABS(${xlookup("1", "OFFSET(A1,RAND(),0)")})`, 0],
    [xlookup("99", "OFFSET(A1,RAND(),0)"), 1],
    // Every shape below keeps main's reading ahead, so its draw is taken on a hit too.
    [xlookup("ABS(1)", BLANK_FALLBACK), 1],
    [xlookup("(1)", BLANK_FALLBACK), 1],
    [xlookup("1", "OFFSET(A1,OFFSET(A1,RAND(),0),0)"), 1],
    [xlookup("1", 'OFFSET(INDIRECT("A1"),RAND(),0)'), 1],
    [xlookup("1", "OFFSET(A1,RAND(),0,1,1)"), 1],
    [xlookup("1", "OFFSET(A1,RAND()*10%,0)"), 1],
    // A whole formula holding its fallback unread (heldOccurrences.ts) draws it only when nothing is found.
    ["XLOOKUP(A11,A11:A12,B1:B2,OFFSET(A1,RAND()*0+1,0))", 0],
    ["XLOOKUP(1,A1:A12,A1:A12,OFFSET(A1,RAND(),0))", 0],
    ["XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RANDBETWEEN(0,1),0),0,1)", 0],
    ["XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND()*2,0),RAND()*0)", 2],
    [xlookup("A1:A2", BLANK_FALLBACK), 0],
    [xlookup("A3:A4", BLANK_FALLBACK), 1],
  ];
  cases.forEach(([formula, count]) => {
    it(`${formula} takes ${count}`, () => assert.equal(drawsBefore(formula), count));
  });
});

describe("answers as on main", () => {
  it("a blank fallback cell", () => {
    expectAnswers([
      [`=${xlookup("99", BLANK_FALLBACK)}`, 0],
      [`=${xlookup("99", BLANK_FALLBACK)}&"x"`, "x"],
      [`=ISBLANK(${xlookup("99", BLANK_FALLBACK)})`, true],
      [`=IF(TRUE,${xlookup("99", BLANK_FALLBACK)})&"x"`, "0x"],
      [`=${xlookup("99", BLANK_FALLBACK)}&IF(TRUE,"x")`, "0x"],
      [`=ISBLANK(IF(TRUE,${xlookup("99", BLANK_FALLBACK)}))`, false],
    ]);
  });

  it("a found value, a fallback value, an offset off the grid and a circular displacement", () => {
    expectAnswers([
      [`=${xlookup("1", BLANK_FALLBACK)}`, 1],
      [`=${xlookup("1", "OFFSET(A1,RAND()*0+A13,0)")}`, "#REF!"],
      [`=${xlookup("99", "OFFSET(A1,RAND()*0+1,1)")}`, 12],
      [`=${xlookup("99", "OFFSET(E8,RAND()*0,0)")}`, 75],
      [`=${xlookup("99", "OFFSET(A1,RAND()*0,-1)")}`, "#REF!"],
      // The drawn match mode is decided before the fallback it leaves read (heldOccurrences.ts).
      ["=XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND()*2,0),RAND()*0)", 11],
      ["=XLOOKUP(A11,A11:A12,B1:B2,OFFSET(A1,RAND()*0+1,0))", 2],
    ]);
  });

  it("an error a range decides before the lookup, which reads the formula's own cell", () => {
    expectAnswers([
      ["=NA():A1+XLOOKUP(99,A12:A13,B1:B2,OFFSET(A1,RAND()*0+1,0))", "#N/A"],
      ["=NA():A1+XLOOKUP(A13,A1:A2,B1:B2,OFFSET(A1,RAND()*0+1,0))", "#N/A"],
    ]);
  });

  it("a fallback used as a reference", () => {
    expectAnswers([
      ["=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:INDEX(A1:A12,3)))", 3],
      ["=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:OFFSET(A1,RANDBETWEEN(2,2),0)))", 3],
      ['=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:INDIRECT("A"&RANDBETWEEN(3,3))))', 3],
      ["=SUM(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1:A3,RANDBETWEEN(0,0),0)))", 33],
      ["=XLOOKUP(A1:XFD1,{1},{1},OFFSET(A1,RAND()*0,0))", 1],
    ]);
  });
});

/** The calculated values of a one-sheet workbook written as `rows`, and the errors it reports, in order. */
function calculated(rows: readonly (readonly (string | number)[])[]): { values: unknown[][]; errors: string[] } {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: rows.map((row) => row.map((v) => ({ v }))) }]);
  assert.ok(sheet, "the sheet is calculated");
  const values = rows.map((row, at) => row.map((_cell, col) => cellAt(sheet.data, at, col)));
  return { values, errors: sheet.errors.map(({ cell, error }) => `${cell.row},${cell.col}: ${error}`) };
}

/** The answer of A1 holding `formula` beside B1:E1 = `cells`. */
const oneRowAnswer = (formula: string, cells: readonly (string | number)[]): unknown => calculated([[formula, ...cells]]).values[0]?.[0];

// The first and second draws of A1 on a one-row sheet: a saved draw shows as the first after the bar.
const [first, second] = ["0.466830060118809", "0.366761030396447"];

describe("on a sheet of one row", () => {
  const cases: readonly (readonly [string, readonly (string | number)[], unknown])[] = [
    ['=XLOOKUP(B1,B:B,D:D,OFFSET(D1,RAND(),0))&"|"&RAND()', [1, 1, 2, 7], `2|${first}`],
    // Every draw of the unread fallback is saved, not only one.
    ['=XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,RAND()+RAND(),1))&"|"&RAND()', [1, 2, 3, 4], `3|${first}`],
    ['=XLOOKUP("x",B1:C1,D1:E1,OFFSET(D1,RAND()*0+0,1))&"|"&RAND()', ["y", 1, 2, 7], `7|${second}`],
    // Text, a whole column bounded to one cell and RANDBETWEEN keep main's reading, its errors included.
    ['=XLOOKUP("a""b",B1:C1,D1:E1,OFFSET(D1,RAND()*0+0,1))&"|"&RAND()', ['a"b', 1, 2, 7], `2|${second}`],
    ['=XLOOKUP(B:B,B1:C1,D1:E1,OFFSET(D1,RAND(),0))&"|"&RAND()', [1, 1, 2, 7], `2|${second}`],
    ['=XLOOKUP(B1,B1:C1,D1:E1,OFFSET(D:D,RAND(),0))&"|"&RAND()', [1, 1, 2, 7], `2|${second}`],
    // The scope is the formula as the engine reads it: a literal past the digits it keeps, an intersection.
    ['=XLOOKUP(1.0000000000000001,B1:C1,D1:E1,OFFSET(D1,RAND(),1))&"|"&RAND()', [1, 2, 3, 4], `3|${first}`],
    ['=XLOOKUP(B1:C1 B1:B2,B1:C1,D1:E1,OFFSET(D1,RAND(),1))&"|"&RAND()', [1, 2, 3, 4], `3|${first}`],
    ['=XLOOKUP(1,B1:C1,D1:E1,OFFSET(B1:C1 B1:B2,RAND(),1))&"|"&RAND()', [1, 2, 3, 4], `3|${first}`],
    ["=XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,RANDBETWEEN(),1))", [1, 2, 3, 4], "#ERROR!"],
    // A choosing call's name handed on as a value keeps main's reading; a call through a bracketed value reads its
    // XLOOKUP on its own, so the unread fallback draws nothing.
    ["=(LET)(XLOOKUP,SUM,XLOOKUP(1,B1:C1,D1:E1,OFFSET(A1,RAND()*0,1)))", [1, 2, 3, 4], 12],
    ["=(LET)(XLOOKUP,SUM,XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,RAND()*0,1)))", [1, 2, 3, 4], 15],
    ["=(LAMBDA)(XLOOKUP,XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,RAND()*0,1)))(SUM)", [1, 2, 3, 4], 15],
    ['=(ABS)(XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,RAND(),1)))&"|"&RAND()', [1, 2, 3, 4], `3|${first}`],
    ['=(IF)(TRUE,XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,RAND(),1)),9)&"|"&RAND()', [1, 2, 3, 4], `3|${first}`],
    // A signed or subnormal lookup value, and square brackets, keep main's reading; a stored negative number is a hit.
    ["=XLOOKUP(-1E-310,B1:C1,D1:E1,OFFSET(D1,RAND()*0,1))", [-1e-310, 2, 3, 4], 4],
    ["=XLOOKUP(-1E-310,B1:C1,D1:E1,OFFSET(D1,RAND()*0,-3))", [-1e-310, 2, 3, 4], "#REF!"],
    ['=XLOOKUP(1E-310,B1:C1,D1:E1,OFFSET(D1,RAND()*0,1))&"|"&RAND()', [1e-310, 2, 3, 4], `3|${second}`],
    // A whole formula holding its fallback unread (heldOccurrences.ts) leaves it undrawn on a hit, however it is found.
    ['=XLOOKUP(B1,B1:C1,D1:E1,OFFSET(D1,RAND()*0,1))&"|"&RAND()', [-1e-310, 2, 3, 4], `3|${first}`],
    ['=XLOOKUP(B1,B1:C1,D1:E1,OFFSET(D1,RAND()*0,1))&"|"&RAND()', [-1, 2, 3, 4], `3|${first}`],
    ['=ISERROR([}]+XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,RAND()*0,1)))&"|"&RAND()', [1, 2, 3, 4], `FALSE|${second}`],
    // A line break inside a held fallback goes with it, so the unread fallback draws nothing.
    ['=XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,\u2028RAND()*0,1))&"|"&RAND()', [1, 2, 3, 4], `3|${first}`],
    ['=XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,\u2029RAND()*0,1))&"|"&RAND()', [1, 2, 3, 4], `3|${first}`],
    ["=XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,RANDBETWEEN(1),1))", [1, 2, 3, 4], "#ERROR!"],
    ["=XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,RANDBETWEEN(1,2,3),1))", [1, 2, 3, 4], "#ERROR!"],
    ["=XLOOKUP(1,B1:XFD1048576,B1,OFFSET(B1,RAND(),0))", [1, 2, 3, 4], "#VALUE!"],
  ];
  cases.forEach(([formula, cells, expected]) => {
    it(formula, () => assert.equal(oneRowAnswer(formula, cells), expected));
  });
});

describe("on a sheet", () => {
  it("a lookup range missing a cell of its row finds its value, leaving a held fallback undrawn", () => {
    const row: (string | number)[] = ['=XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,RAND()*0,1))&"|"&RAND()', 1];
    row[3] = 3;
    row[4] = 4;
    assert.equal(calculated([row]).values[0]?.[0], `3|${first}`);
  });

  it("a formula breaking a line reads as the same formula with a space there (#501)", () => {
    const rowsOf = (formula: string): (string | number)[][] => [
      [formula, 1, 2, 3, 4],
      ["", "", "", 5, 6],
      ["", "", "", "", ""],
    ];
    const spaced = calculated(rowsOf("=XLOOKUP(1,B1:C1,D1:E2, OFFSET(D1,RAND()*0,1))"));
    ["\n", "\r\n"].forEach((lineBreak) => {
      const broken = calculated(rowsOf(`=XLOOKUP(1,B1:C1,D1:E2,${lineBreak}OFFSET(D1,RAND()*0,1))`));
      assert.deepEqual(broken, spaced);
    });
    assert.deepEqual(
      spaced.values.map((row) => row[0]),
      [3, 5, ""],
    );
  });

  it("an XLOOKUP in an array constant is left as written, its error as on main", () => {
    const formula = "={XLOOKUP(1,B1:C1,D1:E1,OFFSET(D1,RAND()*0,1))}";
    assert.deepEqual(calculated([[formula, 1, 2, 3, 4]]).errors, ["0,0: Invalid array constant: {XLOOKUP(1,B1:C1,D1:E1,E1)}"]);
  });

  it("tables spill where they spill on main, on a hit and a miss", () => {
    const sheet = (value: number, before: string): (string | number)[][] => [
      [`=${before}XLOOKUP(${value},A3:A4,A3:A4,OFFSET(A3,RAND(),0))`, "=SEQUENCE(2)"],
      ["=SEQUENCE(1,2,8)", ""],
      [1, ""],
      [2, ""],
    ];
    const early = {
      values: [
        ["#N/A", 1],
        ["#SPILL!", 2],
        [1, ""],
        [2, ""],
      ],
      errors: ["0,0: Propagated error: #N/A", "1,0: Spill range is not blank"],
    };
    assert.deepEqual(calculated(sheet(99, "NA():A1+")), early);
    assert.deepEqual(calculated(sheet(1, "NA():A1+")), early);
    assert.deepEqual(calculated(sheet(1, "")).values, [
      [1, "#SPILL!"],
      [8, 9],
      [1, ""],
      [2, ""],
    ]);
  });
});

// Far above a one-pass read of the long lookup value below, far below a quadratic one.
const LINEAR_READ_LIMIT_MS = 5000;

/** Formulas the rewriting leaves as written, against A1:B2 written as 1, 2 / 3, =1. */
/** XLOOKUPs inside a call: left as written standing alone, taken anywhere. */
const IN_CALLS: readonly string[] = ["ABS(", "ABS (", "税(", "A1 ("].map((call) => `${call}XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0)))`);

/** Left as written by a rewriting of XLOOKUPs standing alone; all but IN_CALLS by one of XLOOKUPs anywhere too. */
const LEFT_AS_WRITTEN: readonly string[] = [
  "",
  "XLOOKUP(",
  "XLOOKUP(1,A1:A2,B1:B2)",
  "XLOOKUP(9,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(1,A1:B2,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(1,A1:A3,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(1,A1:XFD1048576,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(1,S!A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP('A!B'!A1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(S!C1,RAND(),0))",
  "XLOOKUP(B2,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  'XLOOKUP("1",A1:A2,B1:B2,OFFSET(C1,RAND(),0))',
  "XLOOKUP(TRUE,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(1.0000000000000001,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(A1:A1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(N(1),A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(1,A1:A2,{1;2},OFFSET(C1,RAND(),0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,0,0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND()+E8,0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND()*10%,0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(1),0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RANDBETWEEN(0,1),0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND()+RANDBETWEEN(1),0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,税RAND(),0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0,1,1))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1:C2,RAND(),0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(D1:D1,RAND(),0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0)+0)",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0),0)",
  "税XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  ...IN_CALLS,
  "ABS(XLOOKUP (1,A1:A2,B1:B2,OFFSET(C1,RAND(),0)))",
  "ABS(\u00a0XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0)))",
  "ABS(\u2003XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0)))",
  "IF(TRUE,XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0)))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))&IF(TRUE,1)",
  "LET(a,1,XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0)))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0)):C3",
  "C3:XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "{XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))}",
  "(ABS)(XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0)))",
  "-1+XLOOKUP(-1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(+1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "{1)+XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "(1}+XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))+(1",
  "T[a]+XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(1,\nA1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "XLOOKUP(1,A1:A2,B1:B2,\r\nOFFSET(C1,RAND(),0))",
  "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))&\n1",
  "(ABS)(1)+XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  "MAP({1},IF)+XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))",
  '"XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))"',
];

describe("withUnreadFallbacksAsBase", () => {
  // A1:B2 written as 1, 2 / 3, =1: A1:A2 holds stored numbers, B1:B2 a formula.
  const reading = {
    lookup: writtenLookupOf([
      [{ v: 1 }, { v: 2 }],
      [{ v: 3 }, { v: "=1" }],
    ]),
  };
  const rewritten = (formula: string): string => withUnreadFallbacksAsBase(formula, reading, "standing alone");
  const rewrittenAnywhere = (formula: string): string => withUnreadFallbacksAsBase(formula, reading, "anywhere");

  it("writes the base of an unread drawing fallback", () => {
    assert.equal(rewritten('XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))&"|"&RAND()'), 'XLOOKUP(1,A1:A2,B1:B2,C1)&"|"&RAND()');
    assert.equal(rewritten("XLOOKUP(A1,$A$1:$A$2,Sheet2!B1:B2, OFFSET($C$1, 0, (RAND()+1)*3^2/4))"), "XLOOKUP(A1,$A$1:$A$2,Sheet2!B1:B2, $C$1)");
    assert.equal(rewritten("-(XLOOKUP(3.0E0,A1:A2,B:B,OFFSET(C1,RAND(),.5))+1)*2"), "-(XLOOKUP(3.0E0,A1:A2,B:B,C1)+1)*2");
    assert.equal(rewritten("{1,2}+XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))"), "{1,2}+XLOOKUP(1,A1:A2,B1:B2,C1)");
    assert.equal(rewritten("1+ ( XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0)))"), "1+ ( XLOOKUP(1,A1:A2,B1:B2,C1))");
    assert.equal(rewritten("XLOOKUP( 1 , A1:A2 ,B1:B2 ,  OFFSET(C1,RAND(),0)  )"), "XLOOKUP( 1 , A1:A2 ,B1:B2 ,  C1  )");
    const hit = "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))";
    // XLOOKUP, OFFSET and RAND open three brackets, so 61 groups around it nest 64 deep and 62 groups 65.
    const grouped = (depth: number): string => `${"(".repeat(depth)}${hit}${")".repeat(depth)}`;
    assert.equal(rewritten(grouped(61)), `${"(".repeat(61)}XLOOKUP(1,A1:A2,B1:B2,C1)${")".repeat(61)}`);
    assert.equal(rewritten(grouped(62)), grouped(62));
    assert.equal(rewrittenAnywhere(`ABS${grouped(60)}`), `ABS${"(".repeat(60)}XLOOKUP(1,A1:A2,B1:B2,C1)${")".repeat(60)}`);
    assert.equal(rewrittenAnywhere(`ABS${grouped(62)}`), `ABS${grouped(62)}`);
    // A fallback of 128 characters is rewritten, one of 129 is not.
    const chained = (terms: number, pad: string): string => `XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,${pad}${"1+".repeat(terms)}RAND(),0))`;
    assert.equal(rewritten(chained(54, " ")), "XLOOKUP(1,A1:A2,B1:B2,C1)");
    assert.equal(rewritten(chained(55, "")), chained(55, ""));
    // Where main may exhaust its stack, which varies by runtime, the formula is left exactly as written.
    [
      `XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,${"1+(".repeat(1200)}RAND()${")".repeat(1200)},1))`,
      `XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,${"1^".repeat(1200)}RAND(),1))`,
      `XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,0,${"1^".repeat(1200)}RAND()))`,
      `XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,0,${"-".repeat(8000)}RAND()))`,
    ].forEach((formula) => assert.equal(rewritten(formula), formula));
    // A long computed lookup value is read in one pass: a quadratic literal match would not finish here.
    const zeros = `XLOOKUP(${"0".repeat(200000)}+1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))`;
    const started_ms = performance.now();
    assert.equal(rewritten(zeros), zeros);
    assert.ok(performance.now() - started_ms < LINEAR_READ_LIMIT_MS);
    const overlapping = `[+${"XLOOKUP(}+".repeat(2000)}${hit}${")".repeat(2000)}]`;
    assert.equal(rewritten(overlapping), overlapping);
    const many = Array.from({ length: 2000 }, () => "XLOOKUP(1,A1:A2,B1:B2,OFFSET(C1,RAND(),0))").join("+");
    assert.equal(rewritten(many), Array.from({ length: 2000 }, () => "XLOOKUP(1,A1:A2,B1:B2,C1)").join("+"));
    assert.equal(rewrittenAnywhere(`SUM(${many})`), `SUM(${rewritten(many)})`);
  });

  it("leaves every other shape as written", () => {
    LEFT_AS_WRITTEN.forEach((formula) => assert.equal(rewritten(formula), formula, formula));
  });

  it("takes an XLOOKUP inside a call where it reaches anywhere, and leaves every other shape as written", () => {
    IN_CALLS.forEach((formula) => assert.equal(rewrittenAnywhere(formula), formula.replace("OFFSET(C1,RAND(),0)", "C1"), formula));
    const others = LEFT_AS_WRITTEN.filter((formula) => !IN_CALLS.includes(formula));
    others.forEach((formula) => assert.equal(rewrittenAnywhere(formula), formula, formula));
  });
});

describe("writtenLookupOf", () => {
  const lookup = writtenLookupOf([[{ v: 1 }, { v: "a" }, { v: true }], [{ v: 0.1 + 0.2 }, { v: "" }, { v: "=1" }], [{ v: 2 }]]);

  it("finds a stored number among stored values", () => {
    assert.equal(lookup.finds(1, "A1:C1"), true);
    assert.equal(lookup.finds(2, "$A$3"), true);
    assert.equal(lookup.numberAt("A1"), 1);
  });

  it("finds nothing past the rows, beside a blank or a formula, in a qualified reference or for a number it may not keep", () => {
    const misses: readonly (readonly [number, string])[] = [
      [0.1 + 0.2, "A1:A2"],
      [1, "A1:B2"],
      [1, "A1:C2"],
      [3, "A1:C1"],
      [1, "S!A1:C1"],
      [1, "A1:D1"],
      [2, "A3:A4"],
      [0.1 + 0.2, "A2"],
      [1, "A:A"],
    ];
    misses.forEach(([value, reference]) => assert.equal(lookup.finds(value, reference), false, reference));
    ["B1", "C1", "A2", "B2", "C2", "A1:A2", "D9", "S!A1"].forEach((reference) => assert.equal(lookup.numberAt(reference), null, reference));
  });

  it("searches only one row or column, as XLOOKUP does", () => {
    const square = writtenLookupOf([
      [{ v: 1 }, { v: 2 }],
      [{ v: 3 }, { v: 4 }],
    ]);
    assert.equal(square.finds(1, "A1:B2"), false);
    assert.equal(square.finds(4, "B1:B2"), true);
  });

  it("reads a missing cell of a row as not written", () => {
    const sparse: { v: number }[] = [{ v: 1 }];
    sparse[2] = { v: 1 };
    assert.equal(writtenLookupOf([sparse]).finds(1, "A1:C1"), false);
  });
});

/** Cells that count how often they are read. */
function countedReads(): { counted: { reads: number }; counting: (value: number | string) => { readonly v: number | string } } {
  const counted = { reads: 0 };
  const counting = (value: number | string): { readonly v: number | string } => ({
    get v(): number | string {
      counted.reads += 1;
      return value;
    },
  });
  return { counted, counting };
}

describe("writtenLookupOf holding numbers", () => {
  it("stops at the first cell that is not a stored value", () => {
    const { counted, counting } = countedReads();
    const row: { readonly v: number | string }[] = Array.from({ length: 1000 }, () => counting(1));
    row[1] = { v: "=1" };
    assert.equal(writtenLookupOf([row]).finds(1, "A1:ALL1"), false);
    assert.ok(counted.reads < 10);
  });

  it("scans each reference once while held, a rejected one too", () => {
    const { counted, counting } = countedReads();
    const once = writtenLookupOf([[counting(1), counting(2), counting("=1")]]);
    const scan = (): void => ["A1:B1", "A1:C1"].forEach((reference) => [1, 2, 9].forEach((value) => once.finds(value, reference)));
    scan();
    const firstScan = counted.reads;
    scan();
    assert.ok(firstScan > 0);
    assert.equal(counted.reads, firstScan);
  });

  it("decides nothing past its budget of cells, keeping the ranges it scanned", () => {
    const { counted, counting } = countedReads();
    const budgeted = writtenLookupOf([[counting(1), counting(2), counting(3)]], 5);
    assert.equal(budgeted.finds(1, "A1:C1"), true);
    assert.equal(budgeted.finds(1, "A1:B1"), true);
    const spent = counted.reads;
    assert.equal(budgeted.finds(1, "A1:A1"), false);
    assert.equal(budgeted.finds(3, "A1:C1"), true);
    assert.equal(counted.reads, spent);
    assert.equal(writtenLookupOf([[{ v: 1 }]], 0).finds(1, "A1"), false);
  });

  it("scans an area once whatever its spelling, and takes no area off the grid", () => {
    const { counted, counting } = countedReads();
    const spelled = writtenLookupOf([[counting(1), counting(2)]], 4);
    assert.equal(spelled.finds(1, "A1:B1"), true);
    const once = counted.reads;
    assert.equal(spelled.finds(1, "$A$1:$B$1"), true);
    assert.equal(spelled.finds(2, "a1:B$1"), true);
    assert.equal(spelled.finds(1, "B1:A1"), true);
    assert.equal(counted.reads, once);
    const none = writtenLookupOf([[{ v: 1 }, { v: 2 }]], 0);
    assert.equal(none.finds(1, `A${"9".repeat(310)}`), false);
    assert.equal(none.finds(1, "A1:B1"), false);
    assert.equal(none.numberAt(`A${"9".repeat(310)}`), null);
  });

  it("reads no row past the first cell that rejects a column", () => {
    const rows: { v: number | string }[][] = Array.from({ length: 100000 }, () => [{ v: 1 }]);
    rows[0] = [{ v: "=1" }];
    const reads = { rows: 0 };
    const counting = new Proxy(rows, {
      get: (target, key, receiver): unknown => {
        if (typeof key === "string" && /^\d+$/.test(key)) reads.rows += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    assert.equal(writtenLookupOf(counting).finds(1, "A1:A100000"), false);
    assert.ok(reads.rows < 10);
  });
});
