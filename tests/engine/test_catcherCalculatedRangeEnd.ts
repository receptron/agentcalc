// An aggregate beside a draw reads a range ending at an IFERROR or IFNA whose first argument is calculated from
// numbers alone as the range written with the cell it passes (#VALUE! before, #991), in the forms passingRangeEnd.ts
// permits; anything else, a drawing first included, is read as before.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { readsCatcherChain, type ChainReading } from "../../src/engine/passingRangeEnd.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// Draws told apart, so a draw taken out of its turn changes the answer.
const SCRIPT = [0.1, 0.7, 0.3];
// A1 = 1 and A2 = 2 above A3, A4 = 4; the formula is written in A5. A fallback holding a formula is read as before.
const A3_HOLDINGS: readonly StoredCellValue[] = [7, "", "x"];
const rowsHolding = (a3: StoredCellValue): StoredCellValue[][] => [[1], [2], [a3], [4]];

const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** What `formula` answers below `rows` while RAND answers `SCRIPT`, and how many draws it took. */
const drawn = (formula: string, rows: StoredCellValue[][]): { answer: CellValue; draws: number } =>
  withScriptedDraws(SCRIPT, () => shown(valueBelow(rows, formula)));

/** Each formula of `pairs` answers and draws as its written form, over every A3 holding. */
const expectWritten = (pairs: readonly (readonly [string, string])[]): void =>
  A3_HOLDINGS.forEach((a3) =>
    pairs.forEach(([formula, written]) => assert.deepEqual(drawn(formula, rowsHolding(a3)), drawn(written, rowsHolding(a3)), `${formula} over ${a3}`)),
  );

/** `formula` answers and draws as its `LET` form below `rows` while RAND answers `script`. */
function expectLetForm(script: number[], rows: StoredCellValue[][], formula: string, letForm: string): void {
  const read = (text: string) => withScriptedDraws(script, () => shown(valueBelow(rows, text)));
  assert.deepEqual(read(formula), read(letForm), formula);
}

/** What `formula` answers below `rows`, and the calls of `names` it makes, in order. */
function tracedBelow(formula: string, rows: StoredCellValue[][], names: readonly string[]): { answer: CellValue; calls: string[] } {
  const definitions = names.map((name) => functionRegistry.get(name));
  const calls: string[] = [];
  definitions.forEach((definition) => {
    assert.ok(definition);
    functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(definition.name), definition.handler(args, context)) });
  });
  try {
    return { answer: shown(valueBelow(rows, formula)), calls };
  } finally {
    definitions.forEach((definition) => definition && functionRegistry.register(definition));
  }
}

const AGGREGATES = ["SUM", "MAX", "MIN", "AVERAGE", "COUNT"];
// Calculated first arguments each catcher catches, reading no cell.
const CAUGHT_FIRSTS: readonly (readonly [string, string])[] = [
  ["IFERROR", "1/0"],
  ["IFERROR", "SQRT(-1)"],
  ["IFERROR", "NA()"],
  ["IFNA", "NA()"],
];
const SIBLINGS = ["RAND()*10", "5"];

describe("an aggregate over a range ending at a catcher with a calculated first argument", () => {
  it("answers the issue's formulas as the range written", () => {
    expectWritten([
      ["=SUM(A1:IFERROR(1/0,A3),RAND())", "=SUM(A1:A3,RAND())"],
      ["=IFNA(SUM(A1:IFERROR(1/0,A3),RAND()),99)", "=IFNA(SUM(A1:A3,RAND()),99)"],
      ["=MAX(A1:IFNA(NA(),A3),RAND())", "=MAX(A1:A3,RAND())"],
      ["=ROWS(IFERROR(1/0,A3):A4)", "=ROWS(A3:A4)"],
    ]);
  });

  it("answers as the range written beside a draw or a value, either side, for every caught first argument", () => {
    const pairs = AGGREGATES.flatMap((name) =>
      CAUGHT_FIRSTS.flatMap(([catcher, first]) =>
        SIBLINGS.flatMap((sibling): [string, string][] => [
          [`=${name}(A1:${catcher}(${first},A3),${sibling})`, `=${name}(A1:A3,${sibling})`],
          [`=${name}(${sibling},${catcher}(${first},A1):A3)`, `=${name}(${sibling},A1:A3)`],
        ]),
      ),
    );
    expectWritten(pairs);
  });

  it("answers the range end's error where the call does not catch the first argument", () => {
    expectWritten([
      ["=SUM(A1:IFERROR(5,A3),RAND())", "=SUM(#VALUE!,RAND())"],
      ["=SUM(A1:IFNA(1/0,A3),RAND())", "=SUM(#DIV/0!,RAND())"],
    ]);
  });

  it("reads a range whose ends are both catchers, or a chain of three ends", () => {
    expectWritten([
      ["=SUM(IFERROR(1/0,A1):IFNA(NA(),A3),RAND())", "=SUM(A1:A3,RAND())"],
      ["=SUM(A1:IFERROR(1/0,A3):A2,RAND())", "=SUM(A1:A3:A2,RAND())"],
    ]);
  });

  it("calculates the first once, in its turn, and reads a fallback of several cells as the range written", () => {
    const formula = "=SUM(A1:IFERROR(SQRT(-1),A3:A4),RAND())";
    const traced = withScriptedDraws([0.2], () => tracedBelow(formula, rowsHolding(7), ["SQRT", "RAND"])).answer;
    const written = withScriptedDraws([0.2], () => shown(valueBelow(rowsHolding(7), "=SUM(A1:A4,RAND())"))).answer;
    assert.deepEqual(traced, { answer: written, calls: ["SQRT", "RAND"] });
  });

  it("reads each of two chains of catchers beside a draw", () => {
    const rows: StoredCellValue[][] = [[1], [""], [""], [5]];
    ["COUNT", "SUM"].forEach((name) => {
      const formula = `=${name}(IFERROR(1/0,A1):IFERROR(1/0,A4),IFERROR(1/0,A1):IFERROR(1/0,A2),RAND())`;
      assert.deepEqual(drawn(formula, rows), drawn(`=${name}(A1:A4,A1:A2,RAND())`, rows), formula);
    });
  });
});

describe("an aggregate over a range ending at a catcher whose first argument draws", () => {
  it("leaves a drawing first argument as before, so no choice written after it takes its draw", () => {
    expectLetForm(
      [0.7, 0.2, 0.7],
      rowsHolding("=NA()"),
      "=COUNT(IFERROR(1/(RAND()>0.5),A3):IF(RAND()<0.5,A1,A2))",
      "=LET(d,IFERROR(1/(RAND()>0.5),A3),COUNT(d:IF(RAND()<0.5,A1,A2)))",
    );
    expectLetForm(
      [0.2, 0.7, 0.4],
      rowsHolding(7),
      "=SUM(RAND()*10,A1:IFERROR(1/(RAND()>0.5),A3),A1:IF(RAND()<0.5,A2,A4))",
      "=LET(v,RAND()*10,d,IFERROR(1/(RAND()>0.5),A3),SUM(v,A1:d,A1:IF(RAND()<0.5,A2,A4)))",
    );
  });
});

// Every reference holds written values but the one named `B3`, standing for a cell holding a formula.
const readingOf = (ownFormula: string): ChainReading => ({ ownFormula: () => ownFormula, holdsWrittenValues: (reference) => !reference.includes("B3") });
const tells = (arg: string, ownFormula = `=SUM(${arg},RAND())`): boolean => readsCatcherChain(arg, readingOf(ownFormula));

describe("an aggregate over a range ending at a catcher whose fallback holds a formula", () => {
  it("reads the argument as before, the fallback's formula left to the range read", () => {
    assert.deepEqual(drawn("=SUM(A1:IFERROR(1/0,A3),RAND())", rowsHolding("=RAND()")), { answer: "#VALUE!", draws: 2 });
  });
});

describe("an aggregate whose argument chooses a range ending at a catcher", () => {
  it("reads the chosen argument as before, as the choice was decided", () => {
    const rows: StoredCellValue[][] = [
      [1, 10],
      [2, 20],
      [7, 30],
    ];
    const formula = "=IFERROR(SUM(IFERROR(A1:IFERROR(1/0,A3),B1:IFERROR(1/0,B3))),SUM(A1:A3))";
    assert.deepEqual(drawn(formula, rows), drawn("=IFERROR(SUM(IFERROR(A1:A3,B1:B3)),SUM(A1:A3))", rows));
  });
});

describe("an aggregate over a range ending at a catcher beside a reference call", () => {
  it("leaves the argument as before, so the sibling's range is read as the formula's rewrite reads it", () => {
    const rows: StoredCellValue[][] = [[""], [""], [7], [4]];
    const formula = "=COUNTA(A1:IFERROR(1/0,A2),RAND(),INDEX(A1:A4,3):A4)";
    assert.deepEqual(drawn(formula, rows), drawn("=COUNTA(A1:A2,RAND(),INDEX(A1:A4,3):A4)", rows));
  });
});

describe("readsCatcherChain", () => {
  it("permits a range chain of written cells and catchers whose first reads no cell and whose second holds values", () => {
    [
      "A1:IFERROR(1/0,A3)",
      "IFNA(NA(),A1):A3",
      "IFERROR(1/0,A1):IFNA(NA(),A3)",
      "A1:IFERROR(SQRT(-1),A3:A4)",
      "A1:IFERROR(1/0,A3):A2",
      "A1:IFERROR( 5 ,A3)",
    ].forEach((arg) => assert.equal(tells(arg), true, arg));
    assert.equal(tells("A1:IFERROR(1/0,A3)", "=IFNA(MAX(A1:IFERROR(1/0,A3),RAND()*10,$C$1),99)"), true);
  });

  it("refuses an argument of any other shape", () => {
    [
      "",
      "A1",
      "A1:A3",
      "IFERROR(1/0,A3)",
      "A1:IF(TRUE,A3)",
      "A1:SUM(1/0,A3)",
      "A1:IFERROR(1/0,A3)*1",
      "(A1:IFERROR(1/0,A3))",
      "SUM(A1:IFERROR(1/0,A3))",
      "A1:A3:IFERROR",
    ].forEach((arg) => assert.equal(tells(arg), false, arg));
  });

  it("refuses a catcher whose first reads a cell, a name or a draw, or whose second holds a formula", () => {
    [
      "A1:LET(x,A3,x)",
      "A1:IFERROR(A2/0,A3)",
      "A1:IFERROR(+A2,A3)",
      "A1:IFERROR(B3/0,A4)",
      "A1:IFERROR(x/0,A3)",
      "A1:IFERROR(TRUE/0,A3)",
      "A1:IFERROR(RAND()/0,A3)",
      "IFNA(RAND()*NA(),A1):A3",
      "A1:IFERROR(NOW(),A3)",
      "A1:IFERROR(1/0,A3,A2)",
      "A1:IFERROR(1/0,B3)",
      "A1:IFERROR(1/0,A3*1)",
      "A1:IFERROR(1/0,S!A3)",
    ].forEach((arg) => assert.equal(tells(arg), false, arg));
  });

  it("refuses where the cell's formula does not hold the argument, or calls or names anything else", () => {
    const arg = "A1:IFERROR(1/0,A3)";
    [
      "",
      "=SUM(A1:A3,RAND())",
      `=SUM(${arg},INDEX(A1:A4,3):A4)`,
      `=SUM(${arg},OFFSET(A1,1,0))`,
      `=SUM(${arg},IF(RAND()<0.5,A1,A2))`,
      `=SUM(${arg},LET(v,1,v))`,
      `=SUM(${arg},myName)`,
      `=SUM(${arg},S!A1)`,
      `=SUMPRODUCT(${arg})`,
      `=COUNTA(${arg},RAND())`,
    ].forEach((ownFormula) => assert.equal(tells(arg, ownFormula), false, ownFormula));
  });
});
