// IFERROR's first argument, answering no table, catches the #REF! of a cell on a sheet the workbook lacks, where a
// reader reads it for the empty cell it may answer (#847), or in a cell that may draw where the formula has the shape
// caughtMissingCells.ts permits (#870): the call answers as over a cell holding that #REF!.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankChosen } from "../../src/engine/blankChoice.ts";
import { invalidRefError } from "../../src/engine/formulaError.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { REF_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, SourceCell } from "../../src/engine/types.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

/** What A1 of sheet S answers with `formula` in it, C1 holding `c1`, and D1 a formula reading a missing sheet. */
function answerOf(formula: string, c1: number | null): CellValue {
  const data = [[{ v: formula }, { v: null }, { v: c1 }, { v: "=Missing!A1" }]];
  return new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[0] ?? null;
}

const C1_STATES = [5, null] as const;

describe("IFERROR over a cell on a missing sheet, read by a reader (#847)", () => {
  it("answers the issue's rows", () => {
    C1_STATES.forEach((c1) => assert.equal(answerOf("=SUM(IFERROR(Missing!A1,IF(TRUE,7,C1)))", c1), 7));
  });

  it("reads a caught area or match type once, as over the error cell", () => {
    ["=INDEX((A1:A2,B1:B2),1,1,IFERROR(Missing!A1,2))", "=MATCH(5,{1;5},IFERROR(Missing!A1,0))", "=SUM(IFERROR(Missing!A1,C1))"].forEach((formula) =>
      C1_STATES.forEach((c1) => assert.deepEqual(answerOf(formula, c1), answerOf(formula.replace("Missing!A1", "D1"), c1), formula)),
    );
  });

  it("answers as the same call over a cell holding a missing sheet's #REF!", () => {
    const outers = ["SUM(#)", "#", "COUNTA(#)", "ISBLANK(#)", "ROWS(#)", "N(#)", "LEN(#)", "ISREF(#)"];
    const calls = ["IFERROR(@,X)", "IFERROR(IF(TRUE,@,X),X)", "IFERROR(IF(FALSE,@,X),X)", "IFERROR(@,IFERROR(D1,X))"];
    const fallbacks = ["7", "C1", "IF(TRUE,7,C1)", "IF(FALSE,7,C1)", "B1", "NA()"];
    outers.forEach((outer) =>
      calls.forEach((call) =>
        fallbacks.forEach((fallback) =>
          C1_STATES.forEach((c1) => {
            const written = (cell: string): string => `=${outer.replace("#", call.replaceAll("@", cell).replaceAll("X", fallback))}`;
            assert.deepEqual(answerOf(written("Missing!A1"), c1), answerOf(written("D1"), c1), `${written("Missing!A1")} C1=${c1}`);
          }),
        ),
      ),
    );
  });

  it("still answers #REF! where nothing catches it, the first argument may answer a table, or the cell may draw", () => {
    const formulas = [
      "=SUM(IFNA(Missing!A1,IF(TRUE,7,C1)))",
      "=SUM(IF(TRUE,Missing!A1,C1))",
      "=SUM(IF(FALSE,Missing!A1,7))",
      "=IFNA(Missing!A1,C1)",
      "=SUM(IFERROR(IF({FALSE,TRUE},Missing!A1,7),11))",
      "=SUM(B1:IFERROR(Missing!A1,C1))",
      "=ISBLANK(IFERROR(IF(RAND()<1,Missing!A1,1),B1))",
      "=ROWS(IFERROR(Missing!A1,IF(RAND()<0.5,1/0,1)))",
      "=SUM(IF(TRUE,IFERROR(Missing!A1,1),1))",
      "=SUM(IFERROR(Missing!A1,IFERROR(Missing!A1,7)))",
      "=SUM(IF(FALSE,B1,IFERROR(Missing!A1,1)))",
      "=SUM(CHOOSE(2,B1,IFERROR(Missing!A1,1)))",
    ];
    formulas.forEach((formula) => C1_STATES.forEach((c1) => assert.equal(answerOf(formula, c1), "#REF!", formula)));
  });
});

const ERROR_CELL = { name: "Err", data: [[{ v: "=Missing!A1" }]] };
const drawnIn = (data: SourceCell[][], at: readonly [number, number], sheets: { name: string; data: SourceCell[][] }[] = []) =>
  withScriptedDraws([0.9, 0.1], () => {
    const book = [{ name: "S", data, names: [{ name: "MyDraw", refersTo: "=RAND()" }] }, ...sheets];
    return new SpreadsheetEngine().calculateWorkbook(book)[0]?.data[at[0]]?.[at[1]] ?? null;
  });
/** What `data` answers and draws with its missing sheet's cell read through a sheet whose A1 holds that reference. */
const overErrorCell = (data: SourceCell[][], at: readonly [number, number]) => {
  const throughErrorCell = (cell: SourceCell): SourceCell =>
    typeof cell === "object" && cell !== null && "v" in cell && typeof cell.v === "string" ? { v: cell.v.replace(/Missing!\$?A\$?1/g, "Err!A1") } : cell;
  return drawnIn(
    data.map((row) => row.map(throughErrorCell)),
    at,
    [ERROR_CELL],
  );
};
const expectOverErrorCell = (data: SourceCell[][], at: readonly [number, number], label: string): void => {
  const answered = drawnIn(data, at);
  assert.notEqual(answered.answer, "#REF!", label);
  assert.deepEqual(answered, overErrorCell(data, at), label);
};

describe("IFERROR over a missing sheet's cell in a cell that draws, in the shape caughtMissingCells.ts permits (#870)", () => {
  it("answers the issue's rows, drawing once", () => {
    ["=SUM(IFERROR(Missing!A1,1),RAND())", "=IFERROR(Missing!A1,1)+RAND()", "=SUM(IFERROR( 'Missing'!$A$1 ,1),RAND())"].forEach((formula) =>
      assert.deepEqual(drawnIn([[{ v: formula }]], [0, 0]), { answer: 1.9, draws: 1 }, formula),
    );
  });

  it("answers as over the error cell where the catch stands as a value, at the top or in SUM", () => {
    [
      "=SUM(IFERROR(Missing!A1,1))+NOW()",
      '=SUM(IFERROR(Missing!A1,1),LEN("C:\\"),RAND())',
      "=-IFERROR(Missing!A1,1)*RAND()<=3",
      "=SUM(SUM(IFERROR(Missing!A1,RAND())),RAND())",
      "=SUM(IFERROR(Missing!A1,1),RANDBETWEEN(1,9))",
      "=SUM(IFERROR(Missing!A1,1),LET(PI,SUM,PI(LHS(1,1))))",
      "=SUM(IFERROR(Missing!A1,1),LAMBDA(PI,PI(LHS(1,1)))(SUM))",
      "=SUM(IFERROR(Missing!A1,1),LET(x,2,x))",
      "=SUM(IFERROR(Missing!A1,1),SAMPLE({1;2},1))",
    ].forEach((formula) => expectOverErrorCell([[{ v: formula }]], [0, 0], formula));
  });

  it("answers as before where the catch is not alone in the shape, or IFERROR's first argument is more than the cell", () => {
    [
      "=SUM(IFERROR(Missing!A1,1),IF(RAND()<0.5,1,2))",
      "=SUM(IFERROR(Missing!A1,1),IFERROR(RAND(),2))",
      "=SUM(IFERROR(Missing!A1,1),Missing!B1,RAND())",
      "=SUMIF(IFERROR(Missing!A1,1),5)+RAND()",
      "=SUM(B1:IFERROR(Missing!A1,1),RAND())",
      "=(IFERROR(Missing!A1,1))+RAND()",
      "=IFERROR(Missing!A1,1)%+RAND()",
      "=SUM(IFERROR((Missing!A1),1),RAND())",
      "=SUM(IFERROR (Missing!A1,1),RAND())",
    ].forEach((formula) => assert.deepEqual(drawnIn([[{ v: formula }]], [0, 0]).answer, "#REF!", formula));
    assert.deepEqual(drawnIn([[{ v: "=LET(IFERROR,RAND(),SUM(IFERROR(Missing!A1,1)))" }]], [0, 0]).answer, "#VALUE!");
  });
});

describe("IFERROR over a missing sheet where the cell's calculation may draw (#847)", () => {
  it("answers as before through a defined name that draws", () => {
    assert.deepEqual(drawnIn([[{ v: "=SUM(IFERROR(Missing!A1,1),MyDraw)" }]], [0, 0]), { answer: "#REF!", draws: 0 });
    assert.deepEqual(drawnIn([[{ v: "=SUM(IFERROR(Missing!A1,7))" }]], [0, 0]), { answer: 7, draws: 0 });
  });

  it("answers as over the error cell beside a database call or a chart, and as before beside an IF", () => {
    const beside = (formula: string): SourceCell[][] => [[{ v: "amount" }, { v: "test" }], [{ v: 10 }, { v: "=RAND()>0.5" }], [{ v: 20 }], [{ v: formula }]];
    ["=SUM(IFERROR(Missing!A1,1),DSUM(A1:A3,1,B1:B2))", "=SUM(IFERROR(Missing!A1,1),SPARKLINE(A2:A3))"].forEach((formula) =>
      expectOverErrorCell(beside(formula), [3, 0], formula),
    );
    assert.deepEqual(drawnIn(beside("=IF(SUM(IFERROR(Missing!A1,1)),SPARKLINE(A2:A3),0)"), [3, 0]), { answer: "#REF!", draws: 1 });
  });

  it("answers as before where a bound name may stand for a built-in, or a sampler is written", () => {
    [
      "=SUM(IFERROR(Missing!A1,1),IFERROR(ABS(LHS(1,1),2),0))",
      "=SUM(IFERROR(Missing!A1,1),IFERROR(ABS(SAMPLE({1;2},1),2),0))",
      '=SUM(IFERROR(Missing!A1,1),IFERROR(ABS(RANDOM.DRAW("normal",{0,1},1),2),0))',
      "=INDEX((B1:B2,C1:C2),{1;2},1,SUM(IFERROR(Missing!A1,1),IFERROR(ABS(LHS(1,1),2),0)))",
    ].forEach((formula) => assert.deepEqual(drawnIn([[{ v: formula }]], [0, 0]), { answer: "#REF!", draws: 0 }, formula));
  });

  it("calculates a chain of cells as deep as before", () => {
    const CHAIN_LENGTH = 250;
    const data = Array.from({ length: CHAIN_LENGTH }, (_, row) => [{ v: row === CHAIN_LENGTH - 1 ? 1 : `=A${row + 2}+1` }]);
    assert.equal(new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[0], CHAIN_LENGTH);
  });

  // The criteria cell reads as over the error cell; DSUM reads its formula again as written, as before.
  it("answers as before in a database call's computed criteria", () => {
    const data = [
      [{ v: "amount" }, { v: "test" }],
      [{ v: 10 }, { v: "=SUM(IFERROR(Missing!$A$1,1),RAND())>1.5" }],
      [{ v: 20 }],
      [{ v: "=DSUM(A1:A3,1,B1:B2)" }],
    ];
    assert.deepEqual(drawnIn(data, [3, 0]), { answer: 0, draws: 1 });
    assert.deepEqual(drawnIn(data, [1, 1]).answer, overErrorCell(data, [1, 1]).answer);
  });
});

const WRITTEN: Readonly<Record<string, CellValue>> = { TRUE: true, FALSE: false };

describe("blankChosen with a cell whose emptiness cannot be told", () => {
  const reader = (failure: unknown, untoldCaught: boolean, tables: readonly string[] = []) => ({
    evaluate: (text: string) => (text.includes("Missing!") ? REF_ERROR : (WRITTEN[text] ?? 0)),
    isBuiltIn: () => true,
    mayAnswerTable: (text: string) => tables.includes(text),
    untoldCaught,
    isCellEmpty: (ref: string): boolean => {
      if (ref.startsWith("Missing!")) throw failure;
      return ref === "C1";
    },
  });
  const missing = invalidRefError("Missing!A1");

  it("reads the cell as filled in IFERROR's first argument where untoldCaught", () => {
    assert.equal(blankChosen("IFERROR(Missing!A1,C1)", reader(missing, true)), "C1");
    assert.equal(blankChosen("IFERROR(Missing!A1,7)", reader(missing, true)), null);
    assert.equal(blankChosen("IFERROR(IF(TRUE,Missing!A1,7),C1)", reader(missing, true)), "C1");
  });

  it("catches only in the IFERROR that is the text read, not in one below it", () => {
    assert.throws(() => blankChosen("IF(TRUE,IFERROR(Missing!A1,C1),7)", reader(missing, true)));
    assert.throws(() => blankChosen("IFERROR(B9,IFERROR(Missing!A1,C1))", reader(missing, true)));
    assert.throws(() => blankChosen("IF(FALSE,C1,IFERROR(Missing!A1,C1))", reader(missing, true)));
  });

  it("lets the failure through anywhere else", () => {
    assert.throws(() => blankChosen("IFERROR(Missing!A1,C1)", reader(missing, false)));
    assert.throws(() => blankChosen("IFNA(Missing!A1,C1)", reader(missing, true)));
    assert.throws(() => blankChosen("IF(TRUE,7,Missing!A1)", reader(missing, true)));
    assert.throws(() => blankChosen("IFERROR(B9,Missing!A1)", reader(missing, true)));
    assert.throws(() => blankChosen("IFERROR(TBL,Missing!A1)", reader(missing, true, ["TBL"])));
    assert.throws(() => blankChosen("IFERROR(Missing!A1,C1)", reader(missing, true, ["Missing!A1"])));
  });

  it("lets any failure other than a formula error through", () => {
    assert.throws(() => blankChosen("IFERROR(Missing!A1,C1)", reader(new TypeError("not a formula failure"), true)), TypeError);
  });
});
