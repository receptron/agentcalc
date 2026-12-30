// A plain reader of one chain of ranges whose ends are catchers, one of them drawing, answers as the same formula with
// nothing drawn: each catcher passes its fallback cell, each draw taken once and in its written order (#689). Any other
// formula reads as before.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  catcherOpening,
  heldAround,
  isCatcherChainFormula,
  keptStart,
  laterCatchers,
  rightCatcher,
  boxReference,
  boxSize,
  boxHolds,
  chainBox,
} from "../../src/engine/catcherRangePartner.ts";
import { answersValueByGrammar } from "../../src/engine/valueGrammar.ts";
import { functionRegistry, isPublicBuiltIn } from "../../src/engine/registry.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import type { CellArea } from "../../src/engine/cellArea.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1 = 1, A2:A3 blank, A4 = 5. The formula is written in A5.
const ROWS: StoredCellValue[][] = [[1], [""], [""], [5]];
// RAND answers these in turn, and the same values written in place of the draws stand for them drawn nothing.
const SCRIPT = [0.4, 0.7, 0.2];
const CLOCK = 46000;
// The formula cell the unit cases read from, past the cells they write: J10.
const BELOW = { row: 9, col: 9 };
const awayFromBelow = (box: CellArea): boolean => !boxHolds(box, BELOW);
// Long enough that a recursive walk of the chain would overflow the stack.
const LONG = 12000;
const DRAW_CALL = /RAND(?:BETWEEN)?\(/g;

const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);
const answersValue = (text: string): boolean => answersValueByGrammar(text, isPublicBuiltIn);

/** What `formula` answers below `ROWS` while RAND answers `SCRIPT`, and how many draws it took. */
const drawn = (formula: string, rows: StoredCellValue[][] = ROWS): { answer: CellValue; draws: number } =>
  withScriptedDraws(SCRIPT, () => shown(valueBelow(rows, formula)));

/** How many draws `formula` writes. */
const writtenDraws = (formula: string): number => formula.match(DRAW_CALL)?.length ?? 0;

/** `formula` with each `RAND()` written as the value `SCRIPT` gives it in written order, and `RANDBETWEEN(2,1)` as
 *  another call failing with #NUM!; checked to draw nothing. */
function drawingNothing(formula: string): string {
  const turn = { at: 0 };
  const values = formula.replace(/RAND\(\)/g, () => String(SCRIPT[turn.at++] ?? 0));
  const written = values.replaceAll("RANDBETWEEN(2,1)", "SQRT(-1)");
  assert.equal(drawn(written).draws, 0, written);
  return written;
}

/** What `formula` answers below `ROWS` while NOW and TODAY answer `CLOCK`, and the calls to RAND, RANDBETWEEN, NOW
 *  and TODAY in the order made. */
function tracedCalls(formula: string): { answer: CellValue; calls: string[] } {
  const now = functionRegistry.get("NOW");
  const rand = functionRegistry.get("RAND");
  const between = functionRegistry.get("RANDBETWEEN");
  const today = functionRegistry.get("TODAY");
  assert.ok(now && rand && between && today);
  const calls: string[] = [];
  const traced =
    (name: string, answer: typeof rand.handler): typeof rand.handler =>
    (...args) => {
      calls.push(name);
      return answer(...args);
    };
  functionRegistry.register({ ...now, handler: traced("NOW", () => CLOCK) });
  functionRegistry.register({ ...rand, handler: traced("RAND", rand.handler) });
  functionRegistry.register({ ...between, handler: traced("RANDBETWEEN", between.handler) });
  functionRegistry.register({ ...today, handler: traced("TODAY", () => CLOCK) });
  try {
    return { answer: shown(valueBelow(ROWS, formula)), calls };
  } finally {
    functionRegistry.register(now);
    functionRegistry.register(between);
    functionRegistry.register(today);
    functionRegistry.register(rand);
  }
}

// Formulas outside the permitted shape, each for one reason.
const REFUSED = [
  "=SUM(IFERROR(RAND()/0,A1):A3)",
  "=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,A2),1)",
  "=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,A2))+RAND()",
  "=ABS(IFERROR(RAND()/0,A1):IFERROR(1/0,A2))",
  "=IFERROR(RAND()/0,A1):IFERROR(1/0,A2)",
  "=SUM(IF(RAND()<2,A1,A2):IFERROR(1/0,A2))",
  "=SUM(IFERROR(IF(RAND()<1,1/0,1),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RAND(),A1):IFERROR(1/0,A2:A3))",
  "=SUM(IFERROR(RAND(),A1):IFERROR(1/0,B1,C1))",
  "=SUM(IFERROR(RAND(),Sheet2!A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RANDARRAY(1)/0,A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(OFFSET(A1,0,0)/0,A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(x/0,A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(E*RAND()/0,A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(NA()*RAND(),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(1/0*RAND(),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(A1*RAND(),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(NOW()+RAND(),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RANDBETWEEN(A1,2),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RANDBETWEEN(1,2)+RAND(),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(1E999*RAND(),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(NOW(1),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RAND()+NA()*NOW(),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(NA()*TODAY(),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(TODAY(1),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(NA(NOW()),A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RAND(1)/0,A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RAND() A1/0,A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RAND() RAND()/0,A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RAND() / 0,A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,A2):)",
  "=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,A2) :)",
  "=SUM(:IFERROR(RAND()/0,A1):IFERROR(1/0,A2))",
  '=SUM(IFERROR("a"/0,A1):IFERROR(1/0,A2))',
  "=SUM(IFERROR({1}/0,A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RAND ()/0,A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR (RAND()/0,A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,A2)",
  "=SUM((IFERROR(RAND()/0,A1):IFERROR(1/0,A2)))",
  "=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,A2) A1:A4)",
  "=COUNTBLANK(IFERROR(RAND()/0,A1):IFERROR(1/0,A2))",
  "=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,K12))",
  "=SUM(IFERROR(J10/0,A1):IFERROR(1/0,A2))",
  "",
  "SUM()",
];

describe("catcherRangePartner", () => {
  it("finds the catchers ending a chain after a call, plain cells between", () => {
    const text = "IFERROR(RAND(),A1):IFNA(B1,A2)";
    assert.deepEqual(rightCatcher(text, text.indexOf(")", text.indexOf("A1"))), { start: 19, close: text.length - 1 });
    const chain = "IFNA(1,A1) : A3:$B$4: IFERROR(2,A2):IFNA(3,A3)";
    assert.deepEqual(
      laterCatchers(chain, chain.indexOf(")")).map(({ start, close }) => chain.slice(start, close + 1)),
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
    assert.deepEqual(laterCatchers("X+IFNA(1,A1)", 0), []);
  });

  it("walks a long chain without overflowing the stack", () => {
    const chain = `X:${"A1:".repeat(LONG)}IFNA(1,A1):IFNA(2,A2)`;
    assert.equal(laterCatchers(chain, 0).length, 2);
    assert.ok(!isCatcherChainFormula(`=SUM(${"A1:".repeat(LONG)}IFERROR(RAND()/0,A1):A4)`, answersValue, awayFromBelow));
  });

  it("tells a catcher call by its name touching its bracket", () => {
    assert.equal(catcherOpening("IFERROR(1,A1)"), "IFERROR(");
    assert.equal(catcherOpening("ifna(1,A1)"), "ifna(");
    ["IFERROR (1,A1)", "IF(1,A1)", "IFERRORS(1)", "", "A1"].forEach((text) => assert.equal(catcherOpening(text), null, text));
  });

  it("writes a call and the later ones as the text held, and finds a start a rewrite kept", () => {
    assert.equal(heldAround("S(I(1):J(2):K(3))", { start: 2, close: 5 }, [{ start: 7, close: 10 }], "A1"), "S(A1:A1:K(3))");
    assert.equal(heldAround("I(1)", { start: 0, close: 3 }, [], "A1"), "A1");
    assert.equal(keptStart("S(I(1):J(2))", "S(A1:J(2))", 7), 5);
    assert.equal(keptStart("S(I(1):J(2))", "S(A1:K(2))", 7), null);
  });
});

describe("isCatcherChainFormula", () => {
  it("permits a plain reader of one chain of two catchers or more, plain cells between", () => {
    [
      "=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,A2))",
      "COUNTA(IFNA(RAND()+NA(),$A$1) : A3:IFERROR(1/(RAND()-0.4),A4))",
      "=ROWS(IFERROR(RANDBETWEEN(2,1),A1):IFERROR(NOW()/0,A2):IFNA(TODAY()*NA(),A3))",
      "=MAX(IFERROR(2E3/0,A1):IFERROR(A1/0,A2))",
      "=SUM(IFERROR(1E5*RAND()/0,A1):IFERROR(-(2*RAND())/0,A2))",
      "=SUM(IFERROR(RAND()+RAND()/0,A1):IFERROR(RANDBETWEEN(2,1),A2))",
      "=SUM(IFERROR( RAND()/0 ,A1) : IFERROR(1/0,A2) )",
    ].forEach((formula) => assert.ok(isCatcherChainFormula(formula, answersValue, awayFromBelow), formula));
  });

  it("boxes the cells a chain writes, numbers such as 1E5 left out", () => {
    assert.deepEqual(chainBox("C1:IFNA(A3/0,$A$1)"), { firstRow: 0, lastRow: 2, firstCol: 0, lastCol: 2 });
    assert.deepEqual(chainBox("IFERROR(1E5*RAND(),A1):A2"), { firstRow: 0, lastRow: 1, firstCol: 0, lastCol: 0 });
    assert.deepEqual(chainBox("IFERROR(E5*RAND(),A1):A2"), { firstRow: 0, lastRow: 4, firstCol: 0, lastCol: 4 });
    assert.equal(chainBox(""), null);
    assert.ok(boxHolds({ firstRow: 0, lastRow: 2, firstCol: 0, lastCol: 2 }, { row: 1, col: 1 }));
    assert.ok(!boxHolds({ firstRow: 0, lastRow: 2, firstCol: 0, lastCol: 2 }, { row: 3, col: 0 }));
    assert.equal(boxReference({ firstRow: 0, lastRow: 1, firstCol: 25, lastCol: 26 }), "Z1:AA2");
    assert.equal(boxSize({ firstRow: 0, lastRow: 1, firstCol: 25, lastCol: 26 }), 4);
    assert.equal(chainBox(`IFERROR(1,B2):${"A1:".repeat(LONG * 10)}C3`)?.lastCol, 2);
    assert.ok(isCatcherChainFormula(`=SUM(IFERROR(RAND()/0,A1):${"A1:".repeat(LONG * 10)}IFERROR(RAND()/0,A2))`, answersValue, awayFromBelow));
  });

  it("refuses a chain whose box the caller refuses", () => {
    assert.ok(!isCatcherChainFormula("=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,A2))", answersValue, () => false));
  });

  it("refuses any other formula", () => {
    REFUSED.forEach((formula) => assert.ok(!isCatcherChainFormula(formula, answersValue, awayFromBelow), formula));
  });
});

describe("a plain reader of a chain whose ends are catchers, one drawing", () => {
  it("answers as the formula drawing nothing, each draw taken once", () => {
    [
      ["=SUM(IFERROR(RAND()/0,A1):IFERROR(1/0,A2))", 1, 1],
      ["=SUM(IFERROR(RAND()/0,A1):IFERROR(RAND()/0,A2))", 1, 2],
      ["=SUM(IFNA(RAND()+NA(),A2):IFNA(RAND()/0,A4))", "#DIV/0!", 2],
      ["=SUM(IFERROR(RAND()/0,A1):A3:IFERROR(RAND()/0,A4))", 6, 2],
      ["=SUM(IFERROR(RAND()/0,A1):A4:IFERROR(RAND()/0,A2))", 6, 2],
      ["=SUM(IFERROR(1E5*RAND()/0,A1):IFERROR(RAND()/0,A4))", 6, 2],
      ["=SUM(IFERROR(1E+5*RAND()/0,A1):IFERROR(RAND()/0,A4))", 6, 2],
    ].forEach(([formula = "", answer, draws]) => {
      const written = String(formula);
      assert.deepEqual(drawn(written), { answer, draws }, written);
      assert.deepEqual(drawn(drawingNothing(written)).answer, answer, written);
    });
  });

  it("answers as the formula drawing nothing under each permitted reader", () => {
    const chain = "IFERROR(RAND()/0,A1):IFERROR(RAND()/0,A4)";
    const expected: readonly (readonly [string, CellValue])[] = [
      ["SUM", 6],
      ["COUNT", 2],
      ["COUNTA", 2],
      ["ROWS", 4],
      ["COLUMNS", 1],
      ["AVERAGE", 3],
      ["MIN", 1],
      ["MAX", 5],
    ];
    expected.forEach(([reader, answer]) => assert.deepEqual(drawn(`=${reader}(${chain})`), { answer, draws: 2 }, reader));
  });

  it("answers as the formula drawing nothing over generated catchers, each written draw taken once", () => {
    const drawingFirsts = ["RAND()/0", "RAND()+NA()", "RANDBETWEEN(2,1)", "RAND()"];
    const lefts = drawingFirsts.flatMap((first) => ["IFERROR", "IFNA"].flatMap((name) => ["A1", "A2"].map((fallback) => `${name}(${first},${fallback})`)));
    const rights = ["RAND()/0", "1/0", "NA()"].flatMap((first) => ["IFERROR", "IFNA"].map((name) => `${name}(${first},A4)`));
    const formulas = lefts.flatMap((left) => rights.flatMap((right) => [`=SUM(${left}:${right})`, `=ROWS(${left}:${right})`]));
    formulas.forEach((formula) => {
      const live = drawn(formula);
      assert.deepEqual(live.answer, drawn(drawingNothing(formula)).answer, formula);
      assert.equal(live.draws, writtenDraws(formula), formula);
    });
  });
});

describe("the order a permitted chain draws and reads the clock in", () => {
  it("draws the ends in written order", () => {
    // Drawn in written order, 0.4, 0.7 then 0.2 make each quotient divide by zero; drawn in any other order, some do not.
    assert.deepEqual(drawn("=SUM(IFERROR(1/(RAND()-0.4),A1):IFERROR(1/(RAND()-0.7),A4))"), { answer: 6, draws: 2 });
    assert.deepEqual(drawn("=SUM(IFERROR((RAND()-0.4)^-1,A1):IFERROR((RAND()-0.7)^-1,A4):IFERROR((RAND()-0.2)^-1,A2))"), { answer: 6, draws: 3 });
    assert.deepEqual(drawn("=SUM(IFERROR((RAND()-0.7)^-1,A1):IFERROR((RAND()-0.4)^-1,A4))"), { answer: "#VALUE!", draws: 2 });
  });

  it("reads the clock once, answering as the clock's value written", () => {
    const formula = "=SUM(IFERROR(NOW()/0,A1):IFERROR(1/0,A4))";
    assert.deepEqual(tracedCalls(formula), { answer: 6, calls: ["NOW"] });
    assert.equal(drawn(formula.replace("NOW()", String(CLOCK))).answer, 6);
  });

  it("reads a clock written after a draw, once, after the draw", () => {
    const formula = "=SUM(IFERROR(RAND()/0,A1):IFERROR(NOW(),A4))";
    const seen = withScriptedDraws(SCRIPT, () => tracedCalls(formula));
    assert.deepEqual(seen, { answer: { answer: "#VALUE!", calls: ["RAND", "NOW"] }, draws: 1 });
  });

  it("reads TODAY once, before a later draw, and takes several draws in one first argument", () => {
    const today = withScriptedDraws(SCRIPT, () => tracedCalls("=SUM(IFERROR(TODAY()/0,A1):IFERROR(RAND()/0,A4))"));
    assert.deepEqual(today, { answer: { answer: 6, calls: ["TODAY", "RAND"] }, draws: 1 });
    // Drawn in written order, 0.7 makes the left end divide by zero and 0.2 the right; with the first two swapped the left is finite.
    assert.deepEqual(drawn("=SUM(IFERROR(RAND()+1/(RAND()-0.7),A1):IFERROR(1/(RAND()-0.2),A4))"), { answer: 6, draws: 3 });
  });

  it("reads a cell written after a draw in a first argument", () => {
    const formula = "=SUM(IFERROR(RAND()/0,A1):IFERROR(1/(RAND()-A4),A2))";
    assert.deepEqual(drawn(formula, [[1], [""], [""], [0.7]]), { answer: 1, draws: 2 });
    assert.deepEqual(drawn(formula, [[1], [""], [""], [5]]), { answer: "#VALUE!", draws: 2 });
  });

  it("reads a clock after a draw in one first argument, in written order", () => {
    ["NOW", "TODAY"].forEach((clock) => {
      const formula = `=SUM(IFERROR(RAND()+1/(${clock}()-46000),A1):IFERROR(1/(RAND()-0.7),A4))`;
      const seen = withScriptedDraws(SCRIPT, () => tracedCalls(formula));
      assert.deepEqual(seen, { answer: { answer: 6, calls: ["RAND", clock, "RAND"] }, draws: 2 }, clock);
      assert.equal(drawn(`=SUM(IFERROR(0.4+1/(${CLOCK}-46000),A1):IFERROR(1/(0.7-0.7),A4))`).answer, 6);
    });
  });

  it("reads as before where a call that fails stands before a clock read", () => {
    const formula = "=SUM(IFERROR(RAND()+NA()*NOW(),A1):IFERROR(1/(NOW()-46000),A4))";
    const seen = withScriptedDraws(SCRIPT, () => tracedCalls(formula));
    assert.deepEqual(seen, { answer: { answer: "#VALUE!", calls: ["RAND"] }, draws: 1 });
  });

  it("takes a RANDBETWEEN draw in its turn", () => {
    const formula = "=SUM(IFERROR(1/(RANDBETWEEN(2,2)-2),A1):IFERROR(RAND()/0,A4))";
    const seen = withScriptedDraws(SCRIPT, () => tracedCalls(formula));
    assert.deepEqual(seen, { answer: { answer: 6, calls: ["RANDBETWEEN", "RAND"] }, draws: 2 });
    assert.equal(drawn("=SUM(IFERROR(1/(2-2),A1):IFERROR(0.4/0,A4))").answer, 6);
  });
});

describe("any other formula", () => {
  it("reads as before", () => {
    [
      ["=ROWS(IFERROR(1/0,A1):IFERROR(RANDARRAY(1)/0,A4))", "#VALUE!", 0],
      ["=SUM(IFERROR(RAND()/0,A1):IFERROR (RAND()/0,A4))", "#VALUE!", 1],
      ["=SUM(IFERROR(RAND()/0,A1):IFERROR(IF(RAND()<1,1/0,1),A4))", "#VALUE!", 1],
      ["=SUM(IF(RAND()<2,A1,A2):IFERROR(RANDBETWEEN(2,1),A4))", "#VALUE!", 2],
      ["=COUNT(IFERROR(RAND()/0,A1):IFERROR(1/0,A4),IFERROR(RAND()/0,A1):IFERROR(1/0,A2))", 1, 2],
      ["=SUM(IFERROR(RAND()/0,A1):IFERROR(RAND()/0,A4),RAND())", "#VALUE!", 2],
      ["=ABS(1,IFERROR(RAND()/0,A1):IFERROR(RAND()/0,A4))", "#ERROR!", 0],
      ["=SUM(Bad!A1,IFERROR(RAND()/0,A1):IFERROR(RAND()/0,A4))", "#REF!", 0],
      ["=OFFSET(IFERROR(RAND()/0,A1):IFERROR(RAND()/0,A4),A1,0)", "#VALUE!", 0],
      ["=SUM(IFERROR(NA()*RAND(),A1):IFERROR(1/(RAND()-0.4),A4))", "#VALUE!", 0],
      ["=SUM(IFERROR(E*RAND()/0,A1):IFERROR(RAND()/0,A4))", "#VALUE!", 1],
      ["=SUM(IFERROR(1/0*RAND(),A1):IFERROR(RAND()/0,A4))", "#VALUE!", 1],
      ["=SUM(IFERROR(RAND()/0,A1):IFERROR(RAND() A1/0,A4))", "#VALUE!", 1],
      ["=SUM(IFERROR(RAND() RAND()/0,A1):IFERROR(RAND()/0,A4))", "#VALUE!", 2],
      ["=SUM(IFERROR(RAND()/0,A1):IFERROR(RAND()/0,A4):)", "#VALUE!", 1],
      ["=SUM(IFERROR(NOW(1),A1):IFERROR(RAND()/0,A4))", "#VALUE!", 0],
    ].forEach(([formula = "", answer, draws]) => assert.deepEqual(drawn(String(formula)), { answer, draws }, String(formula)));
  });
});

describe("a chain whose box may hold more than written values", () => {
  it("reads as before where a cell in the chain's box holds a formula, which might read the formula's own cell", () => {
    const formula = "=SUM(IFERROR(RAND()/0,A1):IFNA(1/(RAND()-0.6)+NA(),A2))";
    assert.deepEqual(drawn(formula), { answer: 1, draws: 2 });
    [
      [[1], ["=A5"], [""], [5]],
      [[1], ["=A4"], [""], [5]],
    ].forEach((rows) => assert.deepEqual(drawn(formula, rows), { answer: "#VALUE!", draws: 1 }, String(rows[1])));
    const across = "=SUM(IFERROR(RAND()/0,A1):IFERROR(RAND()/0,A4))";
    assert.deepEqual(drawn(across, [[1], [1], [""], [5]]), { answer: 7, draws: 2 });
    assert.deepEqual(drawn(across, [[1], ["=A4"], [""], [5]]), { answer: "#VALUE!", draws: 1 });
  });

  it("reads as before where the chain's box is past the cells checked", () => {
    const rows: StoredCellValue[][] = [
      ["", 8],
      ["", ""],
      ["", ""],
      ["", ""],
    ];
    assert.deepEqual(drawn("=SUM(IFERROR(RAND()/0,B1):IFERROR(RAND()/0,B1024))", rows), { answer: 8, draws: 2 });
    assert.deepEqual(drawn("=SUM(IFERROR(RAND()/0,B1):IFERROR(RAND()/0,B1025))", rows), { answer: "#VALUE!", draws: 1 });
  });
});

describe("a chain whose box a table may spill into", () => {
  it("checks a box without calculating a drawing table that could spill into it", () => {
    // The chain in A1 is checked before A3's table is calculated: a probe would hand A3 the first draw.
    const sheet = [
      ["=SUM(IFERROR(1/(RAND()-0.7),B2):IFERROR(RAND()/0,B5))", ""],
      ["", 1],
      ["=SEQUENCE(2)+RAND()", ""],
      ["", 5],
      ["", "=5"],
    ];
    const data = sheet.map((row) => row.map((v) => ({ v })));
    const seen = withScriptedDraws(SCRIPT, () => {
      const cells = new SpreadsheetEngine().calculate({ name: "S", data }).data;
      return [shown(cellAt(cells, 0, 0)), shown(cellAt(cells, 2, 0))];
    });
    assert.deepEqual(seen, { answer: ["#VALUE!", 1.7], draws: 2 });
  });
});

describe("a chain's box across columns, past the size checked, or in reach of a spill", () => {
  it("checks every column of a box wider than one", () => {
    const formula = "=COLUMNS(IFERROR(RAND()/0,A2):IFERROR(RAND()/0,B3))";
    const sheets: readonly (readonly [StoredCellValue[][], CellValue, number])[] = [
      [
        [
          ["", ""],
          [3, ""],
          [5, ""],
          ["", ""],
        ],
        2,
        2,
      ],
      [
        [
          ["", "=SEQUENCE(3)"],
          [3, ""],
          [5, ""],
          ["", ""],
        ],
        "#VALUE!",
        1,
      ],
      [
        [
          ["", ""],
          [3, "=A2"],
          [5, ""],
          ["", ""],
        ],
        "#VALUE!",
        1,
      ],
    ];
    sheets.forEach(([rows, answer, draws]) => assert.deepEqual(drawn(formula, rows), { answer, draws }, JSON.stringify(rows)));
  });

  it("reads as before where a table could spill into the chain's box, without calculating it to find out", () => {
    const spilling: readonly (readonly [StoredCellValue[][], string, CellValue, number])[] = [
      [
        [
          ["", 1],
          ["=SEQUENCE(2)+RAND()", ""],
          ["", ""],
          ["", 5],
        ],
        "=SUM(IFERROR(1/(RAND()-0.7),B1):IFERROR(RAND()/0,B4))",
        "#VALUE!",
        2,
      ],
      [[["=SEQUENCE(3)+A5"], [""], [""], [5]], "=SUM(IFERROR(RAND()/0,A2):IFERROR(RAND()/0,A4))", "#REF!", 3],
      [[["=SEQUENCE(3)"], [""], [""], [5]], "=SUM(IFERROR(RAND()/0,A2):IFERROR(RAND()/0,A4))", "#VALUE!", 1],
    ];
    spilling.forEach(([rows, formula, answer, draws]) => assert.deepEqual(drawn(formula, rows), { answer, draws }, String(rows[0])));
  });
});
