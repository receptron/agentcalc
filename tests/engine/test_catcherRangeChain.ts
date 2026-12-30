// A range whose ends are catchers, one of them drawing, answers as the same range written with nothing drawn: each
// catcher passes its fallback cell, each draw taken once and in its written order (#689).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { heldAround, isCatcherCall, keptStart, laterCatchers, rightCatcher } from "../../src/engine/catcherRangePartner.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1 = 1, A2:A3 blank, A4 = 5. The formula is written in A5.
const ROWS: StoredCellValue[][] = [[1], [""], [""], [5]];
// RAND answers these in turn, and the same values written in place of the draws stand for them drawn nothing.
const SCRIPT = [0.4, 0.7, 0.2];

const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** What `formula` answers below `ROWS` while RAND answers `SCRIPT`, and how many draws it took. */
const drawn = (formula: string): { answer: CellValue; draws: number } => withScriptedDraws(SCRIPT, () => shown(valueBelow(ROWS, formula)));

/** `formula` with each `RAND()` written as the value `SCRIPT` gives it in written order, and `RANDBETWEEN(2,1)` as
 *  another call failing with #NUM!. */
function drawingNothing(formula: string): string {
  const turn = { at: 0 };
  const values = formula.replace(/RAND\(\)/g, () => String(SCRIPT[turn.at++] ?? 0));
  return values.replaceAll("RANDBETWEEN(2,1)", "SQRT(-1)");
}

const always = (): boolean => true;

describe("catcherRangePartner", () => {
  it("finds the catcher ending a range after a call, plain cells between", () => {
    const text = "IFERROR(RAND(),A1):IFNA(B1,A2)";
    assert.deepEqual(rightCatcher(text, text.indexOf(")", text.indexOf("A1"))), { start: 19, close: text.length - 1 });
    const chain = "IFNA(1,A1) : A3:$B$4: IFERROR(2,A2):IFNA(3,A3)";
    assert.deepEqual(
      laterCatchers(chain, chain.indexOf(")"), always).map(({ start, close }) => chain.slice(start, close + 1)),
      ["IFERROR(2,A2)", "IFNA(3,A3)"],
    );
  });

  it("finds none past anything else, a spaced bracket, an unclosed call or the text's end", () => {
    [
      "X:IF(1,A1)",
      "X:IFERROR (1,A1)",
      "X:IFERROR(1,A1",
      "X+IFERROR(1,A1)",
      "X:A1+IFNA(1,A1)",
      "X:Sheet2!A1:IFNA(1,A1)",
      "X:A1(1):IFNA(1,A1)",
      "X",
      "X:",
    ].forEach((text) => assert.equal(rightCatcher(text, 0), null, text));
    assert.equal(rightCatcher("", 0), null);
    assert.equal(rightCatcher("X", 5), null);
  });

  it("stops the chain at a catcher the caller refuses", () => {
    const chain = "X:IFNA(1,A1):IFNA(2,A2)";
    assert.deepEqual(laterCatchers(chain, 0, ({ start }) => start < chain.lastIndexOf("IFNA")).length, 1);
    assert.deepEqual(
      laterCatchers(chain, 0, () => false),
      [],
    );
  });

  it("tells a catcher call by its name touching its bracket", () => {
    assert.ok(isCatcherCall("IFERROR(1,A1)") && isCatcherCall("ifna(1,A1)"));
    ["IFERROR (1,A1)", "IF(1,A1)", "IFERRORS(1)", "", "A1"].forEach((text) => assert.ok(!isCatcherCall(text), text));
  });

  it("writes a call and the later ones as the text held, and finds a start a rewrite kept", () => {
    assert.equal(heldAround("S(I(1):J(2):K(3))", { start: 2, close: 5 }, [{ start: 7, close: 10 }], "A1"), "S(A1:A1:K(3))");
    assert.equal(heldAround("I(1)", { start: 0, close: 3 }, [], "A1"), "A1");
    assert.equal(keptStart("S(I(1):J(2))", "S(A1:J(2))", 7), 5);
    assert.equal(keptStart("S(I(1):J(2))", "S(A1:K(2))", 7), null);
  });
});

describe("a range whose ends are catchers, one drawing", () => {
  it("answers as the range written drawing nothing, each draw taken once", () => {
    [
      ["=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,A2))", 1, 1],
      ["=SUM(IFERROR(RAND()/0,A1):IFERROR(RAND()/0,A2))", 1, 2],
      ["=SUM(IFNA(RAND()+NA(),A2):IFNA(RAND()/0,A4))", "#DIV/0!", 2],
      ["=SUM(IFERROR(RAND()/0,A1):A3:IFERROR(RAND()/0,A4))", 6, 2],
      ["=SUM(IFERROR(NOW()/0,A1):IFERROR(1/0,A4))", 6, 0],
      ["=SUM(IF(RAND()<2,A1,A2):IFERROR(RANDBETWEEN(2,1),A4))", 6, 2],
    ].forEach(([formula = "", answer, draws]) => {
      const written = String(formula);
      assert.deepEqual(drawn(written), { answer, draws }, written);
      assert.deepEqual(drawn(drawingNothing(written)).answer, answer, drawingNothing(written));
    });
  });

  it("draws the left end first, as written", () => {
    // Drawn in written order, 0.4 then 0.7 make both quotients divide by zero; drawn the other way round, neither does.
    assert.deepEqual(drawn("=SUM(IFERROR(1/(RAND()-0.4),A1):IFERROR(1/(RAND()-0.7),A4))"), { answer: 6, draws: 2 });
  });

  it("answers as the range written drawing nothing over generated catchers", () => {
    const drawingFirsts = ["RAND()/0", "RAND()+NA()", "RANDBETWEEN(2,1)", "RAND()"];
    const lefts = drawingFirsts.flatMap((first) => ["IFERROR", "IFNA"].flatMap((name) => ["A1", "A2"].map((fallback) => `${name}(${first},${fallback})`)));
    const rights = ["RAND()/0", "1/0", "NA()"].flatMap((first) => ["IFERROR", "IFNA"].map((name) => `${name}(${first},A4)`));
    const formulas = lefts.flatMap((left) => rights.flatMap((right) => [`=SUM(${left}:${right})`, `=ROWS(${left}:${right})`]));
    formulas.forEach((formula) => assert.deepEqual(drawn(formula).answer, drawn(drawingNothingChecked(formula)).answer, formula));
  });

  it("leaves a lifted right end holding the left back, and a spaced one, as before", () => {
    [
      ["=ROWS(IFERROR(1/0,A1):IFERROR(RANDARRAY(1)/0,A4))", "#VALUE!", 0],
      ["=SUM(IFERROR(RAND()/0,A1):IFERROR (RAND()/0,A4))", "#VALUE!", 1],
    ].forEach(([formula = "", answer, draws]) => assert.deepEqual(drawn(String(formula)), { answer, draws }, String(formula)));
  });
});

/** `drawingNothing(formula)`, checked to draw nothing. */
function drawingNothingChecked(formula: string): string {
  const written = drawingNothing(formula);
  assert.equal(drawn(written).draws, 0, written);
  return written;
}
