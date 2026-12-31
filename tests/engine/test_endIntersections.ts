// A range ending at a choosing, catcher or LET call beside an intersection answers as the formula with the passed cell
// written in place (#842): the range alone was read, or #ERROR! answered. A formula that draws, calls a LAMBDA or a
// helper, or names a defined name reads as before.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, DefinedNameSpec } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { pick, runSeededChecks, type Random } from "./seededRandom.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const ROW_COUNT = 5;
const SECOND_COLUMN_SCALE = 10;
// A1:A5 = 1..5 and B1:B5 = 10..50; the formula is written a blank row below.
const ROWS = Array.from({ length: ROW_COUNT }, (_, row) => [{ v: row + 1 }, { v: (row + 1) * SECOND_COLUMN_SCALE }]);
const FORMULA_ROW = ROW_COUNT + 1;
const NAMES: DefinedNameSpec[] = [{ name: "nm", refersTo: "S!$A$2" }];

const shown = (answer: CellValue | undefined): CellValue | undefined => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** What `formula` answers below ROWS, in a sheet defining NAMES. */
function answer(formula: string): CellValue | undefined {
  const data = [...ROWS, [], [{ v: formula }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, names: NAMES }]);
  return shown(sheet?.data[FORMULA_ROW]?.[0]);
}

/** Each formula answers as its written form, and as `expected`. */
const expectWritten = (cases: readonly (readonly [string, string, CellValue])[]): void =>
  cases.forEach(([formula, written, expected]) => {
    assert.equal(answer(written), expected, written);
    assert.equal(answer(formula), expected, formula);
  });

describe("a choosing, catcher or LET range end beside an intersection", () => {
  it("answers the issue's formulas as the reference written in place", () => {
    expectWritten([
      ["=ROWS(A1:B2 LET(x,A2,x):A5)", "=ROWS(A1:B2 A2:A5)", 1],
      ["=ROWS(A1:B2 IF(TRUE,A2,LET(foo,1,foo)):A5)", "=ROWS(A1:B2 A2:A5)", 1],
      ["=ROWS(A1:B2 IFERROR(A2,1):A5)", "=ROWS(A1:B2 A2:A5)", 1],
      ["=ROWS(A1:LET(x,A2,x) A2:A3)", "=ROWS(A1:A2 A2:A3)", 1],
      ["=ROWS(A1:IF(TRUE,A2) A2:A3)", "=ROWS(A1:A2 A2:A3)", 1],
      ["=SUM(A1:B2 LET(x,A2,x):A5)", "=SUM(A1:B2 A2:A5)", 2],
    ]);
  });

  it("intersects every choosing call and catcher, a chain of three, brackets and a missed overlap as Excel does", () => {
    expectWritten([
      ["=SUM(A1:B2 CHOOSE(2,A1,B2):B5)", "=SUM(A1:B2 B2:B5)", 20],
      ["=COUNT(IFNA(A3,1):B5 A1:A4)", "=COUNT(A3:B5 A1:A4)", 2],
      ["=MAX(A1:B5 A2:B3 SWITCH(1,1,B2):B5)", "=MAX(A1:B5 A2:B3 B2:B5)", 30],
      ["=SUM(A1:B2 IFS(TRUE,A2):A5:A7)", "=SUM(A1:B2 A2:A5:A7)", 2],
      ["=ROWS(A1:B2 (A3:CHOOSE(1,A2,A1)))", "=ROWS(A1:B2 (A3:A2))", 1],
      ["=SUM((A1:B2 IF(1<2,A2):A5))", "=SUM((A1:B2 A2:A5))", 2],
      ["=A1:B2 IF(AND(TRUE),A2):A5", "=A1:B2 A2:A5", 2],
      ["=SUM(C1:D2 IF(TRUE,A2):A5)", "=SUM(C1:D2 A2:A5)", "#NULL!"],
      ["=SUM(A1:B2 IF(TRUE,A2):A5,IFERROR(ROWS(A1 B2),0))", "=SUM(A1:B2 A2:A5,IFERROR(ROWS(A1 B2),0))", 2],
      ["=ROWS(A1:B2 LET(x,A1,y,A2,y):A5)", "=ROWS(A1:B2 A2:A5)", 1],
    ]);
  });

  it("leaves a formula that is no intersection as it was", () => {
    expectWritten([
      ["=SUM( IF(TRUE,A2):A5 , A1)", "=SUM( A2:A5 , A1)", 15],
      ["=ROWS(IF(TRUE,A2):A5) + ROWS(A1:B2 A2:A3)", "=ROWS(A2:A5) + ROWS(A1:B2 A2:A3)", 5],
    ]);
  });
});

describe("a range end beside an intersection, in a formula the rule does not permit", () => {
  it("reads as before where the formula draws or reads the clock, calls a LAMBDA or helper, holds text or names a defined name", () => {
    assert.deepEqual(
      withScriptedDraws([0], () => answer("=ROWS(A1:B2 IF(RAND()<2,A2):A5)")),
      { answer: 4, draws: 1 },
    );
    const asBefore: readonly (readonly [string, CellValue])[] = [
      ["=ROWS(A1:B2 IF(TRUE,A2):A5)+NOW()*0", 4],
      ["=MAP(1,LAMBDA(v,ROWS(A1:B2 IF(TRUE,A2):A5)))", 4],
      ["=LAMBDA(v,ROWS(A1:B2 IF(TRUE,v):A5))(A2)", 4],
      ['=ROWS(A1:B2 IF("a"="a",A2):A5)', 4],
      ["=ROWS(A1:B2 IF(TRUE,nm):A5)", "#VALUE!"],
    ];
    asBefore.forEach(([formula, before]) => assert.equal(answer(formula), before, formula));
  });

  it("reads as before beside a whole column or row, which the evaluator sees bounded to the data", () => {
    const asBefore: readonly (readonly [string, CellValue])[] = [
      ["=ROWS(A:A IF(TRUE,A2):A9)", "#REF!"],
      ["=ROWS(IF(TRUE,A2):A9 $A:$A)", "#REF!"],
      ["=COLUMNS(2:2 IF(TRUE,A2):Z2)", 26],
      ["=ROWS(1:3 IF(TRUE,A2):A9)", 8],
    ];
    asBefore.forEach(([formula, before]) => assert.equal(answer(formula), before, formula));
  });

  it("reads as before beside arithmetic, `@`, a call it does not name, an earlier intersection that misses or a grouped range end", () => {
    const asBefore: readonly (readonly [string, CellValue])[] = [
      ["=ROWS(IF(TRUE,A2):A5)+SUM(@A1 A1:A2)", "#ERROR!"],
      ["=ROWS(IF(TRUE,A2):A5)+SUM(A1 A1:LOG10 (B1))", "#ERROR!"],
      ["=ROWS(A1:B2 IF(TRUE,A2):A5)+SUM((A1,INDEX(A1:A3,2)))", 7],
      ["=ROWS(A1:B2 IF(TRUE,A2):A5)+SUM(TAKE(A1:A3,2))", 7],
      ["=ROWS(A1:B2 IF(TRUE,A2):A5)+SINGLE(A1)", 5],
      ["=ROWS(A1:B2 A3:B5 IF(TRUE,A2):A5)", 4],
      ["=ROWS(A1:B2 (IF(TRUE,A2):A5 A1:B3):A4)", 4],
    ];
    asBefore.forEach(([formula, before]) => assert.equal(answer(formula), before, formula));
  });

  it("reads as before beside an R1C1 or LET-named whole column, a free name, a spaced call, a union or a call no range end", () => {
    const asBefore: readonly (readonly [string, CellValue])[] = [
      ["=ROWS(RC:RC IF(TRUE,A2):RC20)", "#REF!"],
      ["=SUM(ROWS(A:A IF(TRUE,A2):A9),LET(a,1,a))", "#REF!"],
      ["=SUM(ROWS(A1:B2 IF(TRUE,A2):A5),IF(FALSE,foo,0),LET(foo,1,foo))", 5],
      ["=ROWS(A1:B2 IF (TRUE,A2):A5)", 4],
      ["=ROWS(A1:B2 CHOOSE (1,A2):A5)", 4],
      ["=ROWS((A1,A2) IF(TRUE,A2):A5 A3:A4)", 4],
      ["=ROWS(IF(TRUE,A1:A2) IF(TRUE,A2):A5 A3:A4)", 4],
      ["=SUM(ROWS(A1:B2 IF(TRUE,A2):A5),SINGLE(A1))", 5],
      ["=SUM(ROWS(A1:B2 IF(TRUE,A2):A5),TAKE(A1:A3,2))", 7],
      ["=SUM(ROWS(A1:B2 IF(TRUE,A2):A5),(A1,INDEX(A1:A3,2)))", 7],
      ["=SUM(ROWS(A1:B2 IF(TRUE,A2):A5),ROWS(A5:IF(TRUE,A2) A1 B2))", 8],
    ];
    asBefore.forEach(([formula, before]) => assert.equal(answer(formula), before, formula));
  });
});

describe("a range end beside an intersection, beside an operand or word the rule does not permit", () => {
  it("reads as before beside an invalid range, a spaced logical call or a malformed word", () => {
    const asBefore: readonly (readonly [string, CellValue])[] = [
      ["=SUM(ROWS(A1:B2 IF(TRUE,A2):A5),ROWS(A1:0 A2:A5))", 8],
      ["=ROWS(A1:B2 IF(TRUE,A2,TRUE ()):A5)", 4],
      ["=ROWS(A1:B2 IF(TRUE,A2,FALSE ()):A5)", 4],
      ["=ROWS(A1:B2 IF(TRUE,A2,1foo):A5)", 4],
      ["=ROWS(A1:B2 IF(TRUE,A2,1RAND()):A5)", 4],
      ["=ROWS(A1:B2 IF(TRUE,A2,$CHOOSE(A1,A2,A3)):A5)", 4],
      ["=ROWS(A1:B2 IF(TRUE,A2,LET(1foo,1,1foo)):A5)", 4],
      ["=ROWS(A1:B2 IF(TRUE,A2,LET(A$$2,1,A$$2)):A5)", 4],
      ["=ROWS(A1:B2 IF(TRUE,A2,LET(R1C1,1,R1C1)):A5)", 4],
      ["=ROWS(A1:B2 IF(TRUE,A2,LET(A1,1,A1)):A5)", 4],
      ["=ROWS(A1:B2 IF(TRUE,A2,LET(TRUE,1,TRUE)):A5)", 4],
      ["=ROWS(A1:B2 IF(TRUE,A2,LET(123,1,123)):A5)", 4],
    ];
    asBefore.forEach(([formula, before]) => assert.equal(answer(formula), before, formula));
  });

  it("reads as before inside a piece read on its own", () => {
    assert.equal(answer("=IF(TRUE,ROWS(A1:B2 IF(TRUE,A2):A5))"), 4);
  });
});

const CELLS = ["A1", "A2", "A3", "B2"];
const CALLS: readonly ((cell: string) => string)[] = [
  (cell) => `IF(TRUE,${cell})`,
  (cell) => `IF(FALSE,A1,${cell})`,
  (cell) => `CHOOSE(2,A1,${cell})`,
  (cell) => `IFERROR(${cell},1)`,
  (cell) => `IFNA(${cell},1)`,
  (cell) => `LET(x,${cell},x)`,
  (cell) => `SWITCH(1,1,${cell})`,
  (cell) => `IFS(A1=1,${cell})`,
];
const OTHER_ENDS = ["A1", "A5", "B5", "B1"];
const OPERANDS = ["A1:B2", "A2:A3", "B1:B5", "C1:D2", "(A1:B3)", "A3", "A1:B5 A2:B3"];
const SHAPES: readonly ((operand: string, range: string) => string)[] = [
  (operand, range) => `${operand} ${range}`,
  (operand, range) => `${range} ${operand}`,
  (operand, range) => `(${operand} ${range})`,
  (operand, range) => `${operand} (${range})`,
];
const READERS = ["SUM", "ROWS", "COLUMNS", "COUNT", "MAX", "AVERAGE"];
const SEEDS = 200;
const BASE_SEED = 842;

/** A generated plain formula with a range end beside an intersection, and the same formula with the cell written in. */
function generatedPair(random: Random): [string, string] {
  const cell = pick(random, CELLS);
  const other = pick(random, OTHER_ENDS);
  const onLeft = random() < 1 / 2;
  const range = (end: string): string => (onLeft ? `${end}:${other}` : `${other}:${end}`);
  const [operand, shape, reader] = [pick(random, OPERANDS), pick(random, SHAPES), pick(random, READERS)];
  const written = (end: string): string => `=${reader}(${shape(operand, range(end))})`;
  return [written(pick(random, CALLS)(cell)), written(cell)];
}

describe(`generated plain range ends beside an intersection (seeds ${BASE_SEED}–${BASE_SEED + SEEDS - 1})`, () => {
  it("answer as the formula with the passed cell written in place", () => {
    runSeededChecks(BASE_SEED, SEEDS, [
      function writtenInPlace(random: Random, where: string): void {
        const [formula, written] = generatedPair(random);
        assert.equal(answer(formula), answer(written), `${where}: ${formula}`);
      },
    ]);
  });
});
