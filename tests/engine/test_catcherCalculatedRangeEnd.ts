// A range ending at an IFERROR or IFNA whose first argument is calculated reads as the range written with the
// reference it passes: an aggregate beside a draw reads its cells (#VALUE! before), and a fallback holding an error is
// passed, its error read only where the range's cells are (#991).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { endsAtPassingCall } from "../../src/engine/passingRangeEnd.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// Draws told apart, so a draw taken out of its turn changes the answer.
const SCRIPT = [0.1, 0.7, 0.3];
// A1 = 1 and A2 = 2 above A3, A4 = 4; the formula is written in A5.
const A3_HOLDINGS: readonly StoredCellValue[] = [7, "=NA()", "=1/0", "", "x"];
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

const AGGREGATES = ["SUM", "MAX", "MIN", "AVERAGE", "COUNT", "COUNTA"];
// Calculated first arguments each catcher catches, answering alike.
const CAUGHT_FIRSTS: readonly (readonly [string, string])[] = [
  ["IFERROR", "1/0"],
  ["IFERROR", "A2/0"],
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

  it("takes a drawn first argument's draw in its turn, before or after the other draws", () => {
    expectWritten([
      ["=SUM(A1:IFERROR(RAND()/0,A3),RAND()*10)", "=SUM(RAND()*0,A1:A3,RAND()*10)"],
      ["=SUM(RAND()*10,A1:IFERROR(RAND()/0,A3))", "=SUM(RAND()*10,RAND()*0,A1:A3)"],
      ["=SUM(RAND()*10,IFNA(RAND()*NA(),A1):A3,RAND()*100)", "=SUM(RAND()*10,RAND()*0,A1:A3,RAND()*100)"],
    ]);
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
      ["=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,A3),RAND()*10)", "=SUM(RAND()*0,A1:A3,RAND()*10)"],
    ]);
  });

  it("reads each of two chains whose drawn end keeps a catcher beside it, a draw each in turn", () => {
    const rows: StoredCellValue[][] = [[1], [""], [""], [5]];
    ["COUNT", "SUM"].forEach((name) => {
      const formula = `=${name}(IFERROR(RAND()/0,A1):IFERROR(1/0,A4),IFERROR(RAND()/0,A1):IFERROR(1/0,A2))`;
      assert.deepEqual(drawn(formula, rows), { answer: drawn(`=${name}(A1:A4,A1:A2)`, rows).answer, draws: 2 }, formula);
    });
  });

  it("reads the cell a choice before the catcher picks, and a first argument written with a sign, as the range written", () => {
    const rows: StoredCellValue[][] = [[1], [""], [""], [5]];
    assert.deepEqual(drawn("=SUM(IF(RAND()<2,A1,A2):IFERROR(RANDBETWEEN(2,1),A4))", rows), { answer: drawn("=SUM(A1:A4)", rows).answer, draws: 2 });
    const signed: StoredCellValue[][] = [[1], [""], [""]];
    assert.equal(shown(valueBelow(signed, "=SUM(A1:IFERROR(+A2,A3))")), shown(valueBelow(signed, "=SUM(A1:A2)")));
  });
});

describe("endsAtPassingCall", () => {
  it("tells a range chain of written cells and at least one IFERROR, IFNA or LET end", () => {
    ["A1:IFERROR(1/0,A3)", "IFNA(NA(),A1):A3", "IFERROR(1/0,A1):IFNA(NA(),A3)", "A1:LET(x,A3,x)", "A1:IFERROR(1/0,A3):A2", "S!A1:IFERROR(1/0,A3)"].forEach(
      (arg) => assert.equal(endsAtPassingCall(arg), true, arg),
    );
  });

  it("refuses anything else", () => {
    [
      "",
      "A1",
      "A1:A3",
      "IFERROR(1/0,A3)",
      "A1:IF(TRUE,A3)",
      "IF(TRUE,A1):IFERROR(1/0,A3)",
      "A1:IFERROR(1/0,A3)*1",
      "(A1:IFERROR(1/0,A3))",
      "A1:IFERROR(1/0,A3)+A2",
      "SUM(A1:IFERROR(1/0,A3))",
      "A1:A3:IFERROR",
    ].forEach((arg) => assert.equal(endsAtPassingCall(arg), false, arg));
  });
});
