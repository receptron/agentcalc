import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keepDecidingOperands, noteDirectOperands, notingAttempt, takeHandedOperands, type NotedOperand } from "../../src/engine/decidingOperands.ts";
import { enterReadAheadArgument, leaveReadAheadArgument } from "../../src/engine/readAheadValues.ts";
import type { ArrayOperand } from "../../src/engine/arrayExpression.ts";
import "../../src/engine/index.ts";
import { followsToHandingChoice, handsDecidingOperands } from "../../src/engine/functions/chosenArgument.ts";
import type { FormulaValue } from "../../src/engine/types.ts";

const TABLE: FormulaValue = [[1, 2]];
const operand = (text: string, start: number): ArrayOperand => ({ kind: "call", start, end: start + text.length, text });

/** What a deciding argument `text`, written at `start`, notes while `evaluate` runs inside it for the cell `cell`. */
function notedWhile(cell: { row: number; col: number }, text: string, start: number, evaluate: () => void): NotedOperand[] {
  const noted: NotedOperand[] = [];
  const starts = [start];
  notingAttempt({ cell, starts, noted, wholeCall: () => null }, () => (evaluate(), 0))(text, 0);
  return noted;
}

describe("noteDirectOperands", () => {
  const cell = { row: 0, col: 0 };
  const text = "SEQUENCE(1,2)>0";

  it("notes a direct call operand at its place in the choice", () => {
    const noted = notedWhile(cell, text, 3, () => noteDirectOperands(` ${text}`, [operand("SEQUENCE(1,2)", 1)], [TABLE], cell));
    assert.deepEqual(noted, [{ place: 3, text: "SEQUENCE(1,2)", value: TABLE }]);
  });

  it("notes a one-cell table as that table", () => {
    const noted = notedWhile(cell, text, 3, () => noteDirectOperands(text, [operand("SEQUENCE(1,1)", 0)], [[[1]]], cell));
    assert.deepEqual(noted, [{ place: 3, text: "SEQUENCE(1,1)", value: [[1]] }]);
  });

  it("notes a one-cell table of a call built only of literals, operators and built-in calls answering no table", () => {
    ["SORT(ABS(-2))", "SORT(RAND()*2)", "SEQUENCE(1,1,RAND())"].forEach((call) =>
      assert.deepEqual(
        notedWhile(cell, text, 3, () => noteDirectOperands(text, [operand(call, 0)], [[[2]]], cell)),
        [{ place: 3, text: call, value: [[2]] }],
        call,
      ),
    );
  });

  it("notes no one-cell table of a call with an argument it may be lifted over", () => {
    ["SEQUENCE({2})", "SEQUENCE(A2)", "INDEX(A1:A2,{0})", "SEQUENCE(ROWS(A1))"].forEach((call) =>
      assert.deepEqual(
        notedWhile(cell, text, 3, () => noteDirectOperands(text, [operand(call, 0)], [[[1]]], cell)),
        [],
        call,
      ),
    );
  });

  it("notes nothing for another cell, other text, a later evaluation, one value, or no decision under way", () => {
    const other = { row: 1, col: 0 };
    assert.deepEqual(
      notedWhile(cell, text, 3, () => noteDirectOperands(text, [operand("SEQUENCE(1,2)", 0)], [TABLE], other)),
      [],
    );
    assert.deepEqual(
      notedWhile(cell, text, 3, () => noteDirectOperands("SEQUENCE(1,2)<0", [operand("SEQUENCE(1,2)", 0)], [TABLE], cell)),
      [],
    );
    const twice = notedWhile(cell, text, 3, () => {
      noteDirectOperands(text, [], [], cell);
      noteDirectOperands(text, [operand("SEQUENCE(1,2)", 0)], [TABLE], cell);
    });
    assert.deepEqual(twice, []);
    assert.deepEqual(
      notedWhile(cell, text, 3, () => noteDirectOperands(text, [operand("SEQUENCE(1,1)", 0)], [1], cell)),
      [],
    );
    assert.doesNotThrow(() => noteDirectOperands(text, [operand("SEQUENCE(1,2)", 0)], [TABLE], cell));
  });
});

describe("handsDecidingOperands", () => {
  it("is a whole choosing call with a call in a deciding place", () => {
    ["IF(SEQUENCE(1,2)>0,1,0)", " IFERROR(RANDARRAY(1,A2),0) ", "IFS(FALSE,1,SEQUENCE(2)>1,2)"].forEach((arg) =>
      assert.equal(handsDecidingOperands(arg), true, arg),
    );
  });

  it("is not an expression that starts with one, a choice deciding on values, or another call", () => {
    [
      "IF(SEQUENCE(1,2)>0,1,0)+A2",
      "IF(SEQUENCE(1,2)>0,1,0)+SUM(A2)",
      "IF(A1,1,0)",
      "IF(A1:A2>0,1,0)",
      "SUM(SEQUENCE(2))",
      "(IF(SEQUENCE(1,2)>0,1,0))",
      "",
    ].forEach((arg) => assert.equal(handsDecidingOperands(arg), false, arg));
  });
});

describe("followsToHandingChoice", () => {
  const drawn = "IF(RANDARRAY(1,A2)<0.2,1,2)";

  it("follows a choosing call to a chosen choice that may hand its tables on", () => {
    [`IF(TRUE,${drawn},0)`, ` choose(2,0,${drawn}) `, `SWITCH(9,1,0,${drawn})`, `IFERROR(${drawn},0)`].forEach((choice) =>
      assert.equal(followsToHandingChoice(choice, drawn), true, choice),
    );
  });

  it("does not follow what is no one choosing call, nor a chosen argument handing nothing", () => {
    [
      [`LET(x,1,${drawn})`, drawn],
      [`XLOOKUP(1,A1,${drawn})`, drawn],
      [`IF(TRUE,${drawn})+0`, drawn],
      [`IF(TRUE,${drawn}`, drawn],
      [`(IF(TRUE,${drawn}))`, drawn],
      ["", drawn],
      ["IF(TRUE,A1:A2,0)", "A1:A2"],
      ["IF(TRUE,IF(A1>0,1,2),0)", "IF(A1>0,1,2)"],
      [`IF(TRUE,${drawn}+0,0)`, `${drawn}+0`],
    ].forEach(([choice, chosen]) => assert.equal(followsToHandingChoice(choice, chosen), false, choice));
  });
});

describe("keepDecidingOperands", () => {
  const cell = { row: 0, col: 0 };

  /** What the choice `choice` taken element by element takes for `call`, written at `place`, once its decision kept `value`. */
  function handedAfterKeeping(choice: string, call: string, value: FormulaValue): FormulaValue | undefined {
    const place = choice.indexOf(call);
    enterReadAheadArgument(cell, choice);
    try {
      keepDecidingOperands(cell, [{ place, text: call, value }], choice);
      return takeHandedOperands(cell, choice, [operand(call, place)])?.[0];
    } finally {
      leaveReadAheadArgument();
    }
  }

  it("keeps a one-cell table of a drawing call built of literals, operators and built-in calls, a whole argument read first", () => {
    [
      ["IF(SORT(RAND()*2),1,2)", "SORT(RAND()*2)"],
      ["IFS(TRUE,1,SEQUENCE(1,1,RAND()),2)", "SEQUENCE(1,1,RAND())"],
    ].forEach(([choice = "", call = ""]) => assert.deepEqual(handedAfterKeeping(choice, call, [[2]]), [[2]], choice));
  });

  it("keeps no such table that draws nothing, is read after something else, inside a larger argument, or beside a sibling handing a callback", () => {
    [
      ["IFERROR(SORT(ABS(-2)),4)", "SORT(ABS(-2))"],
      ["IFERROR(SORT(ABS(-2))+SORT(RANDBETWEEN(1,9)),4)", "SORT(ABS(-2))"],
      ["IFS(RAND()>0.5,1,SORT(RAND()),2)", "SORT(RAND())"],
      ["IF(SORT(RAND())>0.5,1,2)", "SORT(RAND())"],
      ["IFERROR(SORT(RAND()),LET(z,1,z))", "SORT(RAND())"],
      ["IF(A1,SORT(RAND()),2)", "SORT(RAND())"],
    ].forEach(([choice = "", call = ""]) => assert.equal(handedAfterKeeping(choice, call, [[2]]), undefined, choice));
  });

  it("keeps a table of more than one cell, and a one-cell table of a call written with literals, as before", () => {
    assert.deepEqual(handedAfterKeeping("IF(SEQUENCE(1,2)>0,1,2)", "SEQUENCE(1,2)", TABLE), TABLE);
    assert.deepEqual(handedAfterKeeping("IFS(RAND()>0.5,1,RANDARRAY(1,1),2)", "RANDARRAY(1,1)", [[2]]), [[2]]);
  });
});
