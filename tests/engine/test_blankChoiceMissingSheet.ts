// IFERROR's first argument, answering no table, catches the #REF! of a cell on a sheet the workbook lacks, where a
// reader reads it for the empty cell it may answer (#847), or in a cell that may draw where the formula is written in
// the shape caughtMissingCells.ts permits (#870): the call answers as over a cell holding that #REF!.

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
      "=SUM(IFERROR(Missing!A1,1))+NOW()",
      "=SUM(CHOOSE(2,B1,IFERROR(Missing!A1,1)))",
    ];
    formulas.forEach((formula) => C1_STATES.forEach((c1) => assert.equal(answerOf(formula, c1), "#REF!", formula)));
  });
});

describe("IFERROR over a missing sheet where the cell's calculation may draw (#847)", () => {
  const drawnIn = (data: SourceCell[][], at: readonly [number, number], names = [{ name: "MyDraw", refersTo: "=RAND()" }]) =>
    withScriptedDraws([0.9, 0.1], () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, names }])[0]?.data[at[0]]?.[at[1]] ?? null);

  it("answers as before through a defined name that draws", () => {
    assert.deepEqual(drawnIn([[{ v: "=SUM(IFERROR(Missing!A1,1),MyDraw)" }]], [0, 0]), { answer: "#REF!", draws: 0 });
    assert.deepEqual(drawnIn([[{ v: "=SUM(IFERROR(Missing!A1,7))" }]], [0, 0]), { answer: 7, draws: 0 });
  });

  it("answers as before where a draw follows a literal ending in a backslash", () => {
    assert.deepEqual(drawnIn([[{ v: '=SUM(IFERROR(Missing!A1,1),LEN("C:\\"),RAND())' }]], [0, 0]), { answer: "#REF!", draws: 0 });
  });

  it("answers as before beside a database call or a chart", () => {
    const beside = (formula: string): SourceCell[][] => [[{ v: "amount" }, { v: "test" }], [{ v: 10 }, { v: "=RAND()>0.5" }], [{ v: 20 }], [{ v: formula }]];
    ["=SUM(IFERROR(Missing!A1,1),DSUM(A1:A3,1,B1:B2))", "=IF(SUM(IFERROR(Missing!A1,1)),SPARKLINE(A2:A3),0)"].forEach((formula) =>
      assert.deepEqual(drawnIn(beside(formula), [3, 0]), { answer: "#REF!", draws: 1 }, formula),
    );
  });

  it("answers as before where a bound name may stand for a built-in, or a sampler is written", () => {
    [
      "=SUM(IFERROR(Missing!A1,1),LET(PI,SUM,PI(LHS(1,1))))",
      "=SUM(IFERROR(Missing!A1,1),LAMBDA(PI,PI(LHS(1,1)))(SUM))",
      "=SUM(IFERROR(Missing!A1,1),LET(x,2,x))",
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

  it("answers as before in a database call's computed criteria", () => {
    const data = [
      [{ v: "amount" }, { v: "test" }],
      [{ v: 10 }, { v: "=SUM(IFERROR(Missing!$A$1,1),RAND())>1.5" }],
      [{ v: 20 }],
      [{ v: "=DSUM(A1:A3,1,B1:B2)" }],
    ];
    assert.deepEqual(drawnIn(data, [3, 0]), { answer: 0, draws: 0 });
  });
});

const ERROR_CELL = { name: "Err", data: [[{ v: "=Missing!A1" }]] };
const BESIDE: SourceCell[][] = [
  [{ v: 2 }, { v: 3 }],
  [{ v: 4 }, { v: 6 }],
];

/** Sheet S with `formula` in C1 beside `BESIDE`, and its draws, RAND answering 0.9 then 0.1. */
const sheetBeside = (formula: string, sheets: { name: string; data: SourceCell[][] }[] = []) =>
  withScriptedDraws([0.9, 0.1], () => {
    const data = BESIDE.map((row, at) => (at === 0 ? [...row, { v: formula }] : row));
    return new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }, ...sheets])[0];
  });

/** What C1 answers with `formula` in it beside `BESIDE`, and its draws. */
const drawnBeside = (formula: string, sheets: { name: string; data: SourceCell[][] }[] = []) => {
  const { answer, draws } = sheetBeside(formula, sheets);
  return { answer: answer?.data[0]?.[2] ?? null, draws };
};

const ORACLE_CELL = /'?Missing'?!\$?A\$?1/gi;

/** The whole sheet's outcome but the formula's text: every answer, each error's cell and kind, and the draws. */
const outcomeOf = ({ answer, draws }: ReturnType<typeof sheetBeside>) => ({
  data: answer?.data,
  errorPositions: answer?.errorPositions,
  errors: answer?.errors?.map(({ cell, type }) => ({ cell, type })),
  draws,
});

/** The same, with the formula's missing sheet's cells read through a sheet whose cells hold those references. */
const overErrorCell = (formula: string) => outcomeOf(sheetBeside(formula.replace(ORACLE_CELL, "Err!A1"), [ERROR_CELL]));

describe("IFERROR over a missing sheet's cell in a cell that draws, in the shape caughtMissingCells.ts permits (#870)", () => {
  it("answers the issue's rows and a quoted sheet named like a reference, drawing once", () => {
    ["=SUM(IFERROR(Missing!A1,1),RAND())", "=IFERROR(Missing!A1,1)+RAND()", "=IFERROR('R1C1'!A1,1)+RAND()"].forEach((formula) =>
      assert.deepEqual(drawnBeside(formula), { answer: 1.9, draws: 1 }, formula),
    );
  });

  it("answers and draws as over a cell holding the #REF!, in written order", () => {
    [
      "=SUM(IFERROR( 'Missing'!$A$1 ,1),RAND())",
      "=-IFERROR(Missing!A1,B1)*RAND()+RAND()",
      "=SUM(SUM(IFERROR(Missing!A1,RAND())),RAND())",
      "=IFERROR(Missing!A1,A1*RAND())^2/RAND()",
      "=IFERROR(Missing!A1,1)+IFERROR(missing!A1,$B$2)+RAND()",
    ].forEach((formula) => {
      assert.notEqual(drawnBeside(formula).answer, "#REF!", formula);
      assert.deepEqual(outcomeOf(sheetBeside(formula)), overErrorCell(formula), formula);
    });
  });
});

describe("IFERROR over a missing sheet's cell in a cell that draws, outside the shape caughtMissingCells.ts permits (#870)", () => {
  // Each answer and draw count is main's.
  it("answers and draws as before for any other formula", () => {
    const AS_BEFORE: readonly (readonly [string, CellValue, number])[] = [
      ["=IFERROR(Missing!A1,1)+XLOOKUP(ABS(2),A1:A2,B1:B2,OFFSET(A1,RAND(),0))+RAND()", "#REF!", 1],
      ["=SUM(IFERROR(Missing!A1,1),LET(v,RAND(),u,(A1,B1),f,LAMBDA(x,x),f(v)))", "#REF!", 1],
      ["=IFERROR(Missing!A1,1)+RAND()+LEN(FORMULATEXT(C1))", "#REF!", 0],
      ["=SUM(IFERROR(Missing!A1,1),RAND(),XFE1!A1)", "#REF!", 0],
      ["=IFERROR(''!A1,1)+RAND()", "#REF!", 0],
      ["=IFERROR('M]'!A1,1)+RAND()", "#REF!", 0],
      ["=IFERROR(Missing!A01,1)+RAND()", "#REF!", 0],
      ["=SUM(IFERROR(Missing!A1,1),IF(RAND()<0.5,1,2))", "#REF!", 0],
      ["=SUM(IFERROR(Missing!A1,1),Missing!B1,RAND())", "#REF!", 0],
      ["=SUM(B1:IFERROR(Missing!A1,1),RAND())", "#REF!", 1],
      ["=(IFERROR(Missing!A1,1))+RAND()", "#REF!", 0],
      ["=IFERROR(Missing!A1,1)%+RAND()", "#REF!", 0],
      ["=IFERROR(Missing!A1,1)>RAND()", "#REF!", 0],
      ["=SUM(IFERROR((Missing!A1),1),RAND())", "#REF!", 0],
      ["=SUM(IFERROR (Missing!A1,1),RAND())", "#REF!", 0],
      ["=IFERROR(Missing!A1,IFERROR(Missing!A2,1))+RAND()", "#REF!", 0],
      ["=IFERROR(Missing!A1,1)+RAND()+ſUM(1)", "#REF!", 0],
      ["=IFERROR(Missing!A1,1)+RAND()+1SUM(1)", "#REF!", 0],
      ["=IFERROR($!A1,1)+RAND()", "#VALUE!", 1],
      ["=IFERROR(Missing!A1,1)+RAND()+SUM(1)(2)", "#REF!", 0],
      ["=IFERROR(Missing!A1,1)+RAND()+SUM(1) (2)", "#REF!", 0],
      ["=IFERROR(Missing!A1,1)+RAND()+A1 B1", "#REF!", 0],
      ["=IFERROR(Missing!A1,1)+RAND()+SUM((A1,B1))", "#REF!", 0],
      ["=IFERROR(Missing!A1,1)+RAND()+(A1,B1)", "#REF!", 0],
      ["=IFERROR(R1C1!A1,1)+RAND()", "#REF!", 0],
      ["=IFERROR(TRUE!A1,1)+RAND()", "#REF!", 0],
    ];
    AS_BEFORE.forEach(([formula, answer, draws]) => assert.deepEqual(drawnBeside(formula), { answer, draws }, formula));
  });

  it("leaves the whole sheet as before outside the shape", () => {
    const formula = "=(IFERROR(Missing!A1,1))+RAND()";
    const cell = { row: 0, col: 2 };
    assert.deepEqual(sheetBeside(formula), {
      answer: {
        name: "S",
        data: [
          [2, 3, "#REF!"],
          [4, 6],
        ],
        formulas: [{ cell, formula, dependencies: [], result: REF_ERROR }],
        errors: [{ cell, formula, error: "Invalid reference: Missing!A1", type: "invalid_ref" }],
        errorPositions: [{ ...cell, code: "#REF!" }],
      },
      draws: 0,
    });
  });

  it("keeps the cell's formula as written for what reads its text", () => {
    const formula = "=IFERROR(Missing!A1,1)+RAND()";
    const { answer } = withScriptedDraws(
      [0.9],
      () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: "=FORMULATEXT(C1)" }, { v: null }, { v: formula }]] }])[0],
    );
    assert.deepEqual(answer?.data[0], [formula, null, 1.9]);
    assert.equal(answer?.formulas.find(({ cell }) => cell.col === 2)?.formula, formula);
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

describe("IFERROR over the cell's own sheet named in a cell that draws (#870)", () => {
  it("reads the sheet being calculated as present, given no list of sheets or an empty one", () => {
    const sheet = { name: "S", data: [[{ v: 42 }, { v: "=IFERROR(S!A1,1)+RAND()" }]] };
    [undefined, []].forEach((allSheets) =>
      assert.deepEqual(
        withScriptedDraws([0.9], () => new SpreadsheetEngine().calculate(sheet, allSheets).data[0]?.[1]),
        { answer: 42.9, draws: 1 },
      ),
    );
  });
});
