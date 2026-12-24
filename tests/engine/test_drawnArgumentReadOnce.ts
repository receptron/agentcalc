// A whole argument that draws (RANDARRAY, RAND, …) at a table place is calculated once per call, so every reading of
// the call sees the one draw it would see bound by LET; an argument written twice draws as before.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { functionRegistry } from "../../src/engine/registry.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";
import { drawnArgumentKeys } from "../../src/engine/computedRangeReads.ts";

const DRAWING = "RANDARRAY";
const FORMULA_ROW = 3;
// What main draws for one table written as both of XLOOKUP's arrays: each writing stays its own argument.
const WRITTEN_TWICE_DRAWS = 7;
// What main draws for a table XLOOKUP returns from: it reads the array once ahead and again per reading.
const XLOOKUP_DRAWS = 4;
const EXCEL_ARGUMENTS = 255;
const MANY_ARGUMENTS = EXCEL_ARGUMENTS + 1;

/** What `formula` answers below the table A1:B3 (1, 2 / blank, 4 / 3, 6). */
const answerOf = (formula: string): unknown =>
  cellAt(
    new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: 1 }, { v: 2 }], [{ v: "" }, { v: 4 }], [{ v: 3 }, { v: 6 }], [{ v: formula }]] }).data,
    FORMULA_ROW,
    0,
  );

/** How many times `formula` calls RANDARRAY. */
function drawsIn(formula: string): number {
  const definition = functionRegistry.get(DRAWING);
  assert.ok(definition);
  const calls: string[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(DRAWING), definition.handler(args, context)) });
  try {
    answerOf(formula);
    return calls.length;
  } finally {
    functionRegistry.register(definition);
  }
}

const shapes = [
  "XLOOKUP(1,A1:A3,#)",
  "XLOOKUP(0.5,#,B1:B3,,1)",
  'AVERAGEIF(#,">0.3")',
  'SUMIF(#,">0.3")',
  "SUMIF(A1:A3,1,#)",
  "COUNTIF(#,0)",
  "VLOOKUP(1,#,1,TRUE)",
  "IRR(#)",
  "MIRR(#,0.1,0.1)",
  "AGGREGATE(9,4,A1:A3,#)",
  "AGGREGATE(9,6,A1:A3,#)",
  "AGGREGATE(4,4,A1:A3,B1:B3,#)",
  "AGGREGATE(2,4,A1:A3,#)",
];
const drawn = [
  "RANDARRAY(3,1,-1,1)",
  "RANDARRAY(3)",
  "RANDARRAY(3,2)",
  "RANDARRAY(3,1,0,1,TRUE)",
  "1/(RANDARRAY(3)>0.5)",
  "SEQUENCE(3)*RAND()",
  "IF(RAND()>0.5,A1:A3,B1:B3)",
];

// AGGREGATE's reference form decides a choice of references once to tell its kind and again to read it.
const decidedAgain = (shape: string, arg: string): boolean => shape.startsWith("AGGREGATE") && arg.startsWith("IF(");

describe("a drawn table argument", () => {
  shapes.forEach((shape) => {
    drawn
      .filter((arg) => !decidedAgain(shape, arg))
      .forEach((arg) => {
        const direct = `=${shape.replaceAll("#", arg)}&"|"&RAND()`;
        it(`answers ${direct} as its argument bound by LET`, () =>
          assert.equal(answerOf(direct), answerOf(`=LET(t,${arg},${shape.replaceAll("#", "t")})&"|"&RAND()`)));
      });
  });

  [
    "XLOOKUP(1,A1:A3,RANDARRAY(3))",
    "XLOOKUP(0.5,RANDARRAY(3),B1:B3,,1)",
    'AVERAGEIF(RANDARRAY(3),">0.3")',
    'SUMIF(1/(RANDARRAY(3)>0.5),">0.5")',
    "MEDIAN(RANDARRAY(-1))",
    "AGGREGATE(9,4,A1:A3,RANDARRAY(2))",
    "AGGREGATE(9,6,A1:A3,RANDARRAY(1,1))",
    "AGGREGATE(2,4,A1:A3,RANDARRAY(2))",
    "AGGREGATE(2,6,A1:A3,RANDARRAY(1,1))",
  ].forEach((call) => {
    it(`draws once in =${call}`, () => assert.equal(drawsIn(`=${call}`), 1));
  });

  [
    ["XLOOKUP(1,A1:A3,MAP(RANDARRAY(3),LAMBDA(x,x)))", "a callback inside"],
    ["XLOOKUP(1,A1:A3,RANDARRAY(3)+SPARKLINE(A1:A3))", "a chart drawn beside"],
    ["XLOOKUP(1,A1,IFERROR(B1:SPARKLINE({3;4}),RANDARRAY(1)))", "a chart called after a range colon"],
    ["XLOOKUP(1,A1,IFERROR(B1:DSUM(A1:A3,1,B1:B2),RANDARRAY(1)))", "a Database function called after a range colon"],
  ].forEach(([call = "", what = ""]) => {
    it(`draws an argument with ${what} as often as before`, () => assert.equal(drawsIn(`=${call}`), XLOOKUP_DRAWS));
  });

  it("draws an argument written twice as often as before", () => assert.equal(drawsIn("=XLOOKUP(0.5,RANDARRAY(3),RANDARRAY(3),,1)"), WRITTEN_TWICE_DRAWS));

  it("answers a drawn error as before", () => assert.equal(answerOf("=MEDIAN(RANDARRAY(-1))"), "#VALUE!"));

  it("draws a failing table argument once and answers its error", () => {
    assert.equal(drawsIn('=SUMIF(RANDARRAY(-1),">0.3")'), 1);
    assert.equal(answerOf('=SUMIF(RANDARRAY(-1),">0.3")'), "#VALUE!");
  });
});

// The first draw of ERRING_DRAW on this sheet takes NA(): its error, kept, fails the call as when bound by LET, and a
// catching call around it sees the same error.
const ERRING_DRAW = "IF(RAND()>0.5,NA(),SEQUENCE(3))";
// Draws taken before the call, so the erring and the succeeding first draw are both met.
const SHIFTS = 12;

describe("a drawn table argument that answers an error", () => {
  ["IFERROR(XLOOKUP(1,A1,D),5)", "IFNA(XLOOKUP(1,A1,D),5)", "IFERROR(XLOOKUP(1,A1:A3,D),5)"].forEach((shape) => {
    it(`answers ${shape} after any number of earlier draws as its argument bound by LET`, () => {
      Array.from({ length: SHIFTS }, (_, shift) => "RAND()*0+".repeat(shift)).forEach((before) =>
        assert.equal(
          answerOf(`=${before}${shape.replace(/\bD\b/, ERRING_DRAW)}`),
          answerOf(`=${before}LET(t,${ERRING_DRAW},${shape.replace(/\bD\b/, "t")})`),
          before,
        ),
      );
    });
  });

  [
    "XLOOKUP(1,D,{#N/A;4;6},99)",
    "XLOOKUP(1,D,B1:B3,99)",
    'SUMIF(D,">0")',
    'AVERAGEIF(D,">0")',
    "IFERROR(XLOOKUP(1,A1,D),5)",
    "IFNA(XLOOKUP(1,A1,D),5)",
    "HSTACK(1,D)",
    "FREQUENCY(1,D)",
    "DROP(D,1)",
  ].forEach((shape) => {
    const direct = `=${shape.replace(/\bD\b/, ERRING_DRAW)}`;
    it(`answers ${direct} as its argument bound by LET`, () =>
      assert.equal(answerOf(direct), answerOf(`=LET(t,${ERRING_DRAW},${shape.replace(/\bD\b/, "t")})`)));
  });

  it("keeps a lifted call's first operand when a later one fails", () => {
    const failing = "XLOOKUP(1,A1,RANDARRAY(-1))";
    assert.equal(answerOf(`=IFERROR(RANDARRAY(1),${failing})`), answerOf(`=LET(t,RANDARRAY(1),IFERROR(t,${failing}))`));
  });

  it("keeps a lifted call's earlier table operand when a later one fails", () => {
    const failing = "XLOOKUP(1,A1,NA())";
    assert.equal(answerOf(`=IFERROR(IFERROR(RANDARRAY(2),${failing}),RAND())`), answerOf(`=LET(t,RANDARRAY(2),IFERROR(IFERROR(t,${failing}),RAND()))`));
  });

  it("fails every reading of a drawn argument whose calculation fails, as the first did", () => {
    const failing = "XLOOKUP(1,A1,IF(RAND()>0.7,NA(),SEQUENCE(1)))";
    assert.equal(answerOf(`=KS.TEST(B1:B3,${failing})`), answerOf(`=LET(t,IF(RAND()>0.7,NA(),SEQUENCE(1)),KS.TEST(B1:B3,XLOOKUP(1,A1,t)))`));
  });

  it("names no drawn argument of a call past Excel's argument count", () => {
    const many = Array.from({ length: MANY_ARGUMENTS }, (_, place) => `RANDBETWEEN(1,${place + 2})`);
    assert.equal(drawnArgumentKeys("SUM", many).size, 0);
    assert.equal(drawnArgumentKeys("SUM", many.slice(0, EXCEL_ARGUMENTS)).size, EXCEL_ARGUMENTS);
  });

  [EXCEL_ARGUMENTS - 2, EXCEL_ARGUMENTS - 1].forEach((operands) => {
    it(`keeps a lifted call's first operand beside a failing one with ${operands} array operands`, () => {
      const failing = `XLOOKUP(1,A1,NA())${"+SEQUENCE(1)".repeat(operands)}`;
      assert.equal(answerOf(`=IFERROR(RANDARRAY(1),${failing})`), answerOf(`=LET(t,RANDARRAY(1),IFERROR(t,${failing}))`));
    });
  });

  [
    ["IF(RAND()>0.5,NA(),SEQUENCE(1))", "MATCH(XLOOKUP(1,A1,D),1/0)", "a later range error"],
    ["IF(RAND()>0.5,1/0,SEQUENCE(1))", "EDATE(XLOOKUP(1,A1,D),)", "an empty required argument"],
  ].forEach(([draw = "", shape = "", what = ""]) => {
    it(`weighs a lifted operand's kept error against ${what} as bound by LET`, () => {
      const around = (inner: string): string => `IFERROR(${shape.replace(/\bD\b/, inner)},"e")`;
      assert.equal(answerOf(`=${around(draw)}&"|"&RAND()`), answerOf(`=LET(t,${draw},${around("t")})&"|"&RAND()`));
    });
  });
});
