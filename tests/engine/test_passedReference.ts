// IFERROR, IFNA and LET beside the range operator answer the reference they pass through, as IF, IFS,
// CHOOSE and SWITCH do (#277). The generated check: a nest of passing calls around a cell, beside `:`,
// answers as the cell written directly. Rerun with PASSED_REFERENCE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { passedArgument, passedThrough, type PassingReader } from "../../src/engine/passedReference.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { NA_ERROR, DIV_ZERO_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const [FILLED_ROWS, ROWS, COLUMNS] = [10, 12, 6];
const ROW_STEP = 10;
const GRID = Array.from({ length: ROWS }, (_, row) =>
  Array.from({ length: COLUMNS }, (_cell, col) => ({ v: row < FILLED_ROWS ? row * ROW_STEP + col + 1 : "" })),
);
const SHEET2 = [
  [{ v: 5 }, { v: 6 }],
  [{ v: 7 }, { v: 8 }],
];

/** What `formula` answers on sheet S below a grid of numbers in A1:F10, A11:F12 blank, beside a Sheet2. */
function answer(formula: string): CellValue {
  const data = [...GRID.map((row) => [...row]), [{ v: formula }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([
    { name: "S", data },
    { name: "Sheet2", data: SHEET2 },
  ]);
  assert.ok(sheet, "the sheet is calculated");
  return cellAt(sheet.data, ROWS, 0);
}

const expectAnswers = (cases: readonly (readonly [string, CellValue])[]): void =>
  cases.forEach(([formula, expected]) => assert.deepEqual(answer(formula), expected, formula));

// A1:B2 and A1:C3 summed, and B2:A11 (A2:B11) summed.
const [A1_B2, A1_C3, B2_A11] = [1 + 2 + 11 + 12, 1 + 2 + 3 + 11 + 12 + 13 + 21 + 22 + 23, 927];

describe("passedArgument", () => {
  const values: Record<string, FormulaValue> = { B2: 12, A11: 0, "1/0": DIV_ZERO_ERROR, "NA()": NA_ERROR, "B2:C3": [[12, 13]] };
  const evaluate = (text: string): FormulaValue => values[text] ?? (text === "TRUE" ? true : 0);
  // The choosers' reading turns a table into #VALUE!, as the evaluation loop's does; the first argument's keeps it.
  const reader: PassingReader = {
    evaluate: (text) => (text === "B2:C3" ? VALUE_ERROR : evaluate(text)),
    evaluateKeepingTables: evaluate,
    answersAlike: (text) => !text.includes("DRAW()"),
    letWritten: (text) => ({ "LET(x,B2,x)": "B2", "LET(x,1,x+1)": "1+1" })[text] ?? null,
  };

  it("passes IFERROR's and IFNA's first argument unless its value is the error caught", () => {
    assert.equal(passedArgument("IFERROR(B2,1)", reader), "B2");
    assert.equal(passedArgument("IFNA(B2,1)", reader), "B2");
    assert.equal(passedArgument("IFERROR(A11,C3)", reader), "A11");
    assert.equal(passedArgument("IFERROR(1/0,C3)", reader), "C3");
    assert.equal(passedArgument("IFNA(NA(),C3)", reader), "C3");
    assert.equal(passedArgument("IFNA(1/0,C3)", reader), "1/0");
  });

  it("passes LET's calculation as written in, and what IF, IFS, CHOOSE and SWITCH choose", () => {
    assert.equal(passedArgument("LET(x,B2,x)", reader), "B2");
    assert.equal(passedArgument("LET(x,1,x+1)", reader), "1+1");
    assert.equal(passedArgument("IF(TRUE,B2,C3)", reader), "B2");
    assert.equal(passedArgument("(IF(TRUE,B2,C3))", reader), "B2");
  });

  it("passes nothing for a table first, a malformed call, an undecided LET or any other text", () => {
    assert.equal(passedArgument("IFERROR(B2:C3,1)", reader), null);
    assert.equal(passedArgument("IFNA(B2:C3,1)", reader), null);
    assert.equal(passedArgument("IFERROR(IF(DRAW()<0.5,B2,C3),1)", reader), null);
    assert.equal(passedArgument("IFNA(DRAW(),C3)", reader), null);
    assert.equal(passedArgument("IFERROR(B2)", reader), null);
    assert.equal(passedArgument("IFNA(B2,1,2)", reader), null);
    assert.equal(passedArgument("LET(x,RAND(),x)", reader), null);
    assert.equal(passedArgument("B2", reader), null);
    assert.equal(passedArgument("SUM(B2)", reader), null);
    assert.equal(passedArgument("", reader), null);
  });

  it("follows every passing call to what it reaches, and reaches nothing written empty", () => {
    assert.equal(passedThrough("IF(TRUE,IFERROR(LET(x,B2,x),1))", reader), "B2");
    assert.equal(passedThrough("IFERROR(1/0,IFNA(NA(),C3))", reader), "C3");
    assert.equal(passedThrough("IFERROR(1/0,SUM(C3))", reader), "SUM(C3)");
    assert.equal(passedThrough("IFERROR(1/0,)", reader), null);
    assert.equal(passedThrough("B2", reader), null);
  });
});

describe("the issue's formulas", () => {
  it("answer as their IF spelling", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(B2,1))", A1_B2],
      ["=SUM(A1:IFNA(B2,1))", A1_B2],
      ["=SUM(A1:LET(x,B2,x))", A1_B2],
      ["=COUNTBLANK(A11:LET(x,B12,x))", 4],
      ["=SUM(A1:IF(TRUE,B2))", A1_B2],
      ["=COUNTBLANK(A11:IF(TRUE,B12))", 4],
    ]);
  });

  it("read a blank cell IFERROR or IFNA reaches as its reference, not as a time", () => {
    expectAnswers([
      ["=SUM(B2:IFNA(A11,Sheet2!A1))", B2_A11],
      ["=SUM(B2:IFERROR(A11,Sheet2!A1))", B2_A11],
      ["=COUNTBLANK(A11:IFERROR(B12,1))", 4],
    ]);
  });
});

describe("IFERROR and IFNA beside the range operator", () => {
  it("take the second argument's reference when the first is the error caught, as IF's false branch does", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(1/0,B2))", A1_B2],
      ["=SUM(A1:IF(ISERROR(1/0),B2))", A1_B2],
      ["=SUM(A1:IFNA(NA(),B2))", A1_B2],
      ["=SUM(A1:IFERROR(#REF!,B2))", A1_B2],
      ["=SUM(IFERROR(B2,1):A1)", A1_B2],
    ]);
  });

  it("answer the error an uncaught first argument is, and #VALUE! for a value", () => {
    expectAnswers([
      ["=ROWS(A1:IFERROR(B2:C3,D5))", "#VALUE!"],
      ["=COLUMNS(A1:IFNA(B2:C3,1))", "#VALUE!"],
      ["=SUM(A1:IFNA(1/0,B2))", "#DIV/0!"],
      ["=SUM(A1:IFERROR(1/0,1/0))", "#DIV/0!"],
      ["=SUM(A1:IFERROR(5,B2))", "#VALUE!"],
      ["=SUM(A1:IFERROR(1/0,5))", "#VALUE!"],
      ["=SUM(A1:IFERROR(B2:C3,1))", "#VALUE!"],
    ]);
  });
});

describe("a first argument that may answer anew", () => {
  it("is not followed, so neither draw decides the reference, as on main", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(IF(RAND()<0.5,B2,C3),D5))", "#VALUE!"],
      ["=SUM(A1:IFERROR(IF(RAND()<0.5,B2,1/0),C3))", "#VALUE!"],
      ["=SUM(A1:IFNA(IF(RAND()<0.5,B2,C3),D5))", "#VALUE!"],
    ]);
  });
});

describe("LET beside the range operator", () => {
  it("answers the reference its calculation reaches, through names bound to names and shadowed", () => {
    expectAnswers([
      ["=SUM(A1:LET(x,B2,y,x,y))", A1_B2],
      ["=SUM(A1:LET(x,B2,LET(x,C3,x)))", A1_C3],
      ["=SUM(A1:LET(x,C3,LET(y,B2,x)))", A1_C3],
      ["=SUM(A1:LET(x,B2:C3,x))", A1_C3],
    ]);
  });

  it("answers #VALUE! for a calculation that is no reference, and a bound error as it is", () => {
    expectAnswers([
      ["=SUM(A1:LET(x,RAND(),B2))", "#VALUE!"],
      ["=SUM(A1:LET(x,B2,x+1))", "#VALUE!"],
      ['=SUM(A1:LET(x,B2,"t"))', "#VALUE!"],
      ["=SUM(A1:LET(x,1/0,x))", "#DIV/0!"],
    ]);
  });
});

describe("passing calls nested and on sheets", () => {
  it("nest with IF and CHOOSE either way round", () => {
    expectAnswers([
      ["=SUM(A1:IF(TRUE,IFERROR(B2,1)))", A1_B2],
      ["=SUM(A1:CHOOSE(2,B1,LET(x,B2,x)))", A1_B2],
      ["=SUM(A1:IFERROR(IF(FALSE,1,C3),B2))", A1_C3],
      ["=SUM(A1:LET(x,CHOOSE(2,B1,B2),x))", A1_B2],
      ["=IF(TRUE,SUM(A1:IFNA(B2,1)))", A1_B2],
    ]);
  });

  it("reach a reference call as IF does where the chain is read as the formula is evaluated", () => {
    expectAnswers([
      ["=ROWS(A1:IF(TRUE,OFFSET(C3,0,0)))", 3],
      ["=ROWS(A1:IFERROR(1/0,OFFSET(C3,0,0)))", 3],
      ["=ROWS(A1:LET(x,1,OFFSET(C3,0,0)))", 3],
      ['=COLUMNS(IFNA(INDIRECT("C3"),E1):A1)', 3],
    ]);
  });

  it("keep a chain on one sheet, and answer #VALUE! across two", () => {
    expectAnswers([
      ["=SUM(S!A1:IFERROR(S!B2,1))", A1_B2],
      ["=SUM(Sheet2!A1:IFNA(Sheet2!B2,1))", 5 + 6 + 7 + 8],
      ["=SUM(Sheet2!A1:LET(x,Sheet2!B2,x))", 5 + 6 + 7 + 8],
      ["=SUM(A1:IFERROR(Sheet2!B2,1))", "#VALUE!"],
      ["=SUM(Sheet2!A1:LET(x,B2,x))", "#VALUE!"],
    ]);
  });
});

const baseSeed = Number(process.env["PASSED_REFERENCE_SEED"] ?? Date.now() % 1_000_000);
const DECOYS = ["B1", "F9", "7", "1/0"];
const TARGETS = ["B2", "C3", "E5", "A11", "B12", "F12"];

// A LET binding an IFERROR or IFNA binds its value, not its reference, and one binding an error is not written in,
// wherever it is read (`ROW(LET(x,IFNA(B2,1),x))`, `ROW(LET(x,1/0,y,B2,y))` are #VALUE!), so a LET wraps only calls
// holding neither and binds no error.
const BINDS_A_VALUE = /IFERROR|IFNA/;
const LET_DECOYS = ["B1", "F9", "7"];

/** A passing call that answers `inner`, a decoy in each argument it does not pass. */
function wrapped(inner: string, random: Random): string {
  const decoy = pick(random, DECOYS);
  const letDecoy = pick(random, LET_DECOYS);
  const lets = BINDS_A_VALUE.test(inner) ? [] : [`LET(x,${inner},x)`, `LET(x,${letDecoy},y,${inner},y)`, `LET(x,${inner},LET(y,x,y))`];
  return pick(random, [
    `IF(TRUE,${inner},${decoy})`,
    `CHOOSE(2,${decoy},${inner})`,
    `IFERROR(${inner},${decoy})`,
    `IFNA(${inner},${decoy})`,
    `IFERROR(1/0,${inner})`,
    `IFNA(NA(),${inner})`,
    ...lets,
  ]);
}

const READERS = ["SUM(A1:#)", "SUM(#:A1)", "COUNTBLANK(A1:#)", "ROWS(B3:#)", "COLUMNS(#:F1)"];

describe(`a reference passed through generated calls beside the range operator (seed ${baseSeed})`, () => {
  it("answers as the cell written directly", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 120 }).forEach(() => {
      const target = pick(random, TARGETS);
      const reader = pick(random, READERS);
      const nested = Array.from({ length: 1 + Math.floor(random() * 3) }).reduce<string>((inner) => wrapped(inner, random), target);
      const [through, direct] = [reader.replace("#", nested), reader.replace("#", target)];
      assert.deepEqual(answer(`=${through}`), answer(`=${direct}`), `seed ${baseSeed}: ${through}`);
    });
  });
});
